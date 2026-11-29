import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import { estimateCostUsd, toCad } from './pricing.js'

export interface TraceHandle {
  id: string
}

export interface SpanHandle {
  id: string
  traceId: string
}

export async function startTrace(
  prisma: PrismaClient,
  input: {
    correlationId: string
    userId: string
    workflowName: string
    requestId?: string
    conversationId?: string
    executionType?: 'BUSINESS' | 'EVALUATION' | 'DEBUG_REPLAY' | 'CANDIDATE_TEST'
    agentName?: string
    promptVersion?: string
    modelConfigVersion?: string
    templateVersion?: number
    evaluationRunId?: string
  },
): Promise<TraceHandle> {
  const trace = await prisma.aiTrace.create({
    data: {
      correlationId: input.correlationId,
      userId: input.userId,
      workflowName: input.workflowName,
      requestId: input.requestId,
      conversationId: input.conversationId,
      executionType: input.executionType ?? 'BUSINESS',
      agentName: input.agentName,
      promptVersion: input.promptVersion,
      modelConfigVersion: input.modelConfigVersion,
      templateVersion: input.templateVersion,
      evaluationRunId: input.evaluationRunId,
      status: 'RUNNING',
    },
  })
  return { id: trace.id }
}

export async function startSpan(
  prisma: PrismaClient,
  input: {
    traceId: string
    parentSpanId?: string
    name: string
    operationType: string
    model?: string
    promptVersion?: string
    modelConfigVersion?: string
    retryAttempt?: number
  },
): Promise<SpanHandle> {
  const span = await prisma.aiSpan.create({
    data: {
      traceId: input.traceId,
      parentSpanId: input.parentSpanId,
      name: input.name,
      operationType: input.operationType,
      model: input.model,
      promptVersion: input.promptVersion,
      modelConfigVersion: input.modelConfigVersion,
      retryAttempt: input.retryAttempt ?? 0,
      status: 'RUNNING',
    },
  })
  return { id: span.id, traceId: input.traceId }
}

export async function finishSpan(
  prisma: PrismaClient,
  spanId: string,
  input: {
    status: 'SUCCEEDED' | 'FAILED' | 'SKIPPED'
    model?: string
    inputTokens?: number
    outputTokens?: number
    cachedInputTokens?: number
    reasoningTokens?: number
    usdToCad: number
    errorSanitized?: string
    metadata?: Prisma.InputJsonValue
  },
) {
  const span = await prisma.aiSpan.findUniqueOrThrow({ where: { id: spanId } })
  const endedAt = new Date()
  const durationMs = endedAt.getTime() - span.startedAt.getTime()
  const model = input.model ?? span.model ?? undefined
  const inputTokens = input.inputTokens ?? 0
  const outputTokens = input.outputTokens ?? 0
  const cachedInputTokens = input.cachedInputTokens ?? 0
  const estimatedCostUsd = model
    ? estimateCostUsd({
        model,
        inputTokens,
        cachedInputTokens,
        outputTokens,
      })
    : null

  await prisma.aiSpan.update({
    where: { id: spanId },
    data: {
      status: input.status,
      endedAt,
      durationMs,
      model: model ?? null,
      inputTokens,
      outputTokens,
      cachedInputTokens,
      reasoningTokens: input.reasoningTokens ?? 0,
      estimatedCostUsd,
      estimatedCostCad: toCad(estimatedCostUsd, input.usdToCad),
      errorSanitized: input.errorSanitized,
      metadata: input.metadata,
    },
  })
}

export async function finishTrace(
  prisma: PrismaClient,
  traceId: string,
  input: {
    status: 'SUCCEEDED' | 'FAILED' | 'PARTIAL'
    errorCategory?: string
    usdToCad: number
    timeToFirstVisibleMs?: number | null
    promptVersion?: string | null
    modelConfigVersion?: string | null
    agentName?: string | null
    conversationId?: string | null
  },
) {
  const spans = await prisma.aiSpan.findMany({ where: { traceId } })
  const endedAt = new Date()
  const trace = await prisma.aiTrace.findUniqueOrThrow({ where: { id: traceId } })
  const llmCallCount = spans.filter((span) => span.operationType === 'llm').length
  const inputTokens = spans.reduce((sum, span) => sum + span.inputTokens, 0)
  const outputTokens = spans.reduce((sum, span) => sum + span.outputTokens, 0)
  const cachedInputTokens = spans.reduce(
    (sum, span) => sum + span.cachedInputTokens,
    0,
  )
  const costParts = spans
    .map((span) => span.estimatedCostUsd)
    .filter((value): value is number => typeof value === 'number')
  const estimatedCostUsd =
    costParts.length === 0
      ? null
      : Number(costParts.reduce((sum, value) => sum + value, 0).toFixed(8))

  await prisma.aiTrace.update({
    where: { id: traceId },
    data: {
      status: input.status,
      endedAt,
      durationMs: endedAt.getTime() - trace.startedAt.getTime(),
      llmCallCount,
      inputTokens,
      outputTokens,
      cachedInputTokens,
      estimatedCostUsd,
      estimatedCostCad: toCad(estimatedCostUsd, input.usdToCad),
      errorCategory: input.errorCategory,
      timeToFirstVisibleMs:
        input.timeToFirstVisibleMs === undefined
          ? undefined
          : input.timeToFirstVisibleMs,
      promptVersion: input.promptVersion ?? undefined,
      modelConfigVersion: input.modelConfigVersion ?? undefined,
      agentName: input.agentName ?? undefined,
      conversationId: input.conversationId ?? undefined,
    },
  })
}
