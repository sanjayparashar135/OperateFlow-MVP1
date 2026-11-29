import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { processIntakeMessage } from '../ai/orchestrator.js'
import { createDraftRequest } from '../intake/request-service.js'
import { recordAdminAudit } from './audit.js'
import { getDebugBundle } from './debug-capture.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

/**
 * Replay a captured interaction without modifying the original business request.
 * Uses an isolated evaluation draft and non-persisting validation when requested.
 */
export async function replayCapturedInteraction(input: {
  prisma: PrismaClient
  env: Env
  actorId: string
  traceId: string
  spanId?: string
  promptVersion?: string
  modelConfigVersion?: string
  confirmPaidCall: boolean
}) {
  if (!input.confirmPaidCall) {
    throw Object.assign(
      new Error('Replay requires confirmPaidCall=true before making a paid API call'),
      { statusCode: 400 },
    )
  }

  const bundle = await getDebugBundle(input.prisma, input.traceId, input.spanId)
  if (!bundle) {
    throw Object.assign(new Error('Trace not found'), { statusCode: 404 })
  }

  const span =
    bundle.spans.find((item) => item.operationType === 'llm') ?? bundle.spans[0]
  if (!span?.debugCapture || span.debugCapture.captureUnavailable) {
    throw Object.assign(
      new Error(
        span?.debugCapture?.unavailableReason ??
          'Debug data is unavailable for this interaction. Enable debug capture and re-run to capture exact payloads.',
      ),
      { statusCode: 400 },
    )
  }

  const requestPayload = asRecord(span.debugCapture.requestPayload)
  const userPayload = asRecord(requestPayload.userPayload)
  const userMessage =
    (typeof userPayload.latestUserMessage === 'string' &&
      userPayload.latestUserMessage) ||
    (typeof userPayload.userMessage === 'string' && userPayload.userMessage) ||
    null

  if (!userMessage) {
    throw Object.assign(
      new Error('Captured request does not include a recoverable user message'),
      { statusCode: 400 },
    )
  }

  const evalDraft = await createDraftRequest(
    input.prisma,
    { id: input.actorId, name: 'Debug Replay' },
    { isEvaluation: true },
  )

  const result = await processIntakeMessage({
    prisma: input.prisma,
    env: input.env,
    requestId: evalDraft.id,
    userId: input.actorId,
    correlationId: `replay-${input.traceId}-${Date.now()}`,
    userMessage,
    executionType: 'DEBUG_REPLAY',
    skipDraftPersist: false,
    runtimeOverrides: {
      promptVersion: input.promptVersion,
      modelConfigVersion: input.modelConfigVersion,
      forceDebugCapture: true,
    },
  })

  const replayTrace = await input.prisma.aiTrace.findUnique({
    where: { id: result.traceId },
  })

  await recordAdminAudit(input.prisma, {
    actorId: input.actorId,
    action: 'debug.replay_executed',
    targetType: 'AiTrace',
    targetId: result.traceId,
    details: {
      originalTraceId: input.traceId,
      evaluationRequestId: evalDraft.id,
    },
  })

  return {
    original: {
      traceId: input.traceId,
      spanId: span.id,
      response: span.debugCapture.responsePayload,
      validation: span.debugCapture.validationSummary,
      persistence: span.debugCapture.persistenceSummary,
    },
    replay: {
      traceId: result.traceId,
      assistantMessage: result.message.content,
      intent: result.intent,
      applySummary: result.applySummary,
      request: result.request,
      latencyMs: replayTrace?.durationMs ?? null,
      inputTokens: replayTrace?.inputTokens ?? null,
      outputTokens: replayTrace?.outputTokens ?? null,
      estimatedCostCad: replayTrace?.estimatedCostCad ?? null,
    },
  }
}
