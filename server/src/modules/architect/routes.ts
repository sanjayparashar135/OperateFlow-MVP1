import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  applyAiSuggestionToDraft,
  confirmFlowClassification,
  finalizeAssessment,
  getOrCreateAssessmentDraft,
  listAssessmentQueue,
  saveAssessmentDraft,
} from '../estimation/assessment-service.js'
import {
  applyAiAssessmentSuggestion,
  ensureRequestAssessmentGeneration,
  previewHistoricalEligibility,
} from '../estimation/estimation-service.js'
import {
  ensureAssessmentBaseline,
  resolveReferenceTitles,
  snapshotReferenceIssueKeys,
} from '../estimation/baseline-service.js'
import { ESTIMATION_CATEGORIES } from '../estimation/categories.js'
import { OpenAiNotConfiguredError } from '../ai/openai-client.js'

interface ArchitectRoutesOptions {
  prisma: PrismaClient
  env: Env
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

export const architectRoutes: FastifyPluginAsync<
  ArchitectRoutesOptions
> = async (app, options) => {
  const requireAssess = app.requirePermission(
    (permissions) => permissions.canAssessRequests,
  )

  app.get(
    '/api/v1/architect/queue',
    { preHandler: [requireAssess] },
    async (request) => {
      const query = z
        .object({
          q: z.string().optional(),
          platform: z.enum(['OIC', 'OMFT', 'UNKNOWN']).optional(),
          requestType: z.enum(['NEW', 'ENHANCEMENT', 'UNKNOWN']).optional(),
          status: z.string().optional(),
        })
        .parse(request.query)

      const queue = await listAssessmentQueue(options.prisma, query)
      return {
        queue: queue.map((item) => {
          const projectValues = asRecord(item.projectValues)
          const suggestedEffortHours = item.flows.reduce((sum, flow) => {
            const fromAssessment = flow.assessment?.aiSuggestedTotal
            const snapshot = flow.indicativeEstimationSnapshot
            const indicativeTotal =
              snapshot &&
              typeof snapshot === 'object' &&
              !Array.isArray(snapshot) &&
              typeof (snapshot as { averageTotal?: unknown }).averageTotal ===
                'number'
                ? ((snapshot as { averageTotal: number }).averageTotal)
                : null
            const value = fromAssessment ?? indicativeTotal
            return sum + (value ?? 0)
          }, 0)
          const hasSuggested = item.flows.some((flow) => {
            const snapshot = flow.indicativeEstimationSnapshot
            const indicativeTotal =
              snapshot &&
              typeof snapshot === 'object' &&
              !Array.isArray(snapshot) &&
              typeof (snapshot as { averageTotal?: unknown }).averageTotal ===
                'number'
            return flow.assessment?.aiSuggestedTotal != null || indicativeTotal
          })

          return {
            id: item.id,
            publicId: item.publicId,
            status: item.status,
            submittedAt: item.submittedAt,
            projectName: projectValues.projectName ?? null,
            expectedGoLiveDate: projectValues.expectedGoLiveDate ?? null,
            requester: item.requester,
            serviceNowNumber: item.serviceNowRecord?.snowNumber ?? null,
            jiraIssueKeys: item.jiraRecords.map((j) => j.issueKey),
            platforms: [...new Set(item.flows.map((f) => f.platform))],
            requestTypes: [...new Set(item.flows.map((f) => f.requestType))],
            latestRevisionReason: item.latestRevisionReason ?? null,
            latestRevisionAt: item.latestRevisionAt ?? null,
            currentEstimationVersion: item.currentEstimationVersion ?? null,
            flowCount: item.flows.length,
            estimatedFlowCount: item.flows.filter(
              (f) => f.assessmentStatus === 'ESTIMATED',
            ).length,
            suggestedEffortHours: hasSuggested ? suggestedEffortHours : null,
            totalEstimatedHours: item.totalEstimatedHours,
          }
        }),
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/architect/requests/:id',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const item = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
        include: {
          flows: {
            orderBy: { sortOrder: 'asc' },
            include: {
              jiraRecord: true,
              assessment: true,
            },
          },
          template: {
            include: { fields: { orderBy: { displayOrder: 'asc' } } },
          },
          requester: { select: { id: true, name: true, email: true } },
          serviceNowRecord: true,
          jiraRecords: { orderBy: { createdAt: 'asc' } },
        },
      })

      if (!item || item.status === 'DRAFT') {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Submitted request not found',
          requestId: request.requestId,
        })
      }

      return {
        request: item,
        estimationCategories: ESTIMATION_CATEGORIES,
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/architect/flows/:flowId/assessment',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)

      const flow = await options.prisma.intakeFlow.findUnique({
        where: { id: params.flowId },
        include: {
          request: {
            include: {
              serviceNowRecord: true,
              requester: { select: { id: true, name: true, email: true } },
            },
          },
          jiraRecord: { include: { serviceNow: true } },
          assessment: true,
        },
      })

      if (!flow || flow.request.status === 'DRAFT') {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Flow not found',
          requestId: request.requestId,
        })
      }

      try {
        const assessment = await getOrCreateAssessmentDraft(options.prisma, {
          flowId: flow.id,
          architectId: request.user!.id,
        })

        await ensureAssessmentBaseline(options.prisma, { flowId: flow.id })

        const refreshed = await options.prisma.flowAssessment.findUniqueOrThrow({
          where: { id: assessment.id },
        })

        const historical = await previewHistoricalEligibility(
          options.prisma,
          flow.id,
        )

        const titles = await resolveReferenceTitles(options.prisma, [
          ...snapshotReferenceIssueKeys(refreshed.historicalBaselineSnapshot),
          ...historical.historical.map((item) => item.issueKey),
        ])

        const requestDetail = await options.prisma.intakeRequest.findUniqueOrThrow(
          {
            where: { id: flow.requestId },
            select: {
              id: true,
              publicId: true,
              status: true,
              latestRevisionReason: true,
              latestRevisionAt: true,
              currentEstimationVersion: true,
              totalEstimatedHours: true,
            },
          },
        )

        return {
          flow: {
            ...flow,
            assessment: refreshed,
            request: {
              ...flow.request,
              ...requestDetail,
            },
          },
          assessment: refreshed,
          historical,
          referenceTitles: Object.fromEntries(titles),
          estimationCategories: ESTIMATION_CATEGORIES,
          revisionContext: {
            latestRevisionReason: requestDetail.latestRevisionReason,
            latestRevisionAt: requestDetail.latestRevisionAt,
            previousEstimationVersion:
              refreshed.estimationVersion > 0
                ? refreshed.estimationVersion
                : null,
            previousTotalHours: refreshed.totalHours,
          },
          requestId: request.requestId,
        }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'assessment_error',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.put(
    '/api/v1/architect/flows/:flowId/assessment',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({
          solutionApproach: z.string().optional(),
          assessmentNotes: z.string().optional(),
          assumptions: z.string().optional(),
          dependencies: z.string().optional(),
          risksConstraints: z.string().optional(),
          discoveryHours: z.number().nonnegative().nullable().optional(),
          developmentHours: z.number().nonnegative().nullable().optional(),
          sitHours: z.number().nonnegative().nullable().optional(),
          uatHours: z.number().nonnegative().nullable().optional(),
          productionHours: z.number().nonnegative().nullable().optional(),
          estimationAdjustmentReason: z.string().nullable().optional(),
          architectRevisionResponse: z.string().nullable().optional(),
        })
        .parse(request.body)

      try {
        const assessment = await saveAssessmentDraft(options.prisma, {
          flowId: params.flowId,
          architectId: request.user!.id,
          ...body,
        })
        return { assessment, requestId: request.requestId }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'assessment_error',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.post(
    '/api/v1/architect/flows/:flowId/assessment/finalize',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({
          confirm: z.literal(true),
          solutionApproach: z.string().optional(),
          assessmentNotes: z.string().optional(),
          assumptions: z.string().optional(),
          dependencies: z.string().optional(),
          risksConstraints: z.string().optional(),
          discoveryHours: z.number().nonnegative().optional(),
          developmentHours: z.number().nonnegative().optional(),
          sitHours: z.number().nonnegative().optional(),
          uatHours: z.number().nonnegative().optional(),
          productionHours: z.number().nonnegative().optional(),
          estimationAdjustmentReason: z.string().nullable().optional(),
          architectRevisionResponse: z.string().nullable().optional(),
        })
        .parse(request.body)

      try {
        const assessment = await finalizeAssessment(options.prisma, {
          flowId: params.flowId,
          architectId: request.user!.id,
          ...body,
        })
        return { assessment, requestId: request.requestId }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'finalize_error',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.get(
    '/api/v1/architect/flows/:flowId/historical',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)
      try {
        const historical = await previewHistoricalEligibility(
          options.prisma,
          params.flowId,
        )
        return { ...historical, requestId: request.requestId }
      } catch (error) {
        const err = error as { statusCode?: number; message?: string }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: 'not_found',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.post(
    '/api/v1/architect/flows/:flowId/historical/refresh',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)
      try {
        await getOrCreateAssessmentDraft(options.prisma, {
          flowId: params.flowId,
          architectId: request.user!.id,
        })
        const baseline = await ensureAssessmentBaseline(options.prisma, {
          flowId: params.flowId,
          forceRefresh: true,
          sourceOverride: 'refreshed',
        })
        const historical = await previewHistoricalEligibility(
          options.prisma,
          params.flowId,
        )
        return { baseline, historical, requestId: request.requestId }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'refresh_failed',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.post(
    '/api/v1/architect/flows/:flowId/classification',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({
          platform: z.enum(['OIC', 'OMFT']),
          requestType: z.enum(['NEW', 'ENHANCEMENT']),
        })
        .parse(request.body)
      try {
        const flow = await confirmFlowClassification(options.prisma, {
          flowId: params.flowId,
          architectId: request.user!.id,
          ...body,
        })
        const historical = await previewHistoricalEligibility(
          options.prisma,
          params.flowId,
        )
        return { flow, historical, requestId: request.requestId }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'classification_failed',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.post(
    '/api/v1/architect/flows/:flowId/ai-assessment',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({
          forceRegenerate: z.boolean().optional(),
        })
        .parse(request.body ?? {})

      try {
        const result = await ensureRequestAssessmentGeneration(
          options.prisma,
          options.env,
          {
            flowId: params.flowId,
            architectId: request.user!.id,
            correlationId: request.requestId,
            forceRegenerate: body.forceRegenerate,
          },
        )
        return { ...result, requestId: request.requestId }
      } catch (error) {
        if (error instanceof OpenAiNotConfiguredError) {
          return reply.status(503).send({
            error: error.code,
            message: error.message,
            requestId: request.requestId,
          })
        }
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'ai_assessment_failed',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  /** @deprecated Prefer /ai-assessment — kept for transitional clients. */
  app.post(
    '/api/v1/architect/flows/:flowId/ai-estimate',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)

      try {
        const result = await ensureRequestAssessmentGeneration(
          options.prisma,
          options.env,
          {
            flowId: params.flowId,
            architectId: request.user!.id,
            correlationId: request.requestId,
          },
        )
        return { ...result, requestId: request.requestId }
      } catch (error) {
        if (error instanceof OpenAiNotConfiguredError) {
          return reply.status(503).send({
            error: error.code,
            message: error.message,
            requestId: request.requestId,
          })
        }
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'ai_estimate_failed',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.post(
    '/api/v1/architect/flows/:flowId/use-ai-suggestion',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({
          confirmOverwrite: z.boolean().optional(),
          fields: z
            .array(
              z.enum([
                'solutionApproach',
                'assumptions',
                'dependencies',
                'risksConstraints',
              ]),
            )
            .optional(),
          /** When true, apply historical averages to hours instead of AI text. */
          applyHistoricalHours: z.boolean().optional(),
        })
        .parse(request.body ?? {})

      try {
        if (body.applyHistoricalHours) {
          const assessment = await applyAiSuggestionToDraft(options.prisma, {
            flowId: params.flowId,
            architectId: request.user!.id,
            confirmOverwrite: body.confirmOverwrite,
          })
          return { assessment, requestId: request.requestId }
        }
        const assessment = await applyAiAssessmentSuggestion(options.prisma, {
          flowId: params.flowId,
          architectId: request.user!.id,
          fields: body.fields,
          confirmOverwrite: body.confirmOverwrite,
        })
        return { assessment, requestId: request.requestId }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'apply_suggestion_failed',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.post(
    '/api/v1/architect/flows/:flowId/use-historical-averages',
    { preHandler: [requireAssess] },
    async (request, reply) => {
      const params = z
        .object({ flowId: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({
          confirmOverwrite: z.boolean().optional(),
        })
        .parse(request.body ?? {})
      try {
        const assessment = await applyAiSuggestionToDraft(options.prisma, {
          flowId: params.flowId,
          architectId: request.user!.id,
          confirmOverwrite: body.confirmOverwrite,
        })
        return { assessment, requestId: request.requestId }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'apply_historical_failed',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )
}
