import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { PrismaClient } from '../../db/prisma.js'
import { canReadDraft, canWriteDraft } from '../auth/permissions.js'
import { calculateCompleteness } from './completeness.js'
import {
  addFlow,
  createDraftRequest,
  deleteFlow,
  recomputeCompleteness,
  updateFlow,
  updateProjectValues,
} from './request-service.js'
import {
  getLatestPublishedTemplate,
  getTemplateByVersion,
} from './template-service.js'

interface IntakeRoutesOptions {
  prisma: PrismaClient
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

export const intakeRoutes: FastifyPluginAsync<IntakeRoutesOptions> = async (
  app,
  options,
) => {
  app.get(
    '/api/v1/templates/current',
    { preHandler: [app.authenticate] },
    async (request) => {
      const template = await getLatestPublishedTemplate(options.prisma)
      return { template, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/templates/:version',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z
        .object({ version: z.coerce.number().int().positive() })
        .parse(request.params)
      const template = await getTemplateByVersion(
        options.prisma,
        params.version,
      )
      if (!template) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Template version not found',
          requestId: request.requestId,
        })
      }
      return { template, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/requests',
    { preHandler: [app.authenticate] },
    async (request) => {
      const query = z
        .object({
          q: z.string().optional(),
          platform: z.enum(['OIC', 'OMFT']).optional(),
        })
        .parse(request.query)

      const user = request.user!
      const where = canReadDraft(user, user.id)
        ? { requesterId: user.id, status: 'DRAFT' as const }
        : { id: '__none__' }

      const requests = await options.prisma.intakeRequest.findMany({
        where,
        include: {
          flows: { orderBy: { sortOrder: 'asc' } },
          requester: { select: { id: true, name: true, email: true } },
        },
        orderBy: { updatedAt: 'desc' },
      })

      const filtered = requests.filter((item) => {
        if (query.platform) {
          if (!item.flows.some((flow) => flow.platform === query.platform)) {
            return false
          }
        }
        if (query.q) {
          const needle = query.q.toLowerCase()
          const projectName = String(
            asRecord(item.projectValues).projectName ?? '',
          ).toLowerCase()
          return (
            item.publicId.toLowerCase().includes(needle) ||
            projectName.includes(needle) ||
            item.flows.some((flow) => flow.name.toLowerCase().includes(needle))
          )
        }
        return true
      })

      return { requests: filtered, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/requests',
    {
      preHandler: [
        app.requirePermission((permissions) => permissions.canCreateDraft),
      ],
    },
    async (request) => {
      const created = await createDraftRequest(options.prisma, request.user!)
      return { request: created, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/requests/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const item = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
        include: {
          flows: { orderBy: { sortOrder: 'asc' } },
          template: { include: { fields: { orderBy: { displayOrder: 'asc' } } } },
          requester: { select: { id: true, name: true, email: true } },
        },
      })
      if (!item || !canReadDraft(request.user!, item.requesterId)) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const completeness = calculateCompleteness({
        fields: item.template.fields.map((field) => ({
          fieldKey: field.fieldKey,
          scope: field.scope,
          platform: field.platform,
          requestType: field.requestType,
          requiredMode: field.requiredMode,
          condition: field.condition,
          systemManaged: field.systemManaged,
          dataType: field.dataType,
        })),
        projectValues: asRecord(item.projectValues),
        flows: item.flows.map((flow) => ({
          platform: flow.platform,
          requestType: flow.requestType,
          values: {
            flowKey: flow.flowKey,
            flowName: flow.name,
            platform: flow.platform,
            flowRequestType: flow.requestType,
            ...asRecord(flow.values),
          },
        })),
      })

      return {
        request: item,
        completeness,
        requestId: request.requestId,
      }
    },
  )

  app.patch(
    '/api/v1/requests/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          projectValues: z.record(z.string(), z.unknown()).optional(),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (!existing || !canWriteDraft(request.user!, existing.requesterId)) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      if (body.projectValues) {
        const updated = await updateProjectValues(
          options.prisma,
          params.id,
          body.projectValues,
        )
        return { request: updated, requestId: request.requestId }
      }

      const refreshed = await recomputeCompleteness(options.prisma, params.id)
      return { request: refreshed, requestId: request.requestId }
    },
  )

  app.put(
    '/api/v1/requests/:id/values',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          projectValues: z.record(z.string(), z.unknown()).optional(),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (!existing || !canWriteDraft(request.user!, existing.requesterId)) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const updated = await updateProjectValues(
        options.prisma,
        params.id,
        body.projectValues ?? {},
      )
      return { request: updated, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/requests/:id/flows',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          name: z.string().min(1).max(200),
          platform: z.enum(['OIC', 'OMFT']),
          requestType: z.enum(['NEW', 'ENHANCEMENT']),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (!existing || !canWriteDraft(request.user!, existing.requesterId)) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const updated = await addFlow(options.prisma, params.id, body)
      return { request: updated, requestId: request.requestId }
    },
  )

  app.patch(
    '/api/v1/requests/:id/flows/:flowId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z
        .object({ id: z.string().min(1), flowId: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({
          name: z.string().min(1).max(200).optional(),
          platform: z.enum(['OIC', 'OMFT']).optional(),
          requestType: z.enum(['NEW', 'ENHANCEMENT']).optional(),
          values: z.record(z.string(), z.unknown()).optional(),
          confirmDiscardIncompatible: z.boolean().optional(),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (!existing || !canWriteDraft(request.user!, existing.requesterId)) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      try {
        const updated = await updateFlow(
          options.prisma,
          params.id,
          params.flowId,
          body,
        )
        return { request: updated, requestId: request.requestId }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
          discardedKeys?: string[]
        }
        if (err.statusCode === 409) {
          return reply.status(409).send({
            error: err.code ?? 'conflict',
            message: err.message,
            discardedKeys: err.discardedKeys,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.delete(
    '/api/v1/requests/:id/flows/:flowId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z
        .object({ id: z.string().min(1), flowId: z.string().min(1) })
        .parse(request.params)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (!existing || !canWriteDraft(request.user!, existing.requesterId)) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const updated = await deleteFlow(
        options.prisma,
        params.id,
        params.flowId,
      )
      return { request: updated, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/dashboard/summary',
    { preHandler: [app.authenticate] },
    async (request) => {
      const user = request.user!
      const where = canReadDraft(user, user.id)
        ? { requesterId: user.id, status: 'DRAFT' as const }
        : { id: '__none__' }

      const drafts = await options.prisma.intakeRequest.findMany({
        where,
        select: {
          id: true,
          completenessPercent: true,
          updatedAt: true,
          publicId: true,
          projectValues: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: 10,
      })

      return {
        summary: {
          draftCount: drafts.length,
          averageCompleteness:
            drafts.length === 0
              ? 0
              : Math.round(
                  drafts.reduce(
                    (sum, item) => sum + item.completenessPercent,
                    0,
                  ) / drafts.length,
                ),
          recentDrafts: drafts,
        },
        requestId: request.requestId,
      }
    },
  )
}
