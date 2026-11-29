import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import { recordAdminAudit } from './audit.js'
import { deepCloneJson, redactSecrets } from './redaction.js'
import {
  cleanupExpiredDebugCaptures,
  getDebugCaptureSettings,
} from './settings.js'

export async function maybeCaptureDebugPayload(
  prisma: PrismaClient,
  input: {
    spanId: string
    traceId: string
    requestPayload?: unknown
    responsePayload?: unknown
    validationSummary?: unknown
    persistenceSummary?: unknown
    force?: boolean
  },
): Promise<void> {
  const settings = await getDebugCaptureSettings(prisma)
  if (!input.force && settings.mode !== 'enabled') return

  const expiresAt = new Date()
  expiresAt.setDate(expiresAt.getDate() + settings.retentionDays)

  const requestPayload = input.requestPayload
    ? (redactSecrets(deepCloneJson(input.requestPayload)) as Prisma.InputJsonValue)
    : undefined
  const responsePayload = input.responsePayload
    ? (redactSecrets(deepCloneJson(input.responsePayload)) as Prisma.InputJsonValue)
    : undefined

  await prisma.aiDebugCapture.upsert({
    where: { spanId: input.spanId },
    create: {
      spanId: input.spanId,
      traceId: input.traceId,
      requestPayload,
      responsePayload,
      validationSummary: input.validationSummary as Prisma.InputJsonValue | undefined,
      persistenceSummary: input.persistenceSummary as
        | Prisma.InputJsonValue
        | undefined,
      redactionApplied: true,
      expiresAt,
    },
    update: {
      requestPayload,
      responsePayload,
      validationSummary: input.validationSummary as Prisma.InputJsonValue | undefined,
      persistenceSummary: input.persistenceSummary as
        | Prisma.InputJsonValue
        | undefined,
      redactionApplied: true,
      captureUnavailable: false,
      unavailableReason: null,
      expiresAt,
    },
  })

  // Opportunistic lightweight cleanup — no separate worker.
  await cleanupExpiredDebugCaptures(prisma)
}

export async function markDebugUnavailable(
  prisma: PrismaClient,
  input: { spanId: string; traceId: string; reason: string },
) {
  await prisma.aiDebugCapture.upsert({
    where: { spanId: input.spanId },
    create: {
      spanId: input.spanId,
      traceId: input.traceId,
      captureUnavailable: true,
      unavailableReason: input.reason,
      redactionApplied: true,
    },
    update: {
      captureUnavailable: true,
      unavailableReason: input.reason,
    },
  })
}

export async function getDebugBundle(
  prisma: PrismaClient,
  traceId: string,
  spanId?: string,
) {
  const trace = await prisma.aiTrace.findUnique({
    where: { id: traceId },
    include: {
      request: {
        select: {
          id: true,
          publicId: true,
          isEvaluation: true,
          projectValues: true,
          templateVersion: true,
          status: true,
          completenessPercent: true,
          flows: {
            orderBy: { sortOrder: 'asc' },
            select: {
              id: true,
              flowKey: true,
              name: true,
              platform: true,
              requestType: true,
              values: true,
            },
          },
        },
      },
      user: { select: { id: true, name: true, email: true, role: true } },
      spans: {
        orderBy: { startedAt: 'asc' },
        include: { debugCapture: true },
      },
      debugCaptures: true,
    },
  })
  if (!trace) return null

  const spans = spanId
    ? trace.spans.filter((span) => span.id === spanId)
    : trace.spans

  return {
    trace: {
      id: trace.id,
      correlationId: trace.correlationId,
      conversationId: trace.conversationId,
      workflowName: trace.workflowName,
      executionType: trace.executionType,
      agentName: trace.agentName,
      promptVersion: trace.promptVersion,
      modelConfigVersion: trace.modelConfigVersion,
      templateVersion: trace.templateVersion,
      timeToFirstVisibleMs: trace.timeToFirstVisibleMs,
      status: trace.status,
      startedAt: trace.startedAt,
      endedAt: trace.endedAt,
      durationMs: trace.durationMs,
      llmCallCount: trace.llmCallCount,
      inputTokens: trace.inputTokens,
      outputTokens: trace.outputTokens,
      cachedInputTokens: trace.cachedInputTokens,
      estimatedCostCad: trace.estimatedCostCad,
      estimatedCostUsd: trace.estimatedCostUsd,
      errorCategory: trace.errorCategory,
      request: trace.request,
      user: trace.user,
    },
    spans: spans.map((span) => ({
      id: span.id,
      parentSpanId: span.parentSpanId,
      name: span.name,
      operationType: span.operationType,
      model: span.model,
      promptVersion: span.promptVersion,
      modelConfigVersion: span.modelConfigVersion,
      startedAt: span.startedAt,
      endedAt: span.endedAt,
      durationMs: span.durationMs,
      inputTokens: span.inputTokens,
      outputTokens: span.outputTokens,
      cachedInputTokens: span.cachedInputTokens,
      reasoningTokens: span.reasoningTokens,
      estimatedCostCad: span.estimatedCostCad,
      status: span.status,
      retryAttempt: span.retryAttempt,
      errorSanitized: span.errorSanitized,
      metadata: span.metadata,
      debugCapture: span.debugCapture
        ? {
            id: span.debugCapture.id,
            requestPayload: span.debugCapture.requestPayload,
            responsePayload: span.debugCapture.responsePayload,
            validationSummary: span.debugCapture.validationSummary,
            persistenceSummary: span.debugCapture.persistenceSummary,
            redactionApplied: span.debugCapture.redactionApplied,
            captureUnavailable: span.debugCapture.captureUnavailable,
            unavailableReason: span.debugCapture.unavailableReason,
            capturedAt: span.debugCapture.capturedAt,
            expiresAt: span.debugCapture.expiresAt,
          }
        : null,
    })),
  }
}

export async function clearDebugCaptures(
  prisma: PrismaClient,
  input: { actorId: string; traceId?: string },
): Promise<number> {
  const result = await prisma.aiDebugCapture.deleteMany({
    where: input.traceId ? { traceId: input.traceId } : undefined,
  })
  await recordAdminAudit(prisma, {
    actorId: input.actorId,
    action: 'debug_capture.cleared',
    targetType: 'AiDebugCapture',
    targetId: input.traceId ?? null,
    details: { deleted: result.count },
  })
  return result.count
}
