import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { PRICING_ASSUMPTIONS_NOTE } from '../ai/pricing.js'

interface ObservabilityRoutesOptions {
  prisma: PrismaClient
  env: Env
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  )
  return sorted[index] ?? null
}

export const observabilityRoutes: FastifyPluginAsync<
  ObservabilityRoutesOptions
> = async (app, options) => {
  const requireObservability = app.requirePermission(
    (permissions) => permissions.canAccessObservability,
  )

  app.get(
    '/api/v1/observability/overview',
    { preHandler: [requireObservability] },
    async (request) => {
      const traces = await options.prisma.aiTrace.findMany({
        orderBy: { startedAt: 'desc' },
        take: 500,
      })
      const durations = traces
        .map((trace) => trace.durationMs)
        .filter((value): value is number => typeof value === 'number')
        .sort((a, b) => a - b)

      const totalInput = traces.reduce((sum, t) => sum + t.inputTokens, 0)
      const totalCached = traces.reduce(
        (sum, t) => sum + t.cachedInputTokens,
        0,
      )
      const totalOutput = traces.reduce((sum, t) => sum + t.outputTokens, 0)
      const costParts = traces
        .map((t) => t.estimatedCostCad)
        .filter((value): value is number => typeof value === 'number')

      return {
        overview: {
          totalTraces: traces.length,
          succeeded: traces.filter((t) => t.status === 'SUCCEEDED').length,
          failed: traces.filter((t) => t.status === 'FAILED').length,
          partial: traces.filter((t) => t.status === 'PARTIAL').length,
          llmCalls: traces.reduce((sum, t) => sum + t.llmCallCount, 0),
          totalTokens: totalInput + totalOutput,
          inputTokens: totalInput,
          outputTokens: totalOutput,
          cachedInputTokens: totalCached,
          cacheUtilization:
            totalInput === 0
              ? 0
              : Number(((totalCached / totalInput) * 100).toFixed(2)),
          estimatedCostCad:
            costParts.length === 0
              ? null
              : Number(
                  costParts.reduce((sum, value) => sum + value, 0).toFixed(6),
                ),
          averageLatencyMs:
            durations.length === 0
              ? null
              : Math.round(
                  durations.reduce((sum, value) => sum + value, 0) /
                    durations.length,
                ),
          p95LatencyMs: percentile(durations, 95),
          pricingNote: PRICING_ASSUMPTIONS_NOTE,
          usdToCad: options.env.OPENAI_USD_TO_CAD,
        },
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/observability/traces',
    { preHandler: [requireObservability] },
    async (request) => {
      const query = z
        .object({
          q: z.string().optional(),
          status: z
            .enum(['RUNNING', 'SUCCEEDED', 'FAILED', 'PARTIAL'])
            .optional(),
          workflow: z.string().optional(),
          executionType: z
            .enum(['BUSINESS', 'EVALUATION', 'DEBUG_REPLAY', 'CANDIDATE_TEST'])
            .optional(),
          agent: z.string().optional(),
          model: z.string().optional(),
          promptVersion: z.string().optional(),
          limit: z.coerce.number().int().positive().max(200).default(50),
        })
        .parse(request.query)

      const traces = await options.prisma.aiTrace.findMany({
        where: {
          status: query.status,
          executionType: query.executionType,
          agentName: query.agent
            ? { contains: query.agent, mode: 'insensitive' }
            : undefined,
          promptVersion: query.promptVersion,
          workflowName: query.workflow
            ? { contains: query.workflow, mode: 'insensitive' }
            : undefined,
          spans: query.model
            ? { some: { model: { contains: query.model, mode: 'insensitive' } } }
            : undefined,
          OR: query.q
            ? [
                { correlationId: { contains: query.q, mode: 'insensitive' } },
                { id: { contains: query.q, mode: 'insensitive' } },
                {
                  request: {
                    publicId: { contains: query.q, mode: 'insensitive' },
                  },
                },
              ]
            : undefined,
        },
        include: {
          request: { select: { id: true, publicId: true, isEvaluation: true } },
          user: { select: { id: true, name: true, email: true, role: true } },
        },
        orderBy: { startedAt: 'desc' },
        take: query.limit,
      })

      return {
        traces: traces.map((trace) => ({
          id: trace.id,
          startedAt: trace.startedAt,
          endedAt: trace.endedAt,
          workflowName: trace.workflowName,
          executionType: trace.executionType,
          agentName: trace.agentName,
          promptVersion: trace.promptVersion,
          modelConfigVersion: trace.modelConfigVersion,
          templateVersion: trace.templateVersion,
          timeToFirstVisibleMs: trace.timeToFirstVisibleMs,
          status: trace.status,
          durationMs: trace.durationMs,
          llmCallCount: trace.llmCallCount,
          inputTokens: trace.inputTokens,
          outputTokens: trace.outputTokens,
          cachedInputTokens: trace.cachedInputTokens,
          estimatedCostCad: trace.estimatedCostCad,
          correlationId: trace.correlationId,
          conversationId: trace.conversationId,
          request: trace.request,
          user: trace.user,
          errorCategory: trace.errorCategory,
        })),
        pricingNote: PRICING_ASSUMPTIONS_NOTE,
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/observability/traces/:id',
    { preHandler: [requireObservability] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const trace = await options.prisma.aiTrace.findUnique({
        where: { id: params.id },
        include: {
          request: { select: { id: true, publicId: true } },
          user: { select: { id: true, name: true, email: true, role: true } },
          spans: { orderBy: { startedAt: 'asc' } },
        },
      })
      if (!trace) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Trace not found',
          requestId: request.requestId,
        })
      }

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
          estimatedCostUsd: trace.estimatedCostUsd,
          estimatedCostCad: trace.estimatedCostCad,
          errorCategory: trace.errorCategory,
          request: trace.request,
          user: trace.user,
          spans: trace.spans.map((span) => ({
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
            estimatedCostUsd: span.estimatedCostUsd,
            estimatedCostCad: span.estimatedCostCad,
            status: span.status,
            retryAttempt: span.retryAttempt,
            errorSanitized: span.errorSanitized,
            metadata: span.metadata,
          })),
        },
        pricingNote: PRICING_ASSUMPTIONS_NOTE,
        usdToCad: options.env.OPENAI_USD_TO_CAD,
        requestId: request.requestId,
      }
    },
  )
}
