import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { Prisma } from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import { isOpenAiConfigured } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { createOpenAiClient } from '../ai/openai-client.js'
import { PRICING_ASSUMPTIONS_NOTE } from '../ai/pricing.js'
import { AGENT_IDS, type AgentId } from './agent-ids.js'
import {
  clearDebugCaptures,
  getDebugBundle,
} from './debug-capture.js'
import {
  createAndStartEvaluationRun,
  requestCancelEvaluationRun,
} from './evaluation/runner.js'
import { scenarioImportSchema } from './evaluation/scenario-schema.js'
import {
  convertFeedbackToScenario,
  createFeedbackItem,
  FEEDBACK_CATEGORIES,
  ROOT_CAUSE_CLASSES,
  updateFeedbackItem,
} from './feedback.js'
import {
  createCandidateConfig,
  listConfigVersions,
  publishConfigVersion,
  rollbackConfigVersion,
  validateModelConfig,
} from './model-config-registry.js'
import {
  createCandidatePrompt,
  listPromptVersions,
  publishPromptVersion,
  rollbackPromptVersion,
  updateDraftPrompt,
} from './prompt-registry.js'
import { replayCapturedInteraction } from './replay.js'
import {
  getDebugCaptureSettings,
  setDebugCaptureSettings,
} from './settings.js'
import { recordAdminAudit } from './audit.js'

interface AiAdminRoutesOptions {
  prisma: PrismaClient
  env: Env
}

const agentIdSchema = z.enum([
  AGENT_IDS.INTENT_CLASSIFICATION,
  AGENT_IDS.INTELLIGENT_INTAKE,
  AGENT_IDS.ESTIMATION_ANALYSIS,
  AGENT_IDS.REQUEST_ASSESSMENT,
  AGENT_IDS.DELIVERY_PLANNING,
  AGENT_IDS.DELIVERY_ESCALATION,
])

export const aiAdminRoutes: FastifyPluginAsync<AiAdminRoutesOptions> = async (
  app,
  options,
) => {
  const requireAiAdmin = app.requirePermission(
    (permissions) => permissions.canManageAiAdministration,
  )
  const requireAdminWorkspace = app.requirePermission(
    (permissions) => permissions.canAccessAdminWorkspace,
  )

  app.get(
    '/api/v1/admin/ai/dashboard',
    { preHandler: [requireAdminWorkspace] },
    async (request) => {
      const since = new Date()
      since.setDate(since.getDate() - 14)

      const traces = await options.prisma.aiTrace.findMany({
        where: { startedAt: { gte: since } },
        orderBy: { startedAt: 'desc' },
        take: 500,
      })
      const durations = traces
        .map((t) => t.durationMs)
        .filter((v): v is number => typeof v === 'number')
        .sort((a, b) => a - b)
      const ttft = traces
        .map((t) => t.timeToFirstVisibleMs)
        .filter((v): v is number => typeof v === 'number')
      const costParts = traces
        .map((t) => t.estimatedCostCad)
        .filter((v): v is number => typeof v === 'number')

      // Active = latest published per agent (historical PUBLISHED siblings may
      // remain until bootstrap archive; runtime also resolves by publishedAt).
      const promptsRaw = await options.prisma.aiPromptVersion.findMany({
        where: { status: 'PUBLISHED' },
        orderBy: { publishedAt: 'desc' },
      })
      const prompts = [
        ...new Map(promptsRaw.map((item) => [item.agentId, item])).values(),
      ]
      const configsRaw = await options.prisma.aiModelConfigVersion.findMany({
        where: { status: 'PUBLISHED' },
        orderBy: { publishedAt: 'desc' },
      })
      const configs = [
        ...new Map(configsRaw.map((item) => [item.agentId, item])).values(),
      ]
      const recentEval = await options.prisma.evaluationRun.findFirst({
        orderBy: { createdAt: 'desc' },
      })
      const openFeedback = await options.prisma.aiFeedbackItem.count({
        where: { status: { in: ['OPEN', 'INVESTIGATING', 'EVALUATING'] } },
      })
      const debugSettings = await getDebugCaptureSettings(options.prisma)

      return {
        dashboard: {
          windowDays: 14,
          traces: {
            total: traces.length,
            succeeded: traces.filter((t) => t.status === 'SUCCEEDED').length,
            failed: traces.filter((t) => t.status === 'FAILED').length,
            partial: traces.filter((t) => t.status === 'PARTIAL').length,
            running: traces.filter((t) => t.status === 'RUNNING').length,
            business: traces.filter((t) => t.executionType === 'BUSINESS').length,
            evaluation: traces.filter((t) => t.executionType === 'EVALUATION').length,
            averageLatencyMs:
              durations.length === 0
                ? null
                : Math.round(
                    durations.reduce((sum, v) => sum + v, 0) / durations.length,
                  ),
            p95LatencyMs:
              durations.length === 0
                ? null
                : durations[
                    Math.min(
                      durations.length - 1,
                      Math.max(0, Math.ceil(0.95 * durations.length) - 1),
                    )
                  ],
            averageTimeToFirstVisibleMs:
              ttft.length === 0
                ? null
                : Math.round(ttft.reduce((sum, v) => sum + v, 0) / ttft.length),
            inputTokens: traces.reduce((sum, t) => sum + t.inputTokens, 0),
            outputTokens: traces.reduce((sum, t) => sum + t.outputTokens, 0),
            cachedInputTokens: traces.reduce(
              (sum, t) => sum + t.cachedInputTokens,
              0,
            ),
            estimatedCostCad:
              costParts.length === 0
                ? null
                : Number(
                    costParts.reduce((sum, v) => sum + v, 0).toFixed(6),
                  ),
          },
          activePromptVersions: prompts.map((p) => ({
            agentId: p.agentId,
            version: p.version,
          })),
          activeModelConfigs: configs.map((c) => ({
            agentId: c.agentId,
            version: c.version,
            model: c.model,
            reasoningEffort: c.reasoningEffort,
          })),
          recentEvaluation: recentEval
            ? {
                id: recentEval.id,
                name: recentEval.name,
                status: recentEval.status,
                summaryMetrics: recentEval.summaryMetrics,
                createdAt: recentEval.createdAt,
              }
            : null,
          openFeedbackCount: openFeedback,
          debugCapture: debugSettings,
          pricingNote: PRICING_ASSUMPTIONS_NOTE,
          openaiConfigured: isOpenAiConfigured(options.env),
        },
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/admin/ai/debug/settings',
    { preHandler: [requireAiAdmin] },
    async (request) => ({
      settings: await getDebugCaptureSettings(options.prisma),
      requestId: request.requestId,
    }),
  )

  app.put(
    '/api/v1/admin/ai/debug/settings',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = z
        .object({
          mode: z.enum(['disabled', 'enabled']),
          retentionDays: z.number().int().min(1).max(365),
        })
        .parse(request.body)
      const settings = await setDebugCaptureSettings(options.prisma, {
        actorId: request.user!.id,
        mode: body.mode,
        retentionDays: body.retentionDays,
      })
      return { settings, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/ai/debug/traces/:traceId',
    { preHandler: [requireAiAdmin] },
    async (request, reply) => {
      const params = z
        .object({
          traceId: z.string().min(1),
        })
        .parse(request.params)
      const query = z
        .object({ spanId: z.string().optional() })
        .parse(request.query)
      const bundle = await getDebugBundle(
        options.prisma,
        params.traceId,
        query.spanId,
      )
      if (!bundle) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Trace not found',
          requestId: request.requestId,
        })
      }
      return { debugger: bundle, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/debug/clear',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = z
        .object({ traceId: z.string().optional() })
        .parse(request.body ?? {})
      const deleted = await clearDebugCaptures(options.prisma, {
        actorId: request.user!.id,
        traceId: body.traceId,
      })
      return { deleted, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/debug/replay',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = z
        .object({
          traceId: z.string().min(1),
          spanId: z.string().optional(),
          promptVersion: z.string().optional(),
          modelConfigVersion: z.string().optional(),
          confirmPaidCall: z.boolean(),
        })
        .parse(request.body)
      const result = await replayCapturedInteraction({
        prisma: options.prisma,
        env: options.env,
        actorId: request.user!.id,
        ...body,
      })
      return { replay: result, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/ai/prompts',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const query = z
        .object({ agentId: agentIdSchema.optional() })
        .parse(request.query)
      const prompts = await listPromptVersions(options.prisma, query.agentId)
      return { prompts, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/prompts/candidates',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = z
        .object({
          agentId: agentIdSchema,
          version: z.string().min(1).max(80),
          content: z.string().min(1),
          description: z.string().optional(),
          changeRationale: z.string().optional(),
          fromVersionId: z.string().optional(),
        })
        .parse(request.body)
      const prompt = await createCandidatePrompt(options.prisma, {
        actorId: request.user!.id,
        agentId: body.agentId as AgentId,
        version: body.version,
        content: body.content,
        description: body.description,
        changeRationale: body.changeRationale,
        fromVersionId: body.fromVersionId,
      })
      return { prompt, requestId: request.requestId }
    },
  )

  app.patch(
    '/api/v1/admin/ai/prompts/:id',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const params = z.object({ id: z.string() }).parse(request.params)
      const body = z
        .object({
          content: z.string().optional(),
          description: z.string().optional(),
          changeRationale: z.string().optional(),
        })
        .parse(request.body)
      const prompt = await updateDraftPrompt(options.prisma, {
        actorId: request.user!.id,
        id: params.id,
        ...body,
      })
      return { prompt, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/prompts/:id/publish',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const params = z.object({ id: z.string() }).parse(request.params)
      const body = z
        .object({ overrideReason: z.string().optional() })
        .parse(request.body ?? {})
      const prompt = await publishPromptVersion(options.prisma, {
        actorId: request.user!.id,
        id: params.id,
        overrideReason: body.overrideReason,
      })
      return { prompt, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/prompts/:id/rollback',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const params = z.object({ id: z.string() }).parse(request.params)
      const body = z
        .object({ reason: z.string().optional() })
        .parse(request.body ?? {})
      const prompt = await rollbackPromptVersion(options.prisma, {
        actorId: request.user!.id,
        id: params.id,
        reason: body.reason,
      })
      return { prompt, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/ai/configs',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const query = z
        .object({ agentId: agentIdSchema.optional() })
        .parse(request.query)
      const configs = await listConfigVersions(options.prisma, query.agentId)
      return { configs, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/configs/candidates',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = z
        .object({
          agentId: agentIdSchema,
          version: z.string().min(1).max(80),
          model: z.string().min(1),
          reasoningEffort: z.enum(['none', 'low', 'medium', 'high']),
          maxOutputTokens: z.number().int().positive(),
          description: z.string().optional(),
          changeRationale: z.string().optional(),
        })
        .parse(request.body)
      const config = await createCandidateConfig(options.prisma, {
        actorId: request.user!.id,
        agentId: body.agentId as AgentId,
        version: body.version,
        model: body.model,
        reasoningEffort: body.reasoningEffort,
        maxOutputTokens: body.maxOutputTokens,
        description: body.description,
        changeRationale: body.changeRationale,
      })
      return { config, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/configs/validate',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = z
        .object({
          model: z.string(),
          reasoningEffort: z.string(),
          maxOutputTokens: z.number(),
        })
        .parse(request.body)
      return {
        errors: validateModelConfig(body),
        requestId: request.requestId,
      }
    },
  )

  app.post(
    '/api/v1/admin/ai/configs/:id/publish',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const params = z.object({ id: z.string() }).parse(request.params)
      const body = z
        .object({ overrideReason: z.string().optional() })
        .parse(request.body ?? {})
      const config = await publishConfigVersion(options.prisma, {
        actorId: request.user!.id,
        id: params.id,
        overrideReason: body.overrideReason,
      })
      return { config, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/configs/:id/rollback',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const params = z.object({ id: z.string() }).parse(request.params)
      const body = z
        .object({ reason: z.string().optional() })
        .parse(request.body ?? {})
      const config = await rollbackConfigVersion(options.prisma, {
        actorId: request.user!.id,
        id: params.id,
        reason: body.reason,
      })
      return { config, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/ai/evaluations/scenarios',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const query = z
        .object({
          category: z.string().optional(),
          agentOrWorkflow: z.string().optional(),
          enabled: z.coerce.boolean().optional(),
        })
        .parse(request.query)
      const scenarios = await options.prisma.evaluationScenario.findMany({
        where: {
          category: query.category,
          agentOrWorkflow: query.agentOrWorkflow,
          enabled: query.enabled,
        },
        orderBy: { key: 'asc' },
      })
      return { scenarios, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/evaluations/scenarios',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = scenarioImportSchema.parse(request.body)
      const scenario = await options.prisma.evaluationScenario.create({
        data: {
          key: body.key,
          name: body.name,
          description: body.description,
          agentOrWorkflow: body.agentOrWorkflow,
          category: body.category,
          evaluationType: body.evaluationType,
          definition: body.definition as unknown as Prisma.InputJsonValue,
          tags: body.tags,
          enabled: body.enabled,
          isHeldOut: body.isHeldOut,
        },
      })
      return { scenario, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/evaluations/scenarios/import',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = z
        .object({ scenarios: z.array(scenarioImportSchema).min(1) })
        .parse(request.body)
      const imported = []
      for (const item of body.scenarios) {
        const scenario = await options.prisma.evaluationScenario.upsert({
          where: { key: item.key },
          create: {
            key: item.key,
            name: item.name,
            description: item.description,
            agentOrWorkflow: item.agentOrWorkflow,
            category: item.category,
            evaluationType: item.evaluationType,
            definition: item.definition as unknown as Prisma.InputJsonValue,
            tags: item.tags,
            enabled: item.enabled,
            isHeldOut: item.isHeldOut,
          },
          update: {
            name: item.name,
            description: item.description,
            definition: item.definition as unknown as Prisma.InputJsonValue,
            tags: item.tags,
            enabled: item.enabled,
            isHeldOut: item.isHeldOut,
            version: { increment: 1 },
          },
        })
        imported.push(scenario)
      }
      return { imported, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/ai/evaluations/scenarios/export',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const scenarios = await options.prisma.evaluationScenario.findMany({
        orderBy: { key: 'asc' },
      })
      return {
        format: 'operateflow-evaluation-scenarios-v1',
        scenarios: scenarios.map((s) => ({
          key: s.key,
          name: s.name,
          description: s.description,
          agentOrWorkflow: s.agentOrWorkflow,
          category: s.category,
          evaluationType: s.evaluationType,
          tags: s.tags,
          enabled: s.enabled,
          isHeldOut: s.isHeldOut,
          definition: s.definition,
        })),
        requestId: request.requestId,
      }
    },
  )

  app.post(
    '/api/v1/admin/ai/evaluations/runs',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = z
        .object({
          name: z.string().min(1).max(200),
          scenarioIds: z.array(z.string()).optional(),
          includeHeldOut: z.boolean().optional(),
          comparisonMode: z.boolean().optional(),
          candidatePromptVersionId: z.string().optional(),
          candidateConfigVersionId: z.string().optional(),
          costBudgetCad: z.number().positive().optional(),
          maxScenarios: z.number().int().positive().max(50).optional(),
          maxTurns: z.number().int().positive().max(12).optional(),
          maxApiCalls: z.number().int().positive().max(100).optional(),
          confirmCost: z.boolean().optional(),
        })
        .parse(request.body)

      const run = await createAndStartEvaluationRun({
        prisma: options.prisma,
        env: options.env,
        actorId: request.user!.id,
        ...body,
      })
      return { run, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/ai/evaluations/runs',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const runs = await options.prisma.evaluationRun.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          _count: { select: { results: true } },
        },
      })
      return { runs, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/ai/evaluations/runs/:id',
    { preHandler: [requireAiAdmin] },
    async (request, reply) => {
      const params = z.object({ id: z.string() }).parse(request.params)
      const run = await options.prisma.evaluationRun.findUnique({
        where: { id: params.id },
        include: {
          results: {
            include: {
              scenario: {
                select: {
                  id: true,
                  key: true,
                  name: true,
                  category: true,
                  agentOrWorkflow: true,
                  isHeldOut: true,
                },
              },
            },
            orderBy: { createdAt: 'asc' },
          },
          baselinePromptVersion: true,
          candidatePromptVersion: true,
          baselineConfigVersion: true,
          candidateConfigVersion: true,
        },
      })
      if (!run) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Evaluation run not found',
          requestId: request.requestId,
        })
      }
      return { run, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/evaluations/runs/:id/cancel',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const params = z.object({ id: z.string() }).parse(request.params)
      requestCancelEvaluationRun(params.id)
      await options.prisma.evaluationRun.update({
        where: { id: params.id },
        data: { cancelRequested: true },
      })
      return { cancelled: true, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/ai/feedback',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const query = z
        .object({
          status: z.string().optional(),
          category: z.string().optional(),
        })
        .parse(request.query)
      const items = await options.prisma.aiFeedbackItem.findMany({
        where: {
          status: query.status as never,
          category: query.category,
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      })
      return {
        items,
        categories: FEEDBACK_CATEGORIES,
        rootCauseClasses: ROOT_CAUSE_CLASSES,
        requestId: request.requestId,
      }
    },
  )

  app.post(
    '/api/v1/admin/ai/feedback',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const body = z
        .object({
          title: z.string().min(1).max(200),
          description: z.string().optional(),
          category: z.string().min(1),
          severity: z.string().optional(),
          agentOrWorkflow: z.string().optional(),
          source: z
            .enum([
              'TRACE',
              'DEBUGGER',
              'EVALUATION',
              'CONVERSATION_TURN',
              'BUSINESS_USER',
              'MANUAL',
            ])
            .optional(),
          observedBehavior: z.string().optional(),
          expectedBehavior: z.string().optional(),
          proposedImprovement: z.string().optional(),
          rootCauseClass: z.string().optional(),
          traceId: z.string().optional(),
          conversationId: z.string().optional(),
          messageId: z.string().optional(),
          evaluationScenarioResultId: z.string().optional(),
          evaluationRunId: z.string().optional(),
        })
        .parse(request.body)
      const item = await createFeedbackItem(options.prisma, {
        ...body,
        createdById: request.user!.id,
      })
      return { item, requestId: request.requestId }
    },
  )

  app.patch(
    '/api/v1/admin/ai/feedback/:id',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const params = z.object({ id: z.string() }).parse(request.params)
      const body = z
        .object({
          status: z
            .enum([
              'OPEN',
              'INVESTIGATING',
              'IMPROVEMENT_PROPOSED',
              'EVALUATING',
              'RESOLVED',
              'DEFERRED',
            ])
            .optional(),
          rootCauseClass: z.string().optional(),
          proposedImprovement: z.string().optional(),
          resolutionNotes: z.string().optional(),
          promptVersionId: z.string().optional(),
          modelConfigVersionId: z.string().optional(),
        })
        .parse(request.body)
      const item = await updateFeedbackItem(options.prisma, {
        id: params.id,
        actorId: request.user!.id,
        ...body,
      })
      return { item, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/feedback/:id/convert-scenario',
    { preHandler: [requireAiAdmin] },
    async (request) => {
      const params = z.object({ id: z.string() }).parse(request.params)
      const body = z
        .object({
          key: z.string().min(1),
          name: z.string().min(1),
          expectedReview: z.object({
            intent: z.string().optional(),
            projectFields: z.record(z.string(), z.unknown()).optional(),
            flows: z.array(z.record(z.string(), z.unknown())).optional(),
            notes: z.string().optional(),
          }),
        })
        .parse(request.body)
      const scenario = await convertFeedbackToScenario(options.prisma, {
        actorId: request.user!.id,
        feedbackId: params.id,
        ...body,
      })
      return { scenario, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/ai/improvement/suggest-prompt',
    { preHandler: [requireAiAdmin] },
    async (request, reply) => {
      const body = z
        .object({
          promptVersionId: z.string(),
          feedbackId: z.string().optional(),
          evaluationScenarioResultId: z.string().optional(),
          administratorNotes: z.string().optional(),
          confirmPaidCall: z.boolean(),
        })
        .parse(request.body)

      if (!body.confirmPaidCall) {
        return reply.status(400).send({
          error: 'confirmation_required',
          message: 'confirmPaidCall=true is required',
          requestId: request.requestId,
        })
      }
      if (!isOpenAiConfigured(options.env)) {
        return reply.status(503).send({
          error: 'openai_not_configured',
          message: 'OpenAI is not configured',
          requestId: request.requestId,
        })
      }

      const prompt = await options.prisma.aiPromptVersion.findUniqueOrThrow({
        where: { id: body.promptVersionId },
      })
      const feedback = body.feedbackId
        ? await options.prisma.aiFeedbackItem.findUnique({
            where: { id: body.feedbackId },
          })
        : null
      const result = body.evaluationScenarioResultId
        ? await options.prisma.evaluationScenarioResult.findUnique({
            where: { id: body.evaluationScenarioResultId },
          })
        : null

      const client = createOpenAiClient(options.env)
      const response = await client.responses.create({
        model: options.env.OPENAI_PRIMARY_MODEL,
        instructions: `You assist OperateFlow administrators with prompt improvement suggestions.
Distinguish prompt problems from application/persistence/schema problems.
Propose minimal prompt changes only when appropriate.
Never claim a change should be auto-published.
Return concise Markdown.`,
        input: [
          {
            role: 'user',
            content: [
              {
                type: 'input_text',
                text: JSON.stringify({
                  currentPrompt: prompt.content,
                  feedback,
                  evaluationResult: result
                    ? {
                        failedAssertions: result.failedAssertions,
                        expected: result.expected,
                        actual: result.actual,
                        metrics: result.metrics,
                      }
                    : null,
                  administratorNotes: body.administratorNotes ?? null,
                }),
              },
            ],
          },
        ],
        max_output_tokens: 1200,
      })

      await recordAdminAudit(options.prisma, {
        actorId: request.user!.id,
        action: 'improvement.prompt_suggestion',
        targetType: 'AiPromptVersion',
        targetId: prompt.id,
      })

      return {
        suggestion: {
          text: response.output_text,
          model: options.env.OPENAI_PRIMARY_MODEL,
          usage: response.usage ?? null,
        },
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/admin/ai/health',
    { preHandler: [requireAdminWorkspace] },
    async (request) => {
      let databaseOk = false
      try {
        await options.prisma.$queryRaw`SELECT 1`
        databaseOk = true
      } catch {
        databaseOk = false
      }
      return {
        health: {
          backend: true,
          database: databaseOk,
          openaiConfigured: isOpenAiConfigured(options.env),
          openaiConnectivityVerified: false,
          note: 'Use the connectivity test endpoint to verify provider access. Continuous paid health checks are disabled.',
        },
        requestId: request.requestId,
      }
    },
  )

  app.post(
    '/api/v1/admin/ai/health/openai-test',
    { preHandler: [requireAiAdmin] },
    async (request, reply) => {
      const body = z
        .object({ confirmPaidCall: z.boolean() })
        .parse(request.body ?? { confirmPaidCall: false })
      if (!body.confirmPaidCall) {
        return reply.status(400).send({
          error: 'confirmation_required',
          message: 'confirmPaidCall=true is required for connectivity test',
          requestId: request.requestId,
        })
      }
      if (!isOpenAiConfigured(options.env)) {
        return {
          ok: false,
          configured: false,
          message: 'OPENAI_API_KEY is not configured',
          requestId: request.requestId,
        }
      }
      try {
        const client = createOpenAiClient(options.env)
        const response = await client.responses.create({
          model: options.env.OPENAI_CLASSIFIER_MODEL,
          input: 'ping',
          max_output_tokens: 16,
        })
        await recordAdminAudit(options.prisma, {
          actorId: request.user!.id,
          action: 'health.openai_connectivity_test',
          targetType: 'OpenAI',
          details: { ok: true, responseId: response.id },
        })
        return {
          ok: true,
          configured: true,
          model: options.env.OPENAI_CLASSIFIER_MODEL,
          responseId: response.id,
          requestId: request.requestId,
        }
      } catch (error) {
        return {
          ok: false,
          configured: true,
          message: error instanceof Error ? error.message.slice(0, 200) : 'failed',
          requestId: request.requestId,
        }
      }
    },
  )
}
