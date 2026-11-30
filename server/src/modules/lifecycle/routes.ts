import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { PrismaClient } from '../../db/prisma.js'
import { canDecideOwnEstimate, canReadRequest } from '../auth/permissions.js'
import {
  approveEstimate,
  requestEstimateRevision,
  withdrawRequest,
} from './approval-service.js'
import { listRequestHistory } from './history.js'
import { listEstimationPackages } from '../estimation/package-service.js'

interface LifecycleRoutesOptions {
  prisma: PrismaClient
}

function sendError(
  reply: { status: (code: number) => { send: (body: unknown) => unknown } },
  error: unknown,
  requestId: string,
  fallback: string,
) {
  const err = error as {
    statusCode?: number
    message?: string
    code?: string
  }
  if (err.statusCode) {
    return reply.status(err.statusCode).send({
      error: err.code ?? fallback,
      message: err.message,
      requestId,
    })
  }
  throw error
}

export const lifecycleRoutes: FastifyPluginAsync<
  LifecycleRoutesOptions
> = async (app, options) => {
  app.post(
    '/api/v1/requests/:id/estimate/approve',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          confirm: z.literal(true),
          estimationVersion: z.number().int().positive(),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
        select: { id: true, requesterId: true, isEvaluation: true },
      })
      if (
        !existing ||
        !canDecideOwnEstimate(request.user!, existing)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      try {
        const updated = await approveEstimate(options.prisma, {
          requestId: params.id,
          user: request.user!,
          estimationVersion: body.estimationVersion,
          confirm: body.confirm,
        })
        return { request: updated, requestId: request.requestId }
      } catch (error) {
        return sendError(reply, error, request.requestId, 'approve_error')
      }
    },
  )

  app.post(
    '/api/v1/requests/:id/estimate/request-revision',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          confirm: z.literal(true),
          estimationVersion: z.number().int().positive(),
          reason: z.string().min(1),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
        select: { id: true, requesterId: true, isEvaluation: true },
      })
      if (
        !existing ||
        !canDecideOwnEstimate(request.user!, existing)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      try {
        const updated = await requestEstimateRevision(options.prisma, {
          requestId: params.id,
          user: request.user!,
          estimationVersion: body.estimationVersion,
          reason: body.reason,
          confirm: body.confirm,
        })
        return { request: updated, requestId: request.requestId }
      } catch (error) {
        return sendError(reply, error, request.requestId, 'revision_error')
      }
    },
  )

  app.post(
    '/api/v1/requests/:id/withdraw',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          confirm: z.literal(true),
          reason: z.string().min(1),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
        select: { id: true, requesterId: true, isEvaluation: true },
      })
      if (
        !existing ||
        !canDecideOwnEstimate(request.user!, existing)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      try {
        const updated = await withdrawRequest(options.prisma, {
          requestId: params.id,
          user: request.user!,
          reason: body.reason,
          confirm: body.confirm,
        })
        return { request: updated, requestId: request.requestId }
      } catch (error) {
        return sendError(reply, error, request.requestId, 'withdraw_error')
      }
    },
  )

  app.get(
    '/api/v1/requests/:id/history',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
        select: {
          id: true,
          requesterId: true,
          status: true,
          isEvaluation: true,
        },
      })
      if (
        !existing ||
        !canReadRequest(request.user!, existing)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const history = await listRequestHistory(options.prisma, params.id)
      return { history, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/requests/:id/estimation-packages',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
        select: {
          id: true,
          requesterId: true,
          status: true,
          isEvaluation: true,
        },
      })
      if (
        !existing ||
        !canReadRequest(request.user!, existing)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const packages = await listEstimationPackages(options.prisma, params.id)
      return { packages, requestId: request.requestId }
    },
  )
}
