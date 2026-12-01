import type { Prisma } from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { createOpenAiClient } from '../ai/openai-client.js'
import { finishTrace, startTrace } from '../ai/tracing.js'
import {
  DELIVERY_ESCALATION_PROMPT_VERSION,
  runDeliveryEscalationAgent,
  type EscalationAgentMode,
  type EscalationResolutionPhase,
} from './delivery-escalation-agent.js'
import {
  ESCALATION_BUSINESS_FALLBACK_BLOCKER,
  ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED,
  ESCALATION_BUSINESS_FALLBACK_GUIDANCE,
  ESCALATION_BUSINESS_FALLBACK_RESOLUTION,
  validateDeliveryEscalationOutput,
} from './delivery-escalation-schema.js'

function fallbackForMode(
  mode: EscalationAgentMode,
  context: unknown,
): string {
  if (mode === 'blocker_analysis') return ESCALATION_BUSINESS_FALLBACK_BLOCKER
  const phase =
    context &&
    typeof context === 'object' &&
    'phase' in context &&
    typeof (context as { phase?: unknown }).phase === 'string'
      ? ((context as { phase: EscalationResolutionPhase }).phase)
      : null
  if (phase === 'correction_submitted') {
    return ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED
  }
  if (phase === 'resolution_accepted') {
    return ESCALATION_BUSINESS_FALLBACK_RESOLUTION
  }
  return ESCALATION_BUSINESS_FALLBACK_GUIDANCE
}

const STALE_GENERATING_MS = 3 * 60 * 1000

/**
 * Idempotent AI escalation generation with claim-lock.
 * AI failure never blocks the human escalation workflow — callers already
 * persisted fallback business text; this updates the AI communication row.
 */
export async function ensureEscalationAiGeneration(
  prisma: PrismaClient,
  env: Env,
  input: {
    communicationId: string
    actorId: string
    correlationId: string
    mode: EscalationAgentMode
    context: unknown
    forceRegenerate?: boolean
  },
): Promise<{
  skipped: boolean
  reason?: string
  status: string
}> {
  const row = await prisma.deliveryEscalationAiCommunication.findUnique({
    where: { id: input.communicationId },
  })
  if (!row) {
    return { skipped: true, reason: 'not_found', status: 'MISSING' }
  }

  if (
    !input.forceRegenerate &&
    (row.generationStatus === 'GENERATED' || row.generationStatus === 'STALE')
  ) {
    return {
      skipped: true,
      reason: 'already_terminal',
      status: row.generationStatus,
    }
  }

  const now = Date.now()
  const startedAt = row.updatedAt?.getTime() ?? 0
  const isStaleGenerating =
    row.generationStatus === 'GENERATING' &&
    now - startedAt > STALE_GENERATING_MS

  if (
    !input.forceRegenerate &&
    row.generationStatus === 'GENERATING' &&
    !isStaleGenerating
  ) {
    return { skipped: true, reason: 'in_progress', status: 'GENERATING' }
  }

  const claimed = await prisma.deliveryEscalationAiCommunication.updateMany({
    where: {
      id: row.id,
      generationStatus: {
        in: ['PENDING', 'FAILED', 'GENERATING', 'STALE'],
      },
    },
    data: {
      generationStatus: 'GENERATING',
      generationError: null,
    },
  })
  if (claimed.count !== 1) {
    return { skipped: true, reason: 'claim_failed', status: 'GENERATING' }
  }

  const fallbackBusiness = fallbackForMode(input.mode, input.context)

  const client = createOpenAiClient(env)
  const trace = await startTrace(prisma, {
    correlationId: input.correlationId,
    userId: input.actorId,
    workflowName: 'delivery_escalation',
    executionType: 'BUSINESS',
    agentName: 'DeliveryEscalationAgent',
    promptVersion: DELIVERY_ESCALATION_PROMPT_VERSION,
  })

  try {
    const agentOut = await runDeliveryEscalationAgent({
      prisma,
      env,
      client,
      traceId: trace.id,
      mode: input.mode,
      context: input.context,
    })

    const validated = validateDeliveryEscalationOutput(agentOut.result)
    if (!validated.ok) {
      throw new Error(validated.errors.join('; '))
    }

    const generatedAt = new Date()
    await prisma.deliveryEscalationAiCommunication.update({
      where: { id: row.id },
      data: {
        technicalSummary: validated.result.technicalSummary,
        businessUpdate: validated.result.businessUpdate,
        generationStatus: 'GENERATED',
        generationError: null,
        promptVersion: agentOut.promptVersion,
        modelConfigVersion: agentOut.modelConfigVersion,
        model: agentOut.model,
        generatedAt,
      },
    })

    // Attach AI analysis event when blocker analysis succeeds.
    if (input.mode === 'blocker_analysis') {
      const event = await prisma.deliveryEscalationEvent.create({
        data: {
          escalationId: row.escalationId,
          kind: 'AI_BLOCKER_ANALYSIS',
          actorId: null,
          technicalBody: validated.result.technicalSummary,
          businessBody: validated.result.businessUpdate,
          isTechnicalRestricted: true,
          payload: {
            communicationId: row.id,
            mode: input.mode,
          } as Prisma.InputJsonValue,
        },
      })
      await prisma.deliveryEscalationAiCommunication.update({
        where: { id: row.id },
        data: { eventId: event.id },
      })
    } else {
      const event = await prisma.deliveryEscalationEvent.create({
        data: {
          escalationId: row.escalationId,
          kind: 'AI_RESOLUTION_UPDATE',
          actorId: null,
          technicalBody: validated.result.technicalSummary,
          businessBody: validated.result.businessUpdate,
          isTechnicalRestricted: true,
          payload: {
            communicationId: row.id,
            mode: input.mode,
          } as Prisma.InputJsonValue,
        },
      })
      await prisma.deliveryEscalationAiCommunication.update({
        where: { id: row.id },
        data: { eventId: event.id },
      })
    }

    await finishTrace(prisma, trace.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      agentName: 'DeliveryEscalationAgent',
      promptVersion: agentOut.promptVersion,
      modelConfigVersion: agentOut.modelConfigVersion,
    })

    return { skipped: false, status: 'GENERATED' }
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 500) : 'AI generation failed'

    await prisma.deliveryEscalationAiCommunication.update({
      where: { id: row.id },
      data: {
        generationStatus: 'FAILED',
        generationError: message,
        // Keep any prior businessUpdate; ensure fallback is present.
        businessUpdate: row.businessUpdate?.trim()
          ? row.businessUpdate
          : fallbackBusiness,
      },
    })

    await finishTrace(prisma, trace.id, {
      status: 'FAILED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      errorCategory: 'llm',
    }).catch(() => undefined)

    // Do not throw — human workflow already progressed.
    return { skipped: false, status: 'FAILED', reason: message }
  }
}

/** Fire-and-forget after commit; swallows errors. */
export function triggerEscalationAiAfterCommit(
  prisma: PrismaClient,
  env: Env,
  input: {
    communicationId: string
    actorId: string
    correlationId: string
    mode: EscalationAgentMode
    context: unknown
  },
): void {
  void ensureEscalationAiGeneration(prisma, env, input).catch(() => undefined)
}
