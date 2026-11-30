import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { PrismaClient } from '../../db/prisma.js'
import { canReadRequest } from '../auth/permissions.js'

interface IntegrationRoutesOptions {
  prisma: PrismaClient
}

export const integrationRoutes: FastifyPluginAsync<
  IntegrationRoutesOptions
> = async (app, options) => {
  app.get(
    '/api/v1/integrations/servicenow/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const record = await options.prisma.serviceNowStg.findFirst({
        where: {
          OR: [{ id: params.id }, { snowNumber: params.id }],
        },
        include: {
          request: {
            select: {
              id: true,
              publicId: true,
              status: true,
              requesterId: true,
              projectValues: true,
            },
          },
          jiraIssues: {
            select: {
              id: true,
              issueKey: true,
              summary: true,
              status: true,
              platform: true,
              requestType: true,
            },
            orderBy: { createdAt: 'asc' },
          },
          comments: {
            orderBy: { createdAt: 'asc' },
            include: {
              author: { select: { id: true, name: true, email: true } },
            },
          },
        },
      })

      if (
        !record ||
        !canReadRequest(request.user!, {
          requesterId: record.request.requesterId,
          status: record.request.status,
        })
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'ServiceNow record not found',
          requestId: request.requestId,
        })
      }

      return {
        simulated: true,
        label: 'Simulated ServiceNow record for demo coordination',
        record,
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/integrations/jira/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const record = await options.prisma.jiraStg.findFirst({
        where: {
          OR: [{ id: params.id }, { issueKey: params.id }],
        },
        include: {
          request: {
            select: {
              id: true,
              publicId: true,
              status: true,
              requesterId: true,
              projectValues: true,
            },
          },
          serviceNow: {
            select: {
              id: true,
              snowNumber: true,
              shortDescription: true,
              status: true,
            },
          },
          flow: {
            select: {
              id: true,
              flowKey: true,
              name: true,
              assessmentStatus: true,
            },
          },
          assessment: true,
          comments: {
            orderBy: { createdAt: 'asc' },
            include: {
              author: { select: { id: true, name: true, email: true } },
            },
          },
        },
      })

      if (
        !record ||
        !canReadRequest(request.user!, {
          requesterId: record.request.requesterId,
          status: record.request.status,
        })
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Jira record not found',
          requestId: request.requestId,
        })
      }

      return {
        simulated: true,
        label: 'Simulated Jira record for demo coordination',
        record,
        requestId: request.requestId,
      }
    },
  )
}
