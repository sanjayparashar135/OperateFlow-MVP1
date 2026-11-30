import type { Prisma } from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { createOpenAiClient } from '../ai/openai-client.js'
import {
  finishSpan,
  finishTrace,
  startSpan,
  startTrace,
} from '../ai/tracing.js'
import { getOrCreateAssessmentDraft } from './assessment-service.js'
import {
  joinBulletLines,
  runRequestAssessmentAgent,
  toAssessmentHistoricalContext,
  validateRequestAssessmentOutput,
  ASSESSMENT_PROMPT_VERSION,
} from './assessment-agent.js'
import {
  ensureAssessmentBaseline,
  calculateIndicativeForFlow,
} from './baseline-service.js'
import {
  calculateHistoricalEstimation,
  calculateHistoricalStatistics,
  parseHistoricalSnapshot,
} from './historical.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

const STALE_GENERATING_MS = 3 * 60 * 1000

export async function previewHistoricalEligibility(
  prisma: PrismaClient,
  flowId: string,
) {
  const flow = await prisma.intakeFlow.findUnique({
    where: { id: flowId },
    include: {
      jiraRecord: true,
      request: { select: { status: true, projectValues: true } },
      assessment: true,
    },
  })
  if (!flow || flow.request.status === 'DRAFT') {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }

  const result = await calculateHistoricalEstimation(prisma, {
    platform: flow.platform,
    requestType: flow.requestType,
    excludeRequestIds: [flow.requestId],
    excludeFlowIds: [flow.id],
    excludeIssueId: flow.jiraRecord?.id,
  })

  const baseline = parseHistoricalSnapshot(
    flow.assessment?.historicalBaselineSnapshot,
  )
  const indicative = parseHistoricalSnapshot(flow.indicativeEstimationSnapshot)

  return {
    flowId: flow.id,
    issueKey: flow.jiraRecord?.issueKey ?? null,
    comparableCount: result.records.length,
    available: result.available,
    classificationResolved: result.classificationResolved,
    categoryLabel: result.categoryLabel,
    message: result.message,
    /** @deprecated Use available — kept for transitional UI. */
    eligibleForAi: result.available,
    historical: result.records.map((item) => ({
      issueKey: item.issueKey,
      summary: item.summary,
      platform: item.platform,
      requestType: item.requestType,
      estimatedEffortHours: item.estimatedEffortHours,
      estimationBreakdown: item.estimationBreakdown,
      finalizedAt: item.finalizedAt,
    })),
    statistics: result.statistics,
    snapshot: result.snapshot,
    baseline,
    indicative,
  }
}

function isBlank(value: string | null | undefined): boolean {
  return !value || !value.trim()
}

function applySuggestionIfEmpty(
  current: string,
  suggestion: string | undefined,
): string {
  if (!isBlank(current)) return current
  return suggestion?.trim() ?? current
}

/**
 * Idempotent AI assessment generation for an editable draft assessment.
 * Uses server-side status locking to prevent duplicate LLM calls.
 */
export async function ensureRequestAssessmentGeneration(
  prisma: PrismaClient,
  env: Env,
  input: {
    flowId: string
    architectId: string
    correlationId: string
    forceRegenerate?: boolean
  },
) {
  await getOrCreateAssessmentDraft(prisma, {
    flowId: input.flowId,
    architectId: input.architectId,
  })

  await ensureAssessmentBaseline(prisma, { flowId: input.flowId })

  const flow = await prisma.intakeFlow.findUnique({
    where: { id: input.flowId },
    include: {
      jiraRecord: true,
      assessment: true,
      request: {
        select: {
          id: true,
          publicId: true,
          status: true,
          projectValues: true,
        },
      },
    },
  })

  if (!flow || !flow.assessment || flow.request.status === 'DRAFT') {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }

  if (flow.assessment.status === 'FINALIZED' && !input.forceRegenerate) {
    return {
      status: flow.assessment.aiGenerationStatus,
      skipped: true as const,
      reason: 'finalized',
      assessment: flow.assessment,
    }
  }

  if (flow.assessment.status === 'FINALIZED') {
    throw Object.assign(new Error('Assessment is already finalized'), {
      statusCode: 409,
      code: 'ALREADY_FINALIZED',
    })
  }

  const now = Date.now()
  const startedAt = flow.assessment.aiGenerationStartedAt?.getTime() ?? 0
  const isStaleGenerating =
    flow.assessment.aiGenerationStatus === 'GENERATING' &&
    now - startedAt > STALE_GENERATING_MS

  if (
    !input.forceRegenerate &&
    flow.assessment.aiGenerationStatus === 'GENERATED'
  ) {
    return {
      status: 'GENERATED' as const,
      skipped: true as const,
      reason: 'already_generated',
      assessment: flow.assessment,
    }
  }

  if (
    !input.forceRegenerate &&
    flow.assessment.aiGenerationStatus === 'GENERATING' &&
    !isStaleGenerating
  ) {
    return {
      status: 'GENERATING' as const,
      skipped: true as const,
      reason: 'in_progress',
      assessment: flow.assessment,
    }
  }

  const claimStatuses = input.forceRegenerate
    ? ['NOT_GENERATED', 'GENERATED', 'FAILED', 'GENERATING']
    : isStaleGenerating
      ? ['GENERATING', 'NOT_GENERATED', 'FAILED']
      : ['NOT_GENERATED', 'FAILED']

  const claimed = await prisma.flowAssessment.updateMany({
    where: {
      id: flow.assessment.id,
      status: 'DRAFT',
      aiGenerationStatus: { in: claimStatuses },
    },
    data: {
      aiGenerationStatus: 'GENERATING',
      aiGenerationStartedAt: new Date(),
      aiGenerationError: null,
    },
  })

  if (claimed.count !== 1) {
    const fresh = await prisma.flowAssessment.findUniqueOrThrow({
      where: { id: flow.assessment.id },
    })
    return {
      status: fresh.aiGenerationStatus,
      skipped: true as const,
      reason: 'claim_failed',
      assessment: fresh,
    }
  }

  const client = createOpenAiClient(env)
  const trace = await startTrace(prisma, {
    correlationId: input.correlationId,
    userId: input.architectId,
    workflowName: 'request_assessment',
    requestId: flow.requestId,
    agentName: 'RequestAssessmentAgent',
    promptVersion: ASSESSMENT_PROMPT_VERSION,
  })

  try {
    const retrievalSpan = await startSpan(prisma, {
      traceId: trace.id,
      name: 'HistoricalAssessmentContextRetrieval',
      operationType: 'deterministic',
      promptVersion: ASSESSMENT_PROMPT_VERSION,
    })

    const historical = await calculateHistoricalEstimation(prisma, {
      platform: flow.platform,
      requestType: flow.requestType,
      excludeRequestIds: [flow.requestId],
      excludeFlowIds: [flow.id],
      excludeIssueId: flow.jiraRecord?.id,
    })

    await finishSpan(prisma, retrievalSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      metadata: {
        referenceCount: historical.records.length,
        platform: flow.platform,
        requestType: flow.requestType,
        categoryLabel: historical.categoryLabel,
      },
    })

    const projectValues = asRecord(flow.request.projectValues)
    const agentOut = await runRequestAssessmentAgent({
      prisma,
      env,
      client,
      traceId: trace.id,
      currentRequest: {
        requestPublicId: flow.request.publicId,
        jiraIssueKey: flow.jiraRecord?.issueKey ?? null,
        flowKey: flow.flowKey,
        name: flow.name,
        platform: flow.platform,
        requestType: flow.requestType,
        requestTitle: projectValues.projectName ?? null,
        projectCode: projectValues.projectCode ?? null,
        expectedGoLiveDate: projectValues.expectedGoLiveDate ?? null,
        expectedBusinessLogic: projectValues.expectedBusinessLogic ?? null,
        requirementDescription: flow.jiraRecord?.requirementDescription ?? null,
      },
      historicalAssessments: toAssessmentHistoricalContext(historical.records),
    })

    const validationSpan = await startSpan(prisma, {
      traceId: trace.id,
      name: 'AssessmentOutputValidation',
      operationType: 'deterministic',
    })

    const validated = validateRequestAssessmentOutput(agentOut.result)
    if (!validated.ok) {
      await finishSpan(prisma, validationSpan.id, {
        status: 'FAILED',
        usdToCad: env.OPENAI_USD_TO_CAD,
        errorSanitized: validated.errors.join('; '),
      })
      await prisma.flowAssessment.update({
        where: { id: flow.assessment.id },
        data: {
          aiGenerationStatus: 'FAILED',
          aiGenerationError: validated.errors.join('; '),
        },
      })
      await finishTrace(prisma, trace.id, {
        status: 'FAILED',
        usdToCad: env.OPENAI_USD_TO_CAD,
        errorCategory: 'validation',
      })
      throw Object.assign(
        new Error(
          `AI assessment validation failed: ${validated.errors.join('; ')}`,
        ),
        { statusCode: 502, code: 'ASSESSMENT_VALIDATION_FAILED' },
      )
    }

    await finishSpan(prisma, validationSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      metadata: {
        assumptionCount: validated.result.assumptions.length,
        dependencyCount: validated.result.dependencies.length,
        riskCount: validated.result.risks.length,
      },
    })

    const persistSpan = await startSpan(prisma, {
      traceId: trace.id,
      name: 'AssessmentSuggestionPersistence',
      operationType: 'persistence',
    })

    // Re-read to preserve architect edits entered while generation ran.
    const latest = await prisma.flowAssessment.findUniqueOrThrow({
      where: { id: flow.assessment.id },
    })

    const suggestedAssumptions = joinBulletLines(validated.result.assumptions)
    const suggestedDependencies = joinBulletLines(validated.result.dependencies)
    const suggestedRisks = joinBulletLines(validated.result.risks)

    const assessment = await prisma.flowAssessment.update({
      where: { id: latest.id },
      data: {
        aiSuggestedSolutionApproach: validated.result.solutionApproach,
        aiAssumptions: suggestedAssumptions || null,
        aiSuggestedDependencies: suggestedDependencies || null,
        aiSuggestedRisks: suggestedRisks || null,
        aiLimitations:
          'AI suggestions are advisory and require Solution Architect review.',
        aiGeneratedAt: new Date(),
        aiGenerationStatus: 'GENERATED',
        aiGenerationError: null,
        solutionApproach: applySuggestionIfEmpty(
          latest.solutionApproach,
          validated.result.solutionApproach,
        ),
        assumptions: applySuggestionIfEmpty(
          latest.assumptions,
          suggestedAssumptions,
        ),
        dependencies: applySuggestionIfEmpty(
          latest.dependencies,
          suggestedDependencies,
        ),
        risksConstraints: applySuggestionIfEmpty(
          latest.risksConstraints,
          suggestedRisks,
        ),
      },
    })

    await finishSpan(prisma, persistSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      metadata: { assessmentId: assessment.id },
    })

    await finishTrace(prisma, trace.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      agentName: 'RequestAssessmentAgent',
      promptVersion: agentOut.promptVersion,
      modelConfigVersion: agentOut.modelConfigVersion,
    })

    return {
      status: 'GENERATED' as const,
      skipped: false as const,
      assessment,
      suggestion: validated.result,
      historicalCount: historical.records.length,
      traceId: trace.id,
      promptVersion: agentOut.promptVersion,
      model: agentOut.model,
    }
  } catch (error) {
    const err = error as { statusCode?: number; code?: string; message?: string }
    try {
      await prisma.flowAssessment.update({
        where: { id: flow.assessment.id },
        data: {
          aiGenerationStatus: 'FAILED',
          aiGenerationError: err.message ?? 'AI assessment generation failed',
        },
      })
    } catch {
      // ignore
    }
    if (!err.statusCode || err.statusCode >= 500) {
      try {
        await finishTrace(prisma, trace.id, {
          status: 'FAILED',
          usdToCad: env.OPENAI_USD_TO_CAD,
          errorCategory: err.code ?? 'assessment_failed',
        })
      } catch {
        // ignore
      }
    }
    throw error
  }
}

/**
 * Apply selected AI suggestion fields onto architect-editable fields.
 * Never overwrites non-empty fields unless confirmOverwrite is true.
 */
export async function applyAiAssessmentSuggestion(
  prisma: PrismaClient,
  input: {
    flowId: string
    architectId: string
    fields?: Array<
      'solutionApproach' | 'assumptions' | 'dependencies' | 'risksConstraints'
    >
    confirmOverwrite?: boolean
  },
) {
  const assessment = await getOrCreateAssessmentDraft(prisma, {
    flowId: input.flowId,
    architectId: input.architectId,
  })
  if (assessment.status === 'FINALIZED') {
    throw Object.assign(new Error('Assessment is already finalized'), {
      statusCode: 409,
    })
  }

  const fields = input.fields ?? [
    'solutionApproach',
    'assumptions',
    'dependencies',
    'risksConstraints',
  ]

  const data: Prisma.FlowAssessmentUpdateInput = {}
  for (const field of fields) {
    if (field === 'solutionApproach') {
      const suggestion = assessment.aiSuggestedSolutionApproach ?? ''
      if (!suggestion.trim()) continue
      if (!isBlank(assessment.solutionApproach) && !input.confirmOverwrite) {
        continue
      }
      data.solutionApproach = suggestion
    }
    if (field === 'assumptions') {
      const suggestion = assessment.aiAssumptions ?? ''
      if (!suggestion.trim()) continue
      if (!isBlank(assessment.assumptions) && !input.confirmOverwrite) continue
      data.assumptions = suggestion
    }
    if (field === 'dependencies') {
      const suggestion = assessment.aiSuggestedDependencies ?? ''
      if (!suggestion.trim()) continue
      if (!isBlank(assessment.dependencies) && !input.confirmOverwrite) continue
      data.dependencies = suggestion
    }
    if (field === 'risksConstraints') {
      const suggestion = assessment.aiSuggestedRisks ?? ''
      if (!suggestion.trim()) continue
      if (!isBlank(assessment.risksConstraints) && !input.confirmOverwrite) {
        continue
      }
      data.risksConstraints = suggestion
    }
  }

  return prisma.flowAssessment.update({
    where: { id: assessment.id },
    data,
  })
}

/** @deprecated Legacy name — redirects to qualitative assessment generation. */
export async function generateAiEstimate(
  prisma: PrismaClient,
  env: Env,
  input: {
    flowId: string
    architectId: string
    correlationId: string
  },
) {
  return ensureRequestAssessmentGeneration(prisma, env, input)
}

export {
  calculateIndicativeForFlow,
  calculateHistoricalStatistics,
  ensureAssessmentBaseline,
}
