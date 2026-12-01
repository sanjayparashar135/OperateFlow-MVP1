import { createHash } from 'node:crypto'
import type { Prisma } from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { createOpenAiClient } from '../ai/openai-client.js'
import { finishTrace, startTrace } from '../ai/tracing.js'
import {
  DELIVERY_PLANNING_PROMPT_VERSION,
  runDeliveryPlanningAgent,
} from './delivery-planning-agent.js'
import { validateDeliveryPlanningOutput } from './delivery-planning-schema.js'
import {
  hashCandidateContext,
  matchDeliveryResources,
  type MatchCandidate,
} from './matching.js'
import { loadFlowPlanningInputs } from './planning-context.js'

const STALE_GENERATING_MS = 3 * 60 * 1000

function fingerprint(payload: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex')
    .slice(0, 32)
}

/**
 * Idempotent AI delivery-planning generation with claim-lock.
 * Mirrors ensureRequestAssessmentGeneration patterns.
 */
export async function ensureDeliveryPlanningGeneration(
  prisma: PrismaClient,
  env: Env,
  input: {
    flowId: string
    actorId: string
    correlationId: string
    forceRegenerate?: boolean
  },
) {
  const planning = await loadFlowPlanningInputs(prisma, input.flowId)
  const candidates = matchDeliveryResources({
    technology: planning.technology,
    effortHours: planning.approvedEffortHours,
    targetGoLiveDate: planning.targetGoLiveDate,
    resources: planning.resourcesForMatching,
  })

  const candidateContext = {
    approvedEstimationVersion: planning.approvedEstimationVersion,
    approvedEffortHours: planning.approvedEffortHours,
    technology: planning.technology,
    targetGoLiveDate: planning.targetGoLiveDate,
    candidates: candidates.map((c) => ({
      resourceId: c.resourceId,
      availableStartDate: c.availableStartDate,
      proposedCompletionDate: c.proposedCompletionDate,
      proficiency: c.proficiency,
      goLiveFeasible: c.goLiveFeasible,
    })),
  }
  const candidateContextHash =
    fingerprint(candidateContext) || hashCandidateContext(candidateContext)

  let recommendation = await prisma.deliveryPlanningRecommendation.findUnique({
    where: { flowId: input.flowId },
  })

  if (!recommendation) {
    recommendation = await prisma.deliveryPlanningRecommendation.create({
      data: {
        requestId: planning.requestId,
        flowId: input.flowId,
        approvedEstimationVersion: planning.approvedEstimationVersion,
        candidateContextHash: '',
        aiGenerationStatus: 'NOT_GENERATED',
      },
    })
  }

  if (
    !input.forceRegenerate &&
    recommendation.aiGenerationStatus === 'GENERATED' &&
    recommendation.candidateContextHash === candidateContextHash
  ) {
    return {
      status: 'GENERATED' as const,
      skipped: true as const,
      reason: 'already_generated',
      recommendation,
      candidates,
    }
  }

  const now = Date.now()
  const startedAt = recommendation.aiGenerationStartedAt?.getTime() ?? 0
  const isStaleGenerating =
    recommendation.aiGenerationStatus === 'GENERATING' &&
    now - startedAt > STALE_GENERATING_MS

  if (
    !input.forceRegenerate &&
    recommendation.aiGenerationStatus === 'GENERATING' &&
    !isStaleGenerating
  ) {
    return {
      status: 'GENERATING' as const,
      skipped: true as const,
      reason: 'in_progress',
      recommendation,
      candidates,
    }
  }

  // Persist deterministic candidates even when AI will not run.
  await prisma.deliveryPlanningRecommendation.update({
    where: { id: recommendation.id },
    data: {
      approvedEstimationVersion: planning.approvedEstimationVersion,
      candidateContextHash,
      candidateContext: candidateContext as unknown as Prisma.InputJsonValue,
    },
  })

  if (candidates.length === 0) {
    const failed = await prisma.deliveryPlanningRecommendation.update({
      where: { id: recommendation.id },
      data: {
        aiGenerationStatus: 'FAILED',
        aiGenerationError:
          'No eligible resources with matching technology skill',
        recommendedResourceId: null,
        resourceId: null,
        recommendationExplanation: null,
        considerations: [],
        risksOrDependencies: [],
      },
    })
    return {
      status: 'FAILED' as const,
      skipped: false as const,
      reason: 'no_candidates',
      recommendation: failed,
      candidates,
    }
  }

  const claimStatuses = input.forceRegenerate
    ? ['NOT_GENERATED', 'GENERATED', 'FAILED', 'GENERATING', 'STALE']
    : isStaleGenerating
      ? ['GENERATING', 'NOT_GENERATED', 'FAILED', 'STALE']
      : recommendation.candidateContextHash &&
          recommendation.candidateContextHash !== candidateContextHash
        ? ['GENERATED', 'FAILED', 'NOT_GENERATED', 'STALE']
        : ['NOT_GENERATED', 'FAILED', 'STALE']

  const claimed = await prisma.deliveryPlanningRecommendation.updateMany({
    where: {
      id: recommendation.id,
      aiGenerationStatus: { in: claimStatuses },
    },
    data: {
      aiGenerationStatus: 'GENERATING',
      aiGenerationStartedAt: new Date(),
      aiGenerationError: null,
      candidateContextHash,
      candidateContext: candidateContext as unknown as Prisma.InputJsonValue,
      approvedEstimationVersion: planning.approvedEstimationVersion,
    },
  })

  if (claimed.count !== 1) {
    const fresh = await prisma.deliveryPlanningRecommendation.findUniqueOrThrow({
      where: { id: recommendation.id },
    })
    return {
      status: fresh.aiGenerationStatus,
      skipped: true as const,
      reason: 'claim_failed',
      recommendation: fresh,
      candidates,
    }
  }

  const top = candidates[0]!
  const client = createOpenAiClient(env)
  const trace = await startTrace(prisma, {
    correlationId: input.correlationId,
    userId: input.actorId,
    workflowName: 'delivery_planning',
    requestId: planning.requestId,
    agentName: 'DeliveryPlanningAgent',
    promptVersion: DELIVERY_PLANNING_PROMPT_VERSION,
  })

  try {
    const agentOut = await runDeliveryPlanningAgent({
      prisma,
      env,
      client,
      traceId: trace.id,
      flowContext: {
        requestPublicId: planning.publicId,
        flowKey: planning.flowKey,
        flowName: planning.flowName,
        technology: planning.technology,
        requestType: planning.requestType,
        approvedEffortHours: planning.approvedEffortHours,
        approvedEstimationVersion: planning.approvedEstimationVersion,
        targetGoLiveDate: planning.targetGoLiveDate,
        projectCode: planning.projectCode,
        expectedBusinessLogic: planning.expectedBusinessLogic,
      },
      rankedCandidates: candidates,
      defaultRecommendedResourceId: top.resourceId,
    })

    const validated = validateDeliveryPlanningOutput(
      agentOut.result,
      candidates.map((c) => c.resourceId),
    )

    if (!validated.ok) {
      const failed = await prisma.deliveryPlanningRecommendation.update({
        where: { id: recommendation.id },
        data: {
          aiGenerationStatus: 'FAILED',
          aiGenerationError: validated.errors.join('; '),
          candidateContext: candidateContext as unknown as Prisma.InputJsonValue,
          candidateContextHash,
          // Keep deterministic top pick available for manual planning UX.
          recommendedResourceId: top.resourceId,
          resourceId: top.resourceId,
        },
      })
      await finishTrace(prisma, trace.id, {
        status: 'FAILED',
        usdToCad: env.OPENAI_USD_TO_CAD,
        errorCategory: 'validation',
      })
      return {
        status: 'FAILED' as const,
        skipped: false as const,
        reason: 'validation_failed',
        recommendation: failed,
        candidates,
        errors: validated.errors,
      }
    }

    const saved = await prisma.deliveryPlanningRecommendation.update({
      where: { id: recommendation.id },
      data: {
        aiGenerationStatus: 'GENERATED',
        aiGenerationError: null,
        generatedAt: new Date(),
        recommendedResourceId: validated.result.recommendedResourceId,
        resourceId: validated.result.recommendedResourceId,
        recommendationExplanation: validated.result.recommendationExplanation,
        considerations:
          validated.result.considerations as unknown as Prisma.InputJsonValue,
        risksOrDependencies:
          validated.result
            .risksOrDependencies as unknown as Prisma.InputJsonValue,
        promptVersion: agentOut.promptVersion,
        modelConfigVersion: agentOut.modelConfigVersion,
        model: agentOut.model,
        candidateContext: candidateContext as unknown as Prisma.InputJsonValue,
        candidateContextHash,
        approvedEstimationVersion: planning.approvedEstimationVersion,
      },
    })

    await finishTrace(prisma, trace.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      agentName: 'DeliveryPlanningAgent',
      promptVersion: agentOut.promptVersion,
      modelConfigVersion: agentOut.modelConfigVersion,
    })

    return {
      status: 'GENERATED' as const,
      skipped: false as const,
      recommendation: saved,
      candidates,
      suggestion: validated.result,
      traceId: trace.id,
      promptVersion: agentOut.promptVersion,
      model: agentOut.model,
    }
  } catch (error) {
    const err = error as { message?: string; statusCode?: number; code?: string }
    const failed = await prisma.deliveryPlanningRecommendation.update({
      where: { id: recommendation.id },
      data: {
        aiGenerationStatus: 'FAILED',
        aiGenerationError: err.message ?? 'Delivery planning AI failed',
        candidateContext: candidateContext as unknown as Prisma.InputJsonValue,
        candidateContextHash,
        // Deterministic candidates remain usable for manual planning.
        recommendedResourceId: top.resourceId,
        resourceId: top.resourceId,
      },
    })
    try {
      await finishTrace(prisma, trace.id, {
        status: 'FAILED',
        usdToCad: env.OPENAI_USD_TO_CAD,
        errorCategory: err.code ?? 'delivery_planning_failed',
      })
    } catch {
      // ignore
    }
    return {
      status: 'FAILED' as const,
      skipped: false as const,
      reason: 'ai_failed',
      recommendation: failed,
      candidates,
      error: err.message,
    }
  }
}

export type { MatchCandidate }
