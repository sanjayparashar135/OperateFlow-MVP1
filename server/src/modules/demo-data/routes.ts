import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { assertDemoDataManagementAllowed } from './safety.js'
import {
  executeDemoDeliveryReset,
  executeDemoResourceAllocationReset,
  previewDemoDeliveryReset,
  previewDemoResourceAllocationReset,
} from '../delivery/demo-resource-reset.js'
import {
  deleteBusinessRequestAction,
  deleteDemoTableRows,
  executeDemoReset,
  getDemoTableRow,
  listDemoTables,
  migrateJiraIssueKeyPrefix,
  previewDemoReset,
  queryDemoTableRows,
  updateDemoTableRow,
} from './service.js'

interface DemoDataRoutesOptions {
  prisma: PrismaClient
  env: Env
}

export const demoDataRoutes: FastifyPluginAsync<DemoDataRoutesOptions> = async (
  app,
  options,
) => {
  const requireAdmin = app.requirePermission(
    (permissions) => permissions.canAccessAdminWorkspace,
  )

  app.get(
    '/api/v1/admin/demo-data/tables',
    { preHandler: [requireAdmin] },
    async (request) => {
      const payload = await listDemoTables(options.prisma, options.env)
      return { ...payload, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/demo-data/tables/:tableKey/rows',
    { preHandler: [requireAdmin] },
    async (request) => {
      const params = z.object({ tableKey: z.string().min(1) }).parse(request.params)
      const query = z
        .object({
          q: z.string().optional(),
          page: z.coerce.number().int().positive().optional(),
          pageSize: z.coerce.number().int().positive().max(100).optional(),
          sortBy: z.string().optional(),
          sortDir: z.enum(['asc', 'desc']).optional(),
        })
        .parse(request.query)
      const payload = await queryDemoTableRows(options.prisma, options.env, {
        tableKey: params.tableKey,
        ...query,
      })
      return { ...payload, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/demo-data/tables/:tableKey/rows/:id',
    { preHandler: [requireAdmin] },
    async (request) => {
      const params = z
        .object({ tableKey: z.string().min(1), id: z.string().min(1) })
        .parse(request.params)
      const payload = await getDemoTableRow(
        options.prisma,
        options.env,
        params.tableKey,
        params.id,
      )
      return { ...payload, requestId: request.requestId }
    },
  )

  app.patch(
    '/api/v1/admin/demo-data/tables/:tableKey/rows/:id',
    { preHandler: [requireAdmin] },
    async (request) => {
      const params = z
        .object({ tableKey: z.string().min(1), id: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({ values: z.record(z.string(), z.unknown()) })
        .parse(request.body)
      const payload = await updateDemoTableRow(
        options.prisma,
        options.env,
        request.user!.id,
        {
          tableKey: params.tableKey,
          id: params.id,
          values: body.values,
        },
      )
      return { ...payload, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/demo-data/tables/:tableKey/delete',
    { preHandler: [requireAdmin] },
    async (request) => {
      const params = z.object({ tableKey: z.string().min(1) }).parse(request.params)
      const body = z
        .object({ ids: z.array(z.string().min(1)).min(1).max(50) })
        .parse(request.body)
      const payload = await deleteDemoTableRows(
        options.prisma,
        options.env,
        request.user!.id,
        { tableKey: params.tableKey, ids: body.ids },
      )
      return { ...payload, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/demo-data/business-requests/:requestId/delete',
    { preHandler: [requireAdmin] },
    async (request) => {
      const params = z
        .object({ requestId: z.string().min(1) })
        .parse(request.params)
      const payload = await deleteBusinessRequestAction(
        options.prisma,
        options.env,
        request.user!.id,
        params.requestId,
      )
      return { ...payload, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/demo-data/reset/preview',
    { preHandler: [requireAdmin] },
    async (request) => {
      const payload = await previewDemoReset(options.prisma, options.env)
      return { ...payload, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/demo-data/reset',
    { preHandler: [requireAdmin] },
    async (request) => {
      const body = z
        .object({
          confirmation: z.string().min(1),
          includeAiOperations: z.boolean().default(false),
        })
        .parse(request.body)
      const payload = await executeDemoReset(
        options.prisma,
        options.env,
        request.user!.id,
        body,
      )
      return { ...payload, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/demo-data/migrate-jira-prefix',
    { preHandler: [requireAdmin] },
    async (request) => {
      assertDemoDataManagementAllowed(options.env)
      const payload = await migrateJiraIssueKeyPrefix(options.prisma)
      return { ...payload, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/demo-data/resource-allocations/reset/preview',
    { preHandler: [requireAdmin] },
    async (request) => {
      const payload = await previewDemoResourceAllocationReset(
        options.prisma,
        options.env,
      )
      return { ...payload, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/demo-data/resource-allocations/reset',
    { preHandler: [requireAdmin] },
    async (request) => {
      const body = z
        .object({
          confirmation: z.string().min(1),
        })
        .parse(request.body)
      const payload = await executeDemoResourceAllocationReset(
        options.prisma,
        options.env,
        request.user!.id,
        body,
      )
      return { ...payload, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/demo-data/delivery/reset/preview',
    { preHandler: [requireAdmin] },
    async (request) => {
      const payload = await previewDemoDeliveryReset(
        options.prisma,
        options.env,
      )
      return { ...payload, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/demo-data/delivery/reset',
    { preHandler: [requireAdmin] },
    async (request) => {
      const body = z
        .object({
          confirmation: z.string().min(1),
        })
        .parse(request.body)
      const payload = await executeDemoDeliveryReset(
        options.prisma,
        options.env,
        request.user!.id,
        body,
      )
      return { ...payload, requestId: request.requestId }
    },
  )
}
