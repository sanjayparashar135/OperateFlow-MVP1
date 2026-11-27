import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { Env } from '../../config/env.js'
import { isOpenAiConfigured } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  canReadRequest,
  canWriteDraft,
} from '../auth/permissions.js'
import {
  getOrCreateConversation,
  listMessages,
} from './conversation-service.js'
import { processIntakeMessage } from './orchestrator.js'
import { OpenAiNotConfiguredError } from './openai-client.js'
import { PRICING_ASSUMPTIONS_NOTE } from './pricing.js'

interface AiRoutesOptions {
  prisma: PrismaClient
  env: Env
}

export const aiRoutes: FastifyPluginAsync<AiRoutesOptions> = async (
  app,
  options,
) => {
  app.get('/api/v1/ai/status', { preHandler: [app.authenticate] }, async (request) => {
    return {
      configured: isOpenAiConfigured(options.env),
      primaryModel: options.env.OPENAI_PRIMARY_MODEL,
      classifierModel: options.env.OPENAI_CLASSIFIER_MODEL,
      pricingNote: PRICING_ASSUMPTIONS_NOTE,
      usdToCad: options.env.OPENAI_USD_TO_CAD,
      requestId: request.requestId,
    }
  })

  app.get(
    '/api/v1/requests/:id/conversation',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const intake = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (!intake || !canReadRequest(request.user!, intake)) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const conversation = await getOrCreateConversation(
        options.prisma,
        params.id,
      )
      const messages = await listMessages(options.prisma, conversation.id)
      return {
        conversation: {
          id: conversation.id,
          requestId: conversation.requestId,
          messages,
        },
        aiConfigured: isOpenAiConfigured(options.env),
        readOnly: intake.status !== 'DRAFT',
        requestId: request.requestId,
      }
    },
  )

  app.post(
    '/api/v1/requests/:id/conversation/messages',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          content: z.string().trim().min(1).max(8000),
        })
        .parse(request.body)

      const intake = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (
        !intake ||
        intake.status !== 'DRAFT' ||
        !canWriteDraft(request.user!, intake.requesterId)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      try {
        const result = await processIntakeMessage({
          prisma: options.prisma,
          env: options.env,
          requestId: params.id,
          userId: request.user!.id,
          correlationId: request.requestId,
          userMessage: body.content,
        })

        return {
          message: result.message,
          intent: result.intent,
          route: result.route,
          ambiguities: result.ambiguities,
          applySummary: result.applySummary,
          traceId: result.traceId,
          request: result.request,
          missingRequired: result.missingRequired,
          requestId: request.requestId,
        }
      } catch (error) {
        if (
          error &&
          typeof error === 'object' &&
          'assistantMessage' in error &&
          error.assistantMessage
        ) {
          const err = error as {
            message: string
            statusCode?: number
            code?: string
            assistantMessage: unknown
            traceId?: string
          }
          return reply.status(err.statusCode ?? 502).send({
            error: err.code ?? 'ai_error',
            message: err.message,
            assistantMessage: err.assistantMessage,
            traceId: err.traceId,
            requestId: request.requestId,
          })
        }

        if (error instanceof OpenAiNotConfiguredError) {
          return reply.status(503).send({
            error: 'openai_not_configured',
            message: error.message,
            requestId: request.requestId,
          })
        }

        throw error
      }
    },
  )
}
