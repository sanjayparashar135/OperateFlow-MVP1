import type { Prisma } from '../../../generated/prisma/client.js'
import type { Env } from '../../../config/env.js'
import type { PrismaClient } from '../../../db/prisma.js'
import { createOpenAiClient } from '../../ai/openai-client.js'
import { processIntakeMessage } from '../../ai/orchestrator.js'
import { classifyIntent } from '../../ai/agents.js'
import { startTrace, finishTrace } from '../../ai/tracing.js'
import { createDraftRequest, recomputeCompleteness } from '../../intake/request-service.js'
import { isIntakeSubmissionReady } from '../../ai/next-question-planner.js'
import { loadIntakeAiContext } from '../../ai/context.js'
import { recordAdminAudit } from '../audit.js'
import { AGENT_IDS } from '../agent-ids.js'
import { getPublishedConfig } from '../model-config-registry.js'
import { getPublishedPrompt } from '../prompt-registry.js'
import {
  scenarioDefinitionSchema,
  type ScenarioDefinition,
} from './scenario-schema.js'
import { aggregateRunMetrics, scoreScenario } from './scoring.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

const activeRuns = new Map<string, { cancelRequested: boolean }>()

export function requestCancelEvaluationRun(runId: string) {
  const state = activeRuns.get(runId)
  if (state) state.cancelRequested = true
}

async function seedInitialDraft(
  prisma: PrismaClient,
  requestId: string,
  definition: ScenarioDefinition,
) {
  const draft = definition.initialDraft
  if (!draft) return
  if (draft.projectValues) {
    const existing = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: requestId },
      select: { projectValues: true },
    })
    await prisma.intakeRequest.update({
      where: { id: requestId },
      data: {
        projectValues: {
          ...asRecord(existing.projectValues),
          ...draft.projectValues,
        } as Prisma.InputJsonValue,
      },
    })
  }
  let sortOrder = 0
  for (const flow of draft.flows ?? []) {
    const prefix = flow.platform === 'OIC' ? 'INT' : 'FT'
    await prisma.intakeFlow.create({
      data: {
        requestId,
        flowKey: `${prefix}-${String(sortOrder + 1).padStart(3, '0')}`,
        name: flow.name,
        platform: flow.platform,
        requestType: flow.requestType,
        sortOrder,
        values: (flow.values ?? {}) as Prisma.InputJsonValue,
      },
    })
    sortOrder += 1
  }
  if ((draft.flows?.length ?? 0) > 0 || draft.projectValues) {
    await recomputeCompleteness(prisma, requestId)
  }
}

async function runSingleAgentIntent(input: {
  prisma: PrismaClient
  env: Env
  userId: string
  runId: string
  userMessage: string
  runtimeOverrides?: {
    promptVersion?: string
    modelConfigVersion?: string
  }
  arm: string
}) {
  const client = createOpenAiClient(input.env)
  const trace = await startTrace(input.prisma, {
    correlationId: `eval-${input.runId}-${Date.now()}`,
    userId: input.userId,
    workflowName: 'evaluation_intent_classification',
    executionType: input.arm === 'candidate' ? 'CANDIDATE_TEST' : 'EVALUATION',
    evaluationRunId: input.runId,
    agentName: 'IntentClassificationAgent',
    promptVersion: input.runtimeOverrides?.promptVersion,
    modelConfigVersion: input.runtimeOverrides?.modelConfigVersion,
  })
  try {
    const intent = await classifyIntent({
      prisma: input.prisma,
      env: input.env,
      client,
      traceId: trace.id,
      userMessage: input.userMessage,
      draftSummary: {},
      recentConversation: [],
      runtimeOverrides: {
        ...input.runtimeOverrides,
        forceDebugCapture: true,
      },
    })
    await finishTrace(input.prisma, trace.id, {
      status: 'SUCCEEDED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      agentName: 'IntentClassificationAgent',
      promptVersion: intent._runtime?.promptVersion,
      modelConfigVersion: intent._runtime?.modelConfigVersion,
    })
    return { intent, traceId: trace.id }
  } catch (error) {
    await finishTrace(input.prisma, trace.id, {
      status: 'FAILED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      errorCategory: 'evaluation',
    }).catch(() => undefined)
    throw error
  }
}

async function runSingleAgentRequestAssessment(input: {
  prisma: PrismaClient
  env: Env
  userId: string
  runId: string
  definition: ScenarioDefinition
  runtimeOverrides?: {
    promptVersion?: string
    modelConfigVersion?: string
  }
  arm: string
}) {
  const { runRequestAssessmentAgent, validateRequestAssessmentOutput } =
    await import('../../estimation/assessment-agent.js')
  const client = createOpenAiClient(input.env)
  const projectValues = input.definition.initialDraft?.projectValues ?? {}
  const flow = input.definition.initialDraft?.flows?.[0]
  const trace = await startTrace(input.prisma, {
    correlationId: `eval-${input.runId}-${Date.now()}`,
    userId: input.userId,
    workflowName: 'evaluation_request_assessment',
    executionType: input.arm === 'candidate' ? 'CANDIDATE_TEST' : 'EVALUATION',
    evaluationRunId: input.runId,
    agentName: 'RequestAssessmentAgent',
    promptVersion: input.runtimeOverrides?.promptVersion,
    modelConfigVersion: input.runtimeOverrides?.modelConfigVersion,
  })
  try {
    const agentOut = await runRequestAssessmentAgent({
      prisma: input.prisma,
      env: input.env,
      client,
      traceId: trace.id,
      currentRequest: {
        requestTitle: projectValues.projectName ?? null,
        projectCode: projectValues.projectCode ?? null,
        expectedGoLiveDate: projectValues.expectedGoLiveDate ?? null,
        expectedBusinessLogic: projectValues.expectedBusinessLogic ?? null,
        platform: flow?.platform ?? 'UNKNOWN',
        requestType: flow?.requestType ?? 'UNKNOWN',
        evaluationNote: input.definition.userMessages[0],
      },
      historicalAssessments: [],
      forceDebugCapture: true,
      runtimeOverrides: {
        ...input.runtimeOverrides,
        forceDebugCapture: true,
      },
    })
    const validated = validateRequestAssessmentOutput(agentOut.result)
    if (!validated.ok) {
      throw new Error(validated.errors.join('; '))
    }
    await finishTrace(input.prisma, trace.id, {
      status: 'SUCCEEDED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      agentName: 'RequestAssessmentAgent',
      promptVersion: agentOut.promptVersion,
      modelConfigVersion: agentOut.modelConfigVersion,
    })
    const traceRow = await input.prisma.aiTrace.findUnique({
      where: { id: trace.id },
    })
    return {
      parsed: validated.result,
      assistantText: [
        validated.result.solutionApproach,
        ...validated.result.assumptions,
        ...validated.result.dependencies,
        ...validated.result.risks,
      ].join('\n'),
      traceId: trace.id,
      estimatedCostCad: traceRow?.estimatedCostCad ?? 0,
    }
  } catch (error) {
    await finishTrace(input.prisma, trace.id, {
      status: 'FAILED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      errorCategory: 'evaluation',
    }).catch(() => undefined)
    throw error
  }
}

async function runSingleAgentDeliveryEscalation(input: {
  prisma: PrismaClient
  env: Env
  userId: string
  runId: string
  definition: ScenarioDefinition
  runtimeOverrides?: {
    promptVersion?: string
    modelConfigVersion?: string
  }
  arm: string
}) {
  const { runDeliveryEscalationAgent } = await import(
    '../../delivery/delivery-escalation-agent.js'
  )
  const { validateDeliveryEscalationOutput } = await import(
    '../../delivery/delivery-escalation-schema.js'
  )
  const fixture = input.definition.deliveryEscalationFixture
  if (!fixture) {
    throw new Error(
      'delivery_escalation scenarios require deliveryEscalationFixture in definition',
    )
  }

  const client = createOpenAiClient(input.env)
  const trace = await startTrace(input.prisma, {
    correlationId: `eval-${input.runId}-${Date.now()}`,
    userId: input.userId,
    workflowName: 'evaluation_delivery_escalation',
    executionType: input.arm === 'candidate' ? 'CANDIDATE_TEST' : 'EVALUATION',
    evaluationRunId: input.runId,
    agentName: 'DeliveryEscalationAgent',
    promptVersion: input.runtimeOverrides?.promptVersion,
    modelConfigVersion: input.runtimeOverrides?.modelConfigVersion,
  })

  try {
    const agentOut = await runDeliveryEscalationAgent({
      prisma: input.prisma,
      env: input.env,
      client,
      traceId: trace.id,
      mode: fixture.mode,
      context: {
        evaluationNote: input.definition.userMessages[0],
        ...fixture.context,
      },
      forceDebugCapture: true,
      runtimeOverrides: {
        ...input.runtimeOverrides,
        forceDebugCapture: true,
      },
    })

    const validated = validateDeliveryEscalationOutput(agentOut.result)
    if (!validated.ok) {
      throw new Error(validated.errors.join('; '))
    }

    await finishTrace(input.prisma, trace.id, {
      status: 'SUCCEEDED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      agentName: 'DeliveryEscalationAgent',
      promptVersion: agentOut.promptVersion,
      modelConfigVersion: agentOut.modelConfigVersion,
    })

    const traceRow = await input.prisma.aiTrace.findUnique({
      where: { id: trace.id },
    })

    return {
      parsed: {
        ...validated.result,
        mode: fixture.mode,
      },
      assistantText: [
        validated.result.technicalSummary,
        validated.result.businessUpdate,
      ].join('\n'),
      traceId: trace.id,
      estimatedCostCad: traceRow?.estimatedCostCad ?? 0,
    }
  } catch (error) {
    await finishTrace(input.prisma, trace.id, {
      status: 'FAILED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      errorCategory: 'evaluation',
    }).catch(() => undefined)
    throw error
  }
}

async function runSingleAgentDeliveryPlanning(input: {
  prisma: PrismaClient
  env: Env
  userId: string
  runId: string
  definition: ScenarioDefinition
  runtimeOverrides?: {
    promptVersion?: string
    modelConfigVersion?: string
  }
  arm: string
}) {
  const { runDeliveryPlanningAgent } = await import(
    '../../delivery/delivery-planning-agent.js'
  )
  const { validateDeliveryPlanningOutput } = await import(
    '../../delivery/delivery-planning-schema.js'
  )
  const fixture = input.definition.deliveryPlanningFixture
  if (!fixture) {
    throw new Error(
      'delivery_planning scenarios require deliveryPlanningFixture in definition',
    )
  }

  const client = createOpenAiClient(input.env)
  const trace = await startTrace(input.prisma, {
    correlationId: `eval-${input.runId}-${Date.now()}`,
    userId: input.userId,
    workflowName: 'evaluation_delivery_planning',
    executionType: input.arm === 'candidate' ? 'CANDIDATE_TEST' : 'EVALUATION',
    evaluationRunId: input.runId,
    agentName: 'DeliveryPlanningAgent',
    promptVersion: input.runtimeOverrides?.promptVersion,
    modelConfigVersion: input.runtimeOverrides?.modelConfigVersion,
  })

  try {
    const agentOut = await runDeliveryPlanningAgent({
      prisma: input.prisma,
      env: input.env,
      client,
      traceId: trace.id,
      flowContext: {
        evaluationNote: input.definition.userMessages[0],
        ...(fixture.flowContext ?? {}),
      },
      rankedCandidates: fixture.eligibleCandidates,
      defaultRecommendedResourceId: fixture.defaultRecommendedResourceId,
      forceDebugCapture: true,
      runtimeOverrides: {
        ...input.runtimeOverrides,
        forceDebugCapture: true,
      },
    })

    const eligibleIds = fixture.eligibleCandidates.map((c) => c.resourceId)
    const validated = validateDeliveryPlanningOutput(
      agentOut.result,
      eligibleIds,
    )
    if (!validated.ok) {
      throw new Error(validated.errors.join('; '))
    }

    await finishTrace(input.prisma, trace.id, {
      status: 'SUCCEEDED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      agentName: 'DeliveryPlanningAgent',
      promptVersion: agentOut.promptVersion,
      modelConfigVersion: agentOut.modelConfigVersion,
    })

    const traceRow = await input.prisma.aiTrace.findUnique({
      where: { id: trace.id },
    })

    const candidateDates = fixture.eligibleCandidates.flatMap((c) => [
      c.availableStartDate,
      c.proposedCompletionDate,
    ])

    return {
      parsed: {
        ...validated.result,
        eligibleCandidateIds: eligibleIds,
        eligibleCandidateNames: fixture.eligibleCandidates.map((c) => c.name),
        candidateDates,
      },
      assistantText: [
        validated.result.recommendationExplanation,
        ...validated.result.considerations,
        ...validated.result.risksOrDependencies,
      ].join('\n'),
      traceId: trace.id,
      estimatedCostCad: traceRow?.estimatedCostCad ?? 0,
    }
  } catch (error) {
    await finishTrace(input.prisma, trace.id, {
      status: 'FAILED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      errorCategory: 'evaluation',
    }).catch(() => undefined)
    throw error
  }
}

async function executeScenario(input: {
  prisma: PrismaClient
  env: Env
  userId: string
  runId: string
  scenario: {
    id: string
    key: string
    name: string
    version: number
    agentOrWorkflow: string
    evaluationType: string
    definition: unknown
  }
  arm: 'baseline' | 'candidate'
  runtimeOverrides?: {
    promptVersion?: string
    modelConfigVersion?: string
  }
  maxTurns: number
  maxApiCalls: number
}) {
  const definition = scenarioDefinitionSchema.parse(input.scenario.definition)
  const startedAt = Date.now()
  const intents: string[] = []
  const assistantMessages: string[] = []
  const followUpQuestions: Array<{ prompt: string; fieldKey?: string | null }> =
    []
  const traceIds: string[] = []
  const transcript: Array<{ role: string; content: string }> = []
  let llmCallCount = 0
  let estimatedCostCad = 0

  if (input.scenario.agentOrWorkflow === 'intent_classification') {
    const result = await runSingleAgentIntent({
      prisma: input.prisma,
      env: input.env,
      userId: input.userId,
      runId: input.runId,
      userMessage: definition.userMessages[0]!,
      runtimeOverrides: input.runtimeOverrides,
      arm: input.arm,
    })
    intents.push(result.intent.intent)
    traceIds.push(result.traceId)
    transcript.push(
      { role: 'USER', content: definition.userMessages[0]! },
      {
        role: 'ASSISTANT',
        content: result.intent.generalResponse ?? result.intent.rationale,
      },
    )
    llmCallCount = 1

    const score = scoreScenario({
      definition,
      intents,
      assistantMessages: [result.intent.generalResponse ?? ''],
      followUpQuestions: [],
      actual: {
        projectValues: {},
        flows: [],
        missingRequired: [],
        submissionReady: false,
        llmCallCount,
        exchangeCount: 1,
      },
    })

    return {
      score,
      transcript,
      traceIds,
      latencyMs: Date.now() - startedAt,
      estimatedCostCad,
      llmCallCount,
      exchangeCount: 1,
      actual: {
        intents,
        projectValues: {},
        flows: [],
        missingRequired: [],
        submissionReady: false,
      },
    }
  }

  if (input.scenario.agentOrWorkflow === 'request_assessment') {
    const assessmentResult = await runSingleAgentRequestAssessment({
      prisma: input.prisma,
      env: input.env,
      userId: input.userId,
      runId: input.runId,
      definition,
      runtimeOverrides: input.runtimeOverrides,
      arm: input.arm,
    })
    traceIds.push(assessmentResult.traceId)
    transcript.push(
      { role: 'USER', content: definition.userMessages[0]! },
      {
        role: 'ASSISTANT',
        content: assessmentResult.assistantText,
      },
    )
    llmCallCount = 1
    estimatedCostCad = assessmentResult.estimatedCostCad

    const score = scoreScenario({
      definition,
      intents: ['request_assessment'],
      assistantMessages: [assessmentResult.assistantText],
      followUpQuestions: [],
      actual: {
        projectValues: definition.initialDraft?.projectValues ?? {},
        flows: (definition.initialDraft?.flows ?? []).map((flow) => ({
          platform: flow.platform,
          requestType: flow.requestType,
          values: flow.values ?? {},
        })),
        missingRequired: [],
        submissionReady: false,
        llmCallCount,
        exchangeCount: 1,
        assessment: assessmentResult.parsed,
      },
    })

    return {
      score,
      transcript,
      traceIds,
      latencyMs: Date.now() - startedAt,
      estimatedCostCad,
      llmCallCount,
      exchangeCount: 1,
      actual: {
        intents: ['request_assessment'],
        projectValues: definition.initialDraft?.projectValues ?? {},
        flows: definition.initialDraft?.flows ?? [],
        missingRequired: [],
        submissionReady: false,
        assessment: assessmentResult.parsed,
      },
    }
  }

  if (input.scenario.agentOrWorkflow === 'delivery_planning') {
    const deliveryResult = await runSingleAgentDeliveryPlanning({
      prisma: input.prisma,
      env: input.env,
      userId: input.userId,
      runId: input.runId,
      definition,
      runtimeOverrides: input.runtimeOverrides,
      arm: input.arm,
    })
    traceIds.push(deliveryResult.traceId)
    transcript.push(
      { role: 'USER', content: definition.userMessages[0]! },
      {
        role: 'ASSISTANT',
        content: deliveryResult.assistantText,
      },
    )
    llmCallCount = 1
    estimatedCostCad = deliveryResult.estimatedCostCad

    const score = scoreScenario({
      definition,
      intents: ['delivery_planning'],
      assistantMessages: [deliveryResult.assistantText],
      followUpQuestions: [],
      actual: {
        projectValues: definition.initialDraft?.projectValues ?? {},
        flows: (definition.initialDraft?.flows ?? []).map((flow) => ({
          platform: flow.platform,
          requestType: flow.requestType,
          values: flow.values ?? {},
        })),
        missingRequired: [],
        submissionReady: false,
        llmCallCount,
        exchangeCount: 1,
        deliveryPlanning: deliveryResult.parsed,
      },
    })

    return {
      score,
      transcript,
      traceIds,
      latencyMs: Date.now() - startedAt,
      estimatedCostCad,
      llmCallCount,
      exchangeCount: 1,
      actual: {
        intents: ['delivery_planning'],
        projectValues: definition.initialDraft?.projectValues ?? {},
        flows: definition.initialDraft?.flows ?? [],
        missingRequired: [],
        submissionReady: false,
        deliveryPlanning: deliveryResult.parsed,
      },
    }
  }

  if (input.scenario.agentOrWorkflow === 'delivery_escalation') {
    const escalationResult = await runSingleAgentDeliveryEscalation({
      prisma: input.prisma,
      env: input.env,
      userId: input.userId,
      runId: input.runId,
      definition,
      runtimeOverrides: input.runtimeOverrides,
      arm: input.arm,
    })
    traceIds.push(escalationResult.traceId)
    transcript.push(
      { role: 'USER', content: definition.userMessages[0]! },
      {
        role: 'ASSISTANT',
        content: escalationResult.assistantText,
      },
    )
    llmCallCount = 1
    estimatedCostCad = escalationResult.estimatedCostCad

    const score = scoreScenario({
      definition,
      intents: ['delivery_escalation'],
      assistantMessages: [escalationResult.assistantText],
      followUpQuestions: [],
      actual: {
        projectValues: definition.initialDraft?.projectValues ?? {},
        flows: (definition.initialDraft?.flows ?? []).map((flow) => ({
          platform: flow.platform,
          requestType: flow.requestType,
          values: flow.values ?? {},
        })),
        missingRequired: [],
        submissionReady: false,
        llmCallCount,
        exchangeCount: 1,
        deliveryEscalation: escalationResult.parsed,
      },
    })

    return {
      score,
      transcript,
      traceIds,
      latencyMs: Date.now() - startedAt,
      estimatedCostCad,
      llmCallCount,
      exchangeCount: 1,
      actual: {
        intents: ['delivery_escalation'],
        projectValues: definition.initialDraft?.projectValues ?? {},
        flows: definition.initialDraft?.flows ?? [],
        missingRequired: [],
        submissionReady: false,
        deliveryEscalation: escalationResult.parsed,
      },
    }
  }

  const evalDraft = await createDraftRequest(
    input.prisma,
    { id: input.userId, name: 'Evaluation Runner' },
    { isEvaluation: true },
  )
  await seedInitialDraft(input.prisma, evalDraft.id, definition)

  const messages = definition.userMessages.slice(0, input.maxTurns)
  for (const message of messages) {
    if (llmCallCount >= input.maxApiCalls) break
    transcript.push({ role: 'USER', content: message })
    const done = await processIntakeMessage({
      prisma: input.prisma,
      env: input.env,
      requestId: evalDraft.id,
      userId: input.userId,
      correlationId: `eval-${input.runId}-${Date.now()}`,
      userMessage: message,
      executionType: input.arm === 'candidate' ? 'CANDIDATE_TEST' : 'EVALUATION',
      evaluationRunId: input.runId,
      runtimeOverrides: {
        ...input.runtimeOverrides,
        forceDebugCapture: true,
      },
    })
    intents.push(done.intent.intent)
    assistantMessages.push(done.message.content)
    transcript.push({ role: 'ASSISTANT', content: done.message.content })
    traceIds.push(done.traceId)
    llmCallCount += 1
    const trace = await input.prisma.aiTrace.findUnique({
      where: { id: done.traceId },
    })
    if (trace?.estimatedCostCad) estimatedCostCad += trace.estimatedCostCad
  }

  const context = await loadIntakeAiContext(input.prisma, evalDraft.id)
  const submissionReady = isIntakeSubmissionReady(context)
  const missingRequired = context.missingRequired.map((item) =>
    typeof item === 'string'
      ? item
      : `${item.scope}:${item.fieldKey}${item.flowIndex != null ? `#${item.flowIndex}` : ''}`,
  )
  const score = scoreScenario({
    definition,
    intents,
    assistantMessages,
    followUpQuestions,
    actual: {
      projectValues: asRecord(context.request.projectValues),
      flows: context.request.flows.map((flow) => ({
        platform: flow.platform,
        requestType: flow.requestType,
        values: asRecord(flow.values),
      })),
      missingRequired,
      submissionReady,
      llmCallCount,
      exchangeCount: messages.length,
    },
  })

  return {
    score,
    transcript,
    traceIds,
    latencyMs: Date.now() - startedAt,
    estimatedCostCad,
    llmCallCount,
    exchangeCount: messages.length,
    actual: {
      intents,
      projectValues: asRecord(context.request.projectValues),
      flows: context.request.flows.map((flow) => ({
        platform: flow.platform,
        requestType: flow.requestType,
        values: asRecord(flow.values),
      })),
      missingRequired,
      submissionReady,
    },
  }
}

export async function createAndStartEvaluationRun(input: {
  prisma: PrismaClient
  env: Env
  actorId: string
  name: string
  scenarioIds?: string[]
  includeHeldOut?: boolean
  comparisonMode?: boolean
  candidatePromptVersionId?: string
  candidateConfigVersionId?: string
  costBudgetCad?: number
  maxScenarios?: number
  maxTurns?: number
  maxApiCalls?: number
  confirmCost?: boolean
  runKind?: string
}) {
  const maxScenarios = input.maxScenarios ?? 25
  const maxTurns = input.maxTurns ?? 6
  const maxApiCalls = input.maxApiCalls ?? 40

  const scenarios = await input.prisma.evaluationScenario.findMany({
    where: {
      enabled: true,
      ...(input.scenarioIds?.length
        ? { id: { in: input.scenarioIds } }
        : input.includeHeldOut
          ? {}
          : { isHeldOut: false }),
    },
    orderBy: { key: 'asc' },
    take: maxScenarios,
  })

  if (scenarios.length === 0) {
    throw Object.assign(new Error('No evaluation scenarios selected'), {
      statusCode: 400,
    })
  }

  if (scenarios.length >= 10 && !input.confirmCost) {
    throw Object.assign(
      new Error(
        'Running a complete suite requires confirmCost=true. Estimated cost is approximate.',
      ),
      { statusCode: 400 },
    )
  }

  const baselinePrompt = await getPublishedPrompt(
    input.prisma,
    AGENT_IDS.INTELLIGENT_INTAKE,
  )
  const baselineConfig = await getPublishedConfig(
    input.prisma,
    AGENT_IDS.INTELLIGENT_INTAKE,
  )
  const candidatePrompt = input.candidatePromptVersionId
    ? await input.prisma.aiPromptVersion.findUnique({
        where: { id: input.candidatePromptVersionId },
      })
    : null
  const candidateConfig = input.candidateConfigVersionId
    ? await input.prisma.aiModelConfigVersion.findUnique({
        where: { id: input.candidateConfigVersionId },
      })
    : null

  const run = await input.prisma.evaluationRun.create({
    data: {
      name: input.name,
      status: 'PENDING',
      runKind: input.runKind ?? (input.comparisonMode ? 'comparison' : 'suite'),
      comparisonMode: Boolean(input.comparisonMode),
      baselinePromptVersionId: baselinePrompt?.id,
      candidatePromptVersionId: candidatePrompt?.id,
      baselineConfigVersionId: baselineConfig?.id,
      candidateConfigVersionId: candidateConfig?.id,
      costBudgetCad: input.costBudgetCad,
      parameters: {
        maxScenarios,
        maxTurns,
        maxApiCalls,
        includeHeldOut: Boolean(input.includeHeldOut),
        costIsApproximate: true,
      },
      createdById: input.actorId,
    },
  })

  await recordAdminAudit(input.prisma, {
    actorId: input.actorId,
    action: 'evaluation.started',
    targetType: 'EvaluationRun',
    targetId: run.id,
    details: {
      scenarioCount: scenarios.length,
      comparisonMode: Boolean(input.comparisonMode),
    },
  })

  // Fire-and-forget bounded in-process execution (no external queue).
  void executeEvaluationRun({
    prisma: input.prisma,
    env: input.env,
    runId: run.id,
    scenarios,
    maxTurns,
    maxApiCalls,
    comparisonMode: Boolean(input.comparisonMode),
    candidatePromptVersion: candidatePrompt?.version,
    candidateConfigVersion: candidateConfig?.version,
    baselinePromptVersion: baselinePrompt?.version,
    baselineConfigVersion: baselineConfig?.version,
    actorId: input.actorId,
  })

  return run
}

async function executeEvaluationRun(input: {
  prisma: PrismaClient
  env: Env
  runId: string
  scenarios: Array<{
    id: string
    key: string
    name: string
    version: number
    agentOrWorkflow: string
    evaluationType: string
    definition: unknown
  }>
  maxTurns: number
  maxApiCalls: number
  comparisonMode: boolean
  candidatePromptVersion?: string
  candidateConfigVersion?: string
  baselinePromptVersion?: string
  baselineConfigVersion?: string
  actorId: string
}) {
  activeRuns.set(input.runId, { cancelRequested: false })
  await input.prisma.evaluationRun.update({
    where: { id: input.runId },
    data: { status: 'RUNNING', startedAt: new Date() },
  })

  const arms: Array<'baseline' | 'candidate'> = input.comparisonMode
    ? ['baseline', 'candidate']
    : ['baseline']

  try {
    for (const scenario of input.scenarios) {
      const state = activeRuns.get(input.runId)
      const runRow = await input.prisma.evaluationRun.findUnique({
        where: { id: input.runId },
      })
      if (state?.cancelRequested || runRow?.cancelRequested) {
        await input.prisma.evaluationRun.update({
          where: { id: input.runId },
          data: { status: 'CANCELLED', endedAt: new Date() },
        })
        return
      }

      for (const arm of arms) {
        const resultRow = await input.prisma.evaluationScenarioResult.create({
          data: {
            runId: input.runId,
            scenarioId: scenario.id,
            scenarioVersion: scenario.version,
            scenarioSnapshot: {
              key: scenario.key,
              name: scenario.name,
              definition: scenario.definition,
              agentOrWorkflow: scenario.agentOrWorkflow,
              evaluationType: scenario.evaluationType,
            } as Prisma.InputJsonValue,
            arm,
            status: 'RUNNING',
            startedAt: new Date(),
          },
        })

        try {
          const runtimeOverrides =
            arm === 'candidate'
              ? {
                  promptVersion: input.candidatePromptVersion,
                  modelConfigVersion: input.candidateConfigVersion,
                }
              : {
                  promptVersion: input.baselinePromptVersion,
                  modelConfigVersion: input.baselineConfigVersion,
                }

          const executed = await executeScenario({
            prisma: input.prisma,
            env: input.env,
            userId: input.actorId,
            runId: input.runId,
            scenario,
            arm,
            runtimeOverrides,
            maxTurns: input.maxTurns,
            maxApiCalls: input.maxApiCalls,
          })

          await input.prisma.evaluationScenarioResult.update({
            where: { id: resultRow.id },
            data: {
              status: executed.score.passed ? 'PASSED' : 'FAILED',
              metrics: executed.score.metrics as unknown as Prisma.InputJsonValue,
              expected: scenarioDefinitionSchema.parse(scenario.definition)
                .expected as unknown as Prisma.InputJsonValue,
              actual: executed.actual as unknown as Prisma.InputJsonValue,
              failedAssertions:
                executed.score.failedAssertions as unknown as Prisma.InputJsonValue,
              transcript: executed.transcript as unknown as Prisma.InputJsonValue,
              turnResults: {
                fieldDiffs: executed.score.fieldDiffs,
                llmCallCount: executed.llmCallCount,
              } as Prisma.InputJsonValue,
              traceIds: executed.traceIds,
              latencyMs: executed.latencyMs,
              estimatedCostCad: executed.estimatedCostCad,
              endedAt: new Date(),
            },
          })
        } catch (error) {
          await input.prisma.evaluationScenarioResult.update({
            where: { id: resultRow.id },
            data: {
              status: 'EXECUTION_ERROR',
              errorMessage:
                error instanceof Error ? error.message.slice(0, 500) : 'Unknown error',
              endedAt: new Date(),
            },
          })
        }
      }
    }

    const results = await input.prisma.evaluationScenarioResult.findMany({
      where: { runId: input.runId },
    })
    const summary = aggregateRunMetrics(
      results.map((result) => ({
        status: result.status,
        metrics: (result.metrics as never) ?? null,
        estimatedCostCad: result.estimatedCostCad,
        latencyMs: result.latencyMs,
        exchangeCount: Array.isArray(result.transcript)
          ? Math.ceil(result.transcript.length / 2)
          : undefined,
      })),
    )

    const baselineResults = results.filter((r) => r.arm === 'baseline')
    const candidateResults = results.filter((r) => r.arm === 'candidate')
    const gateResult = input.comparisonMode
      ? {
          baselinePassRate: aggregateRunMetrics(
            baselineResults.map((r) => ({
              status: r.status,
              metrics: (r.metrics as never) ?? null,
              estimatedCostCad: r.estimatedCostCad,
              latencyMs: r.latencyMs,
            })),
          ).passRate,
          candidatePassRate: aggregateRunMetrics(
            candidateResults.map((r) => ({
              status: r.status,
              metrics: (r.metrics as never) ?? null,
              estimatedCostCad: r.estimatedCostCad,
              latencyMs: r.latencyMs,
            })),
          ).passRate,
          recommendation: (() => {
            const baselinePassRate =
              aggregateRunMetrics(
                baselineResults.map((r) => ({
                  status: r.status,
                  metrics: (r.metrics as never) ?? null,
                  estimatedCostCad: r.estimatedCostCad,
                  latencyMs: r.latencyMs,
                })),
              ).passRate ?? 0
            const candidatePassRate =
              aggregateRunMetrics(
                candidateResults.map((r) => ({
                  status: r.status,
                  metrics: (r.metrics as never) ?? null,
                  estimatedCostCad: r.estimatedCostCad,
                  latencyMs: r.latencyMs,
                })),
              ).passRate ?? 0
            if (candidatePassRate < baselinePassRate) return 'candidate_regressed'
            if (candidatePassRate === 0 && baselinePassRate === 0) {
              return 'insufficient_evidence'
            }
            return 'candidate_meets_or_exceeds_baseline'
          })(),
        }
      : {
          recommendation:
            (summary.passRate ?? 0) >= 0.7
              ? 'baseline_acceptable'
              : 'baseline_needs_improvement',
        }

    const anyError = results.some((r) => r.status === 'EXECUTION_ERROR')
    const anyFailed = results.some((r) => r.status === 'FAILED')

    await input.prisma.evaluationRun.update({
      where: { id: input.runId },
      data: {
        status: anyError ? 'EXECUTION_ERROR' : anyFailed ? 'FAILED' : 'PASSED',
        summaryMetrics: summary as unknown as Prisma.InputJsonValue,
        gateResult: gateResult as unknown as Prisma.InputJsonValue,
        estimatedCostCad: summary.estimatedCostCad,
        endedAt: new Date(),
      },
    })
  } catch (error) {
    await input.prisma.evaluationRun.update({
      where: { id: input.runId },
      data: {
        status: 'EXECUTION_ERROR',
        endedAt: new Date(),
        summaryMetrics: {
          error: error instanceof Error ? error.message : 'Unknown error',
        },
      },
    })
  } finally {
    activeRuns.delete(input.runId)
  }
}
