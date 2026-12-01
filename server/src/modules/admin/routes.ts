import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { PrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import { revokeAllUserSessions } from '../auth/session.js'
import {
  getOrCreateDraftTemplate,
  publishDraftTemplate,
} from '../intake/template-service.js'

interface AdminRoutesOptions {
  prisma: PrismaClient
}

const roleSchema = z.enum([
  'REQUESTER',
  'SOLUTION_ARCHITECT',
  'PROJECT_MANAGER',
  'ADMINISTRATOR',
  'DEVELOPMENT_LEAD',
  'DEVELOPER',
  'OPERATIONS_LEAD',
])

async function ensureNotLastAdmin(
  prisma: PrismaClient,
  userId: string,
  next: { role?: string; isActive?: boolean },
) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } })
  const wouldLoseAdmin =
    user.role === 'ADMINISTRATOR' &&
    user.isActive &&
    ((next.role !== undefined && next.role !== 'ADMINISTRATOR') ||
      next.isActive === false)

  if (!wouldLoseAdmin) return

  const activeAdmins = await prisma.user.count({
    where: { role: 'ADMINISTRATOR', isActive: true },
  })
  if (activeAdmins <= 1) {
    throw Object.assign(
      new Error('Cannot remove or deactivate the last active administrator'),
      { statusCode: 400 },
    )
  }
}

export const adminRoutes: FastifyPluginAsync<AdminRoutesOptions> = async (
  app,
  options,
) => {
  const requireAdmin = app.requirePermission(
    (permissions) => permissions.canManageUsers,
  )
  const requireTemplateAdmin = app.requirePermission(
    (permissions) => permissions.canConfigureTemplates,
  )

  app.get(
    '/api/v1/admin/users',
    { preHandler: [requireAdmin] },
    async (request) => {
      const users = await options.prisma.user.findMany({
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          canAccessObservability: true,
          createdAt: true,
          updatedAt: true,
        },
      })
      return { users, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/users',
    { preHandler: [requireAdmin] },
    async (request, reply) => {
      const body = z
        .object({
          email: z.string().email().max(320),
          name: z.string().min(1).max(200),
          role: roleSchema,
          password: z.string().min(10).max(200),
          canAccessObservability: z.boolean().optional(),
        })
        .parse(request.body)

      const email = body.email.trim().toLowerCase()
      const existing = await options.prisma.user.findUnique({
        where: { email },
      })
      if (existing) {
        return reply.status(409).send({
          error: 'conflict',
          message: 'A user with that email already exists',
          requestId: request.requestId,
        })
      }

      const user = await options.prisma.user.create({
        data: {
          email,
          name: body.name.trim(),
          role: body.role,
          passwordHash: await hashPassword(body.password),
          canAccessObservability: body.canAccessObservability ?? false,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          canAccessObservability: true,
          createdAt: true,
          updatedAt: true,
        },
      })

      return { user, requestId: request.requestId }
    },
  )

  app.patch(
    '/api/v1/admin/users/:id',
    { preHandler: [requireAdmin] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          name: z.string().min(1).max(200).optional(),
          role: roleSchema.optional(),
          isActive: z.boolean().optional(),
          canAccessObservability: z.boolean().optional(),
          password: z.string().min(10).max(200).optional(),
        })
        .parse(request.body)

      const existing = await options.prisma.user.findUnique({
        where: { id: params.id },
      })
      if (!existing) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'User not found',
          requestId: request.requestId,
        })
      }

      await ensureNotLastAdmin(options.prisma, params.id, body)

      const user = await options.prisma.user.update({
        where: { id: params.id },
        data: {
          name: body.name?.trim(),
          role: body.role,
          isActive: body.isActive,
          canAccessObservability: body.canAccessObservability,
          passwordHash: body.password
            ? await hashPassword(body.password)
            : undefined,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          canAccessObservability: true,
          createdAt: true,
          updatedAt: true,
        },
      })

      if (
        body.password ||
        body.isActive === false ||
        body.role !== undefined ||
        body.canAccessObservability !== undefined
      ) {
        await revokeAllUserSessions(options.prisma, params.id)
      }

      return { user, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/admin/templates/draft',
    { preHandler: [requireTemplateAdmin] },
    async (request) => {
      const template = await getOrCreateDraftTemplate(options.prisma)
      return { template, requestId: request.requestId }
    },
  )

  app.patch(
    '/api/v1/admin/templates/draft/fields/:fieldId',
    { preHandler: [requireTemplateAdmin] },
    async (request, reply) => {
      const params = z
        .object({ fieldId: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({
          aiGuidance: z.string().max(5000).optional(),
          exampleText: z.string().max(5000).optional(),
          requiredMode: z
            .enum(['MANDATORY', 'OPTIONAL', 'CONDITIONAL'])
            .optional(),
        })
        .parse(request.body)

      const draft = await getOrCreateDraftTemplate(options.prisma)
      const field = draft.fields.find((item) => item.id === params.fieldId)
      if (!field) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Field not found on draft template',
          requestId: request.requestId,
        })
      }

      if (
        field.structurallyEssential &&
        body.requiredMode &&
        body.requiredMode !== 'MANDATORY'
      ) {
        return reply.status(400).send({
          error: 'validation_error',
          message:
            'Structurally essential fields must remain mandatory',
          requestId: request.requestId,
        })
      }

      const updated = await options.prisma.intakeTemplateField.update({
        where: { id: field.id },
        data: {
          aiGuidance: body.aiGuidance,
          exampleText: body.exampleText,
          requiredMode: body.requiredMode,
        },
      })

      return { field: updated, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/admin/templates/publish',
    { preHandler: [requireTemplateAdmin] },
    async (request) => {
      const template = await publishDraftTemplate(options.prisma)
      return { template, requestId: request.requestId }
    },
  )
}
