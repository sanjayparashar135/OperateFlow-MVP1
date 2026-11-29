/**
 * Live OpenAI evaluation for Build 8 Refinement 1 — controlled Intelligent Intake.
 * Isolated evaluation drafts only; does not delete existing business test requests.
 */
import { loadEnv, isOpenAiConfigured } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { hashPassword } from '../src/modules/auth/password.js'
import { createDraftRequest } from '../src/modules/intake/request-service.js'
import { ensurePublishedTemplate } from '../src/modules/intake/template-service.js'
import { ensurePublishedPrompts } from '../src/modules/ai-admin/prompt-registry.js'
import { processIntakeMessageEvents } from '../src/modules/ai/orchestrator.js'
import { summarizeIntakeReadiness } from '../src/modules/ai/field-resolution.js'
import {
  INTELLIGENT_INTAKE_PROMPT_VERSION,
  PROMPT_VERSION,
} from '../src/modules/ai/prompts/versions.js'
import { submitRequest } from '../src/modules/submission/submission-service.js'

type TurnResult = {
  turn: number
  user: string
  assistant: string
  route: string
  responseOptions: string[]
  optionLabels: string[]
  intakeReady: boolean
  questionCount: number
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
  fieldSnapshot: {
    platform: string | null
    requestType: string | null
    projectCode: unknown
    expectedGoLiveDate: unknown
    expectedBusinessLogic: unknown
    unresolvedFields: string[]
    intakeReady: boolean
    flowCount: number
  }
}

async function runScenario(input: {
  prisma: ReturnType<typeof createPrismaClient>
  env: ReturnType<typeof loadEnv>
  label: string
  turns: string[]
  submit?: boolean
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
  const draft = await createDraftRequest(
    input.prisma,
    { id: user.id, name: user.name },
    { isEvaluation: true },
  )

  const transcript: TurnResult[] = []
  try {
    for (const [index, userMessage] of input.turns.entries()) {
      let assistantText = ''
      let route = ''
      let responseOptionIds: string[] = []
      let optionLabels: string[] = []
      let intakeReady = false
      let totalDurationMs: number | null = null
      let timeToFirstTokenMs: number | null = null
      let traceId: string | null = null
      let questionCount = 0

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
          optionLabels = event.groups.flatMap((group) =>
            group.options.map((option) => option.label),
          )
          questionCount = event.groups.filter(
            (group) => group.questionId !== 'intake-complete',
          ).length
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
          optionLabels =
            event.responseOptions?.flatMap((group) =>
              group.options.map((option) => option.label),
            ) ?? optionLabels
          questionCount =
            event.responseOptions?.filter(
              (group) => group.questionId !== 'intake-complete',
            ).length ?? questionCount
        }
        if (event.type === 'error') throw new Error(event.message)
      }

      const spans = traceId
        ? await input.prisma.aiSpan.findMany({
            where: { traceId },
            orderBy: { startedAt: 'asc' },
          })
        : []

      const snapshotRequest = await input.prisma.intakeRequest.findUniqueOrThrow({
        where: { id: draft.id },
        include: { flows: true },
      })
      const readiness = summarizeIntakeReadiness({
        projectValues: (snapshotRequest.projectValues ?? {}) as Record<
          string,
          unknown
        >,
        flows: snapshotRequest.flows,
      })

      transcript.push({
        turn: index + 1,
        user: userMessage,
        assistant: assistantText,
        route,
        responseOptions: responseOptionIds,
        optionLabels,
        intakeReady,
        questionCount,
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
        fieldSnapshot: {
          platform: snapshotRequest.flows[0]?.platform ?? null,
          requestType: snapshotRequest.flows[0]?.requestType ?? null,
          projectCode: (snapshotRequest.projectValues as Record<string, unknown>)
            .projectCode,
          expectedGoLiveDate: (
            snapshotRequest.projectValues as Record<string, unknown>
          ).expectedGoLiveDate,
          expectedBusinessLogic: (
            snapshotRequest.projectValues as Record<string, unknown>
          ).expectedBusinessLogic,
          unresolvedFields: readiness.unresolvedFields,
          intakeReady: readiness.intakeReady,
          flowCount: snapshotRequest.flows.length,
        },
      })
    }

    let submission: { ok: boolean; publicId?: string; error?: string } = {
      ok: false,
    }
    if (input.submit) {
      try {
        const submitted = await submitRequest(input.prisma, {
          requestId: draft.id,
          requesterId: user.id,
          confirm: true,
        })
        submission = {
          ok: true,
          publicId: submitted.request.publicId,
        }
      } catch (error) {
        submission = {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }
      }
    }

    const finalRequest = await input.prisma.intakeRequest.findUniqueOrThrow({
      where: { id: draft.id },
      include: { flows: true },
    })
    const values = (finalRequest.projectValues ?? {}) as Record<string, unknown>
    const flow = finalRequest.flows[0]
    const readiness = summarizeIntakeReadiness({
      projectValues: values,
      flows: finalRequest.flows,
    })

    const oneQuestionPerTurn = transcript.every(
      (turn) => turn.questionCount <= 1,
    )
    const noPrematureReady = transcript.every(
      (turn) =>
        !turn.intakeReady || turn.fieldSnapshot.unresolvedFields.length === 0,
    )

    return {
      label: input.label,
      promptVersion: INTELLIGENT_INTAKE_PROMPT_VERSION,
      conversationalExchanges: transcript.length,
      transcript,
      finalCapturedFields: {
        projectName: values.projectName ?? null,
        projectCode: values.projectCode ?? null,
        expectedGoLiveDate: values.expectedGoLiveDate ?? null,
        expectedBusinessLogic: values.expectedBusinessLogic ?? null,
        platform: flow?.platform ?? null,
        requestType: flow?.requestType ?? null,
        flowCount: finalRequest.flows.length,
        unresolvedIdentity: {
          platform: Boolean(
            (flow?.values as Record<string, unknown> | undefined)
              ?._unresolvedPlatform,
          ),
          requestType: Boolean(
            (flow?.values as Record<string, unknown> | undefined)
              ?._unresolvedRequestType,
          ),
        },
      },
      readiness,
      oneQuestionPerTurn,
      noPrematureReady,
      submission,
      checks: {
        oneQuestionPerTurn,
        noPrematureReady,
        intakeReadyMatchesServer: readiness.intakeReady,
      },
    }
  } finally {
    // Keep evaluation traces for debugger review; only remove ephemeral auth rows.
    await input.prisma.session.deleteMany({ where: { userId: user.id } })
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
    await ensurePublishedPrompts(prisma)

    // Refinement 3 focus scenarios
    const A = await runScenario({
      prisma,
      env,
      label: 'A-vague-new',
      turns: ['We need employee data from Workday to HCM.'],
      submit: false,
    })

    const B = await runScenario({
      prisma,
      env,
      label: 'B-vague-enhancement',
      turns: [
        'We need to update our existing supplier synchronization service.',
      ],
      submit: false,
    })

    const C = await runScenario({
      prisma,
      env,
      label: 'C-detailed-new',
      turns: [
        'We need a new Oracle Integration Cloud integration to synchronize employee master data from Workday to Oracle HCM every night for new and updated employees so HR records stay current. Project code HR-910. Go-live 2027-05-01.',
      ],
      submit: true,
    })

    const D = await runScenario({
      prisma,
      env,
      label: 'D-detailed-enhancement',
      turns: [
        'We need to enhance an existing OIC supplier synchronization so it also includes contractor payment status updates for AP clerks. Project code VPR-220 and go-live 2027-02-15.',
      ],
      submit: true,
    })

    const E = await runScenario({
      prisma,
      env,
      label: 'E-logic-tbd',
      turns: [
        'We need employee data from Workday to HCM.',
        'I cannot explain further right now; details will be provided later.',
        'OIC',
        'NEW',
        'Not available',
        'Not decided yet',
      ],
      submit: true,
    })

    // intake-v8 regression coverage
    const F = await runScenario({
      prisma,
      env,
      label: 'F-all-in-one-regression',
      turns: [
        'New OIC development for project PRJ-9001 going live 2027-06-01: synchronize employee information from Workday to Oracle HCM every night so HR records stay current.',
      ],
      submit: true,
    })

    const G = await runScenario({
      prisma,
      env,
      label: 'G-skip-remaining-regression',
      turns: [
        'I have an integration need but I do not know the details yet. Please mark everything TBD so I can proceed.',
        'skip remaining as TBD',
      ],
      submit: true,
    })

    const report = {
      promptVersion: INTELLIGENT_INTAKE_PROMPT_VERSION,
      classifierPromptVersion: PROMPT_VERSION,
      scenarios: { A, B, C, D, E, F, G },
      qualityChecks: {
        A_notReady: !A.readiness.intakeReady,
        A_logicUnresolved: A.readiness.fields.expectedBusinessLogic === 'UNRESOLVED',
        A_oneQuestion: A.oneQuestionPerTurn,
        A_noTechnicalAsk: !/authentication|mapping|error handling|monitoring/i.test(
          A.transcript.map((t) => t.assistant).join(' '),
        ),
        B_notReady: !B.readiness.intakeReady,
        B_asksForChange: /change|update|differ|expect|modify|enhanc/i.test(
          B.transcript.map((t) => t.assistant).join(' '),
        ),
        B_oneQuestion: B.oneQuestionPerTurn,
        C_ready: C.readiness.intakeReady,
        C_logicProvided: C.readiness.fields.expectedBusinessLogic === 'PROVIDED',
        C_submitted: C.submission.ok,
        C_oneQuestion: C.oneQuestionPerTurn,
        D_ready: D.readiness.intakeReady,
        D_enhancement: D.finalCapturedFields.requestType === 'ENHANCEMENT',
        D_logicProvided: D.readiness.fields.expectedBusinessLogic === 'PROVIDED',
        D_submitted: D.submission.ok,
        E_ready: E.readiness.intakeReady,
        E_logicAddressed:
          E.readiness.fields.expectedBusinessLogic === 'CONFIRMED_TBD' ||
          E.readiness.fields.expectedBusinessLogic === 'PROVIDED',
        E_submitted: E.submission.ok,
        E_oneQuestion: E.oneQuestionPerTurn,
        F_ready: F.readiness.intakeReady,
        F_submitted: F.submission.ok,
        G_readyWithTbd: G.readiness.intakeReady,
        G_submitted: G.submission.ok,
      },
    }

    console.log('LIVE_EVAL_REPORT')
    console.log(JSON.stringify(report, null, 2))

    const failed = Object.entries(report.qualityChecks).filter(([, ok]) => !ok)
    if (failed.length > 0) {
      console.error(
        'Failed quality checks:',
        failed.map(([name]) => name).join(', '),
      )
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
