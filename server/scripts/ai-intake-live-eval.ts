/**
 * Live OpenAI evaluation for Build 6 Refinement 8.
 * Scenarios: greeting/capability, Asset Management Modernization,
 * OIC enhancement, OMFT file transfer — isolated validation records.
 */
import { loadEnv, isOpenAiConfigured } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { hashPassword } from '../src/modules/auth/password.js'
import { createDraftRequest } from '../src/modules/intake/request-service.js'
import { ensurePublishedTemplate } from '../src/modules/intake/template-service.js'
import { processIntakeMessageEvents } from '../src/modules/ai/orchestrator.js'
import { calculateCompleteness } from '../src/modules/intake/completeness.js'
import { PROMPT_VERSION } from '../src/modules/ai/prompts/versions.js'

type TurnResult = {
  turn: number
  user: string
  assistant: string
  route: string
  responseOptions: string[]
  intakeReady: boolean
  totalDurationMs: number | null
  timeToFirstTokenMs: number | null
  llmSpans: Array<{
    name: string
    model: string | null
    inputTokens: number
    outputTokens: number
    cachedInputTokens: number
    reasoningTokens: number
    estimatedCostCad: number | null
    latencyMs: number | null
  }>
  allSpans: string[]
}

async function runScenario(input: {
  prisma: ReturnType<typeof createPrismaClient>
  env: ReturnType<typeof loadEnv>
  label: string
  turns: string[]
}) {
  const suffix = `${input.label}${Date.now().toString(36)}`
  const user = await input.prisma.user.create({
    data: {
      email: `live-eval-${suffix}@example.com`,
      name: `Live Eval ${input.label}`,
      role: 'REQUESTER',
      passwordHash: await hashPassword('TestPassword1!'),
    },
  })
  const draft = await createDraftRequest(input.prisma, {
    id: user.id,
    name: user.name,
  })

  const transcript: TurnResult[] = []
  try {
    for (const [index, userMessage] of input.turns.entries()) {
      let assistantText = ''
      let route = ''
      let responseOptionIds: string[] = []
      let intakeReady = false
      let totalDurationMs: number | null = null
      let timeToFirstTokenMs: number | null = null
      let traceId: string | null = null

      for await (const event of processIntakeMessageEvents({
        prisma: input.prisma,
        env: input.env,
        requestId: draft.id,
        userId: user.id,
        correlationId: `live-eval-${suffix}-${index + 1}`,
        userMessage,
      })) {
        if (event.type === 'assistant_delta') assistantText += event.delta
        if (event.type === 'response_options') {
          responseOptionIds = event.groups.map((group) => group.questionId)
        }
        if (event.type === 'assistant_done') {
          route = event.route
          intakeReady = Boolean(event.intakeReady)
          totalDurationMs = event.totalDurationMs
          timeToFirstTokenMs = event.timeToFirstTokenMs
          traceId = event.traceId
          responseOptionIds =
            event.responseOptions?.map((group) => group.questionId) ??
            responseOptionIds
        }
        if (event.type === 'error') throw new Error(event.message)
      }

      const spans = traceId
        ? await input.prisma.aiSpan.findMany({
            where: { traceId },
            orderBy: { startedAt: 'asc' },
          })
        : []

      transcript.push({
        turn: index + 1,
        user: userMessage,
        assistant: assistantText,
        route,
        responseOptions: responseOptionIds,
        intakeReady,
        totalDurationMs,
        timeToFirstTokenMs,
        llmSpans: spans
          .filter((span) => span.operationType === 'llm')
          .map((span) => ({
            name: span.name,
            model: span.model,
            inputTokens: span.inputTokens ?? 0,
            outputTokens: span.outputTokens ?? 0,
            cachedInputTokens: span.cachedInputTokens ?? 0,
            reasoningTokens: span.reasoningTokens ?? 0,
            estimatedCostCad: span.estimatedCostCad,
            latencyMs: span.durationMs,
          })),
        allSpans: spans.map((span) => span.name),
      })
    }

    const finalRequest = await input.prisma.intakeRequest.findUniqueOrThrow({
      where: { id: draft.id },
      include: {
        flows: true,
        template: { include: { fields: true } },
      },
    })
    const values = (finalRequest.projectValues ?? {}) as Record<string, unknown>
    const flow = finalRequest.flows[0]
    const flowValues = (flow?.values ?? {}) as Record<string, unknown>
    const completeness = calculateCompleteness({
      fields: finalRequest.template.fields.map((field) => ({
        fieldKey: field.fieldKey,
        scope: field.scope,
        platform: field.platform,
        requestType: field.requestType,
        requiredMode: field.requiredMode,
        condition: field.condition,
        systemManaged: field.systemManaged,
        dataType: field.dataType,
      })),
      projectValues: values,
      flows: finalRequest.flows.map((item) => ({
        platform: item.platform,
        requestType: item.requestType,
        values: {
          flowKey: item.flowKey,
          flowName: item.name,
          platform: item.platform,
          flowRequestType: item.requestType,
          ...((item.values ?? {}) as Record<string, unknown>),
        },
      })),
    })

    const llmCallCount = transcript.reduce(
      (sum, turn) => sum + turn.llmSpans.length,
      0,
    )
    const totalInputTokens = transcript.reduce(
      (sum, turn) =>
        sum + turn.llmSpans.reduce((inner, span) => inner + span.inputTokens, 0),
      0,
    )
    const totalOutputTokens = transcript.reduce(
      (sum, turn) =>
        sum +
        turn.llmSpans.reduce((inner, span) => inner + span.outputTokens, 0),
      0,
    )
    const totalCostCad = transcript.reduce(
      (sum, turn) =>
        sum +
        turn.llmSpans.reduce(
          (inner, span) => inner + (span.estimatedCostCad ?? 0),
          0,
        ),
      0,
    )

    return {
      label: input.label,
      promptVersion: PROMPT_VERSION,
      models: {
        primary: input.env.OPENAI_PRIMARY_MODEL,
        classifier: input.env.OPENAI_CLASSIFIER_MODEL,
        reasoningEffort: input.env.OPENAI_REASONING_EFFORT,
        classifierReasoningEffort: input.env.OPENAI_CLASSIFIER_REASONING_EFFORT,
      },
      conversationalExchanges: transcript.length,
      transcript,
      metrics: {
        llmCallCount,
        totalInputTokens,
        totalOutputTokens,
        estimatedCostCad: Number(totalCostCad.toFixed(6)),
        avgTurnLatencyMs: Number(
          (
            transcript.reduce(
              (sum, turn) => sum + (turn.totalDurationMs ?? 0),
              0,
            ) / Math.max(transcript.length, 1)
          ).toFixed(1),
        ),
      },
      finalCapturedFields: {
        projectName: values.projectName ?? null,
        priority: values.priority ?? null,
        functionalContact: values.functionalContact ?? null,
        providerSystems: flowValues.providerSystems ?? null,
        consumerSystems: flowValues.consumerSystems ?? null,
        sourceConnectionDetails: flowValues.sourceConnectionDetails ?? null,
        targetConnectionDetails: flowValues.targetConnectionDetails ?? null,
        triggerMechanism: flowValues.triggerMechanism ?? null,
        integrationLogic: flowValues.integrationLogic ?? null,
        acceptanceCriteria: flowValues.acceptanceCriteria ?? null,
        platform: flow?.platform ?? null,
        requestType: flow?.requestType ?? null,
        flowCount: finalRequest.flows.length,
      },
      remainingMandatoryFields: completeness.missing.map(
        (item) => item.fieldKey,
      ),
      completenessPercent: completeness.percent,
      submissionReady:
        completeness.percent === 100 && completeness.missing.length === 0,
    }
  } finally {
    await input.prisma.intakeRequest.deleteMany({ where: { id: draft.id } })
    await input.prisma.aiTrace.deleteMany({ where: { userId: user.id } })
    await input.prisma.session.deleteMany({ where: { userId: user.id } })
    await input.prisma.user.deleteMany({ where: { id: user.id } })
  }
}

async function run() {
  const env = loadEnv()
  if (!isOpenAiConfigured(env)) {
    console.error('OPENAI_API_KEY is not set — live intake evaluation skipped.')
    process.exitCode = 2
    return
  }

  const prisma = createPrismaClient(env.DATABASE_URL)

  try {
    await ensurePublishedTemplate(prisma)

    const greeting = await runScenario({
      prisma,
      env,
      label: 'A-greeting',
      turns: ['Hi — what can Intelligent Intake help me capture?'],
    })

    const assetModernization = await runScenario({
      prisma,
      env,
      label: 'B-asset',
      turns: [
        `We are working on an Asset Management Modernization project. Our finance team currently maintains asset information manually in Oracle ERP using data from Maximo, which causes discrepancies and delays.

We need a new OIC integration that automatically synchronizes new and updated asset records from Maximo to Oracle ERP every night. This is a high-priority requirement.`,
        `Sanjay and email is sanjay@abc.com`,
        `Confirm`,
        `looks good.`,
      ],
    })

    const oicEnhancement = await runScenario({
      prisma,
      env,
      label: 'C-oic-enh',
      turns: [
        `Project name is Vendor Portal Refresh. We need an OIC enhancement to our existing supplier invoice integration so AP clerks can see updated payment status from Oracle ERP in the vendor portal. Priority medium. Functional contact is Priya Nair, priya.nair@example.com.`,
      ],
    })

    const omftTransfer = await runScenario({
      prisma,
      env,
      label: 'D-omft',
      turns: [
        `Please create an OMFT new file transfer request for nightly GL extract files from the Finance SFTP server to the Data Warehouse landing folder. Project is Finance Data Hub. Priority high. Contact is Alex Chen alex.chen@example.com.`,
      ],
    })

    const greetingUsedIntakeAgent = greeting.transcript.some((turn) =>
      turn.llmSpans.some((span) => span.name === 'IntelligentIntakeAgent'),
    )
    const greetingSpanNames = greeting.transcript.flatMap((turn) => turn.allSpans)

    const report = {
      promptVersion: PROMPT_VERSION,
      architecture: {
        agents: ['IntentClassificationAgent', 'IntelligentIntakeAgent'],
        expectedSpans: [
          'ContextPreparation',
          'IntentClassificationAgent',
          'IntelligentIntakeAgent',
          'OutputValidationAndPersistence',
        ],
      },
      scenarios: {
        A_greetingOrCapability: greeting,
        B_assetManagementModernization: assetModernization,
        C_oicEnhancement: oicEnhancement,
        D_omftFileTransfer: omftTransfer,
      },
      qualityChecks: {
        greetingDidNotLoadIntakeAgent: !greetingUsedIntakeAgent,
        greetingAvoidedPersistenceSpan: !greetingSpanNames.includes(
          'OutputValidationAndPersistence',
        ),
        assetCleanSource:
          String(
            assetModernization.finalCapturedFields.providerSystems ?? '',
          ) === 'Maximo',
        assetCleanTarget:
          String(
            assetModernization.finalCapturedFields.consumerSystems ?? '',
          ) === 'Oracle ERP',
        assetPriorityHigh:
          assetModernization.finalCapturedFields.priority === 'High',
        assetContactIsSanjay: /sanjay/i.test(
          String(assetModernization.finalCapturedFields.functionalContact ?? ''),
        ),
        assetLooksGoodNotReview: assetModernization.transcript.some(
          (turn) =>
            /looks good/i.test(turn.user) && turn.route !== 'review',
        ),
        assetCompletionReached: assetModernization.transcript.some(
          (turn) =>
            turn.intakeReady ||
            turn.responseOptions.includes('intake-complete') ||
            /requirement is ready/i.test(turn.assistant),
        ),
        assetSubmissionReady: assetModernization.submissionReady,
        oicEnhancementRecognizedPlatform:
          oicEnhancement.finalCapturedFields.platform === 'OIC' ||
          /enhancement|OIC/i.test(
            oicEnhancement.transcript.map((t) => t.assistant).join(' '),
          ),
        omftRecognizedPlatform:
          omftTransfer.finalCapturedFields.platform === 'OMFT' ||
          /OMFT|file transfer/i.test(
            omftTransfer.transcript.map((t) => t.assistant).join(' '),
          ),
        obsoleteAgentSpansAbsent: [
          ...assetModernization.transcript,
          ...oicEnhancement.transcript,
          ...omftTransfer.transcript,
        ].every(
          (turn) =>
            !turn.allSpans.includes('RequirementsExtractionAgent') &&
            !turn.allSpans.includes('IntakeConversationAgent') &&
            !turn.allSpans.includes('RequirementsReviewAgent') &&
            !turn.allSpans.includes('NextQuestionPlanner'),
        ),
      },
      beforeAfterNote: {
        previousTypicalIntakeTurnLlmCalls: 3,
        simplifiedTypicalIntakeTurnLlmCalls: 2,
        previousAgents: [
          'IntentClassificationAgent',
          'RequirementsExtractionAgent',
          'IntakeConversationAgent',
          'RequirementsReviewAgent',
          'GeneralAssistanceAgent',
          'NextQuestionPlanner',
          'ResponseOptionsBuilder',
        ],
        simplifiedAgents: [
          'IntentClassificationAgent',
          'IntelligentIntakeAgent',
        ],
      },
    }

    console.log('LIVE_EVAL_REPORT')
    console.log(JSON.stringify(report, null, 2))

    const checks = report.qualityChecks
    if (!checks.greetingDidNotLoadIntakeAgent) {
      console.error('Greeting/capability unexpectedly invoked IntelligentIntakeAgent.')
      process.exitCode = 1
    }
    if (!checks.assetCleanSource || !checks.assetCleanTarget) {
      console.error('Asset scenario system names were not clean.')
      process.exitCode = 1
    }
    if (!checks.assetLooksGoodNotReview) {
      console.error('"looks good" incorrectly routed to review.')
      process.exitCode = 1
    }
    if (!checks.assetCompletionReached) {
      console.error('Completion / Review & Submit path was not reached.')
      process.exitCode = 1
    }
    if (!checks.assetSubmissionReady) {
      console.error('Asset scenario submission readiness was not achieved.')
      process.exitCode = 1
    }
    if (!checks.obsoleteAgentSpansAbsent) {
      console.error('Obsolete agent spans were still recorded.')
      process.exitCode = 1
    }
  } finally {
    await prisma.$disconnect()
  }
}

void run().catch((error) => {
  console.error(
    'Live eval failed:',
    error instanceof Error ? error.message : error,
  )
  process.exitCode = 1
})
