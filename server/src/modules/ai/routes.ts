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
import {
  processIntakeMessage,
  processIntakeMessageEvents,
} from './orchestrator.js'
import { createFeedbackItem } from '../ai-admin/feedback.js'
import { OpenAiNotConfiguredError } from './openai-client.js'
import { PRICING_ASSUMPTIONS_NOTE } from './pricing.js'

interface AiRoutesOptions {
  prisma: PrismaClient
  env: Env
}

function writeSse(raw: NodeJS.WritableStream, event: unknown) {
  raw.write(`data: ${JSON.stringify(event)}\n\n`)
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
      reasoningEffort: options.env.OPENAI_REASONING_EFFORT,
      classifierReasoningEffort: options.env.OPENAI_CLASSIFIER_REASONING_EFFORT,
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
    '/api/v1/requests/:id/conversation/messages/stream',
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

      reply.hijack()
      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Request-Id': request.requestId,
      })

      try {
        for await (const event of processIntakeMessageEvents({
          prisma: options.prisma,
          env: options.env,
          requestId: params.id,
          userId: request.user!.id,
          correlationId: request.requestId,
          userMessage: body.content,
        })) {
          writeSse(reply.raw, event)
          if (event.type === 'error' || event.type === 'assistant_done') {
            break
          }
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Streaming intake failed'
        writeSse(reply.raw, {
          type: 'error',
          message,
          code:
            error instanceof OpenAiNotConfiguredError
              ? 'openai_not_configured'
              : 'stream_failure',
        })
      } finally {
        reply.raw.end()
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
        if (error instanceof OpenAiNotConfiguredError) {
          return reply.status(503).send({
            error: 'openai_not_configured',
            message: error.message,
            requestId: request.requestId,
          })
        }

        if (error && typeof error === 'object' && 'statusCode' in error) {
          const err = error as {
            message: string
            statusCode?: number
            code?: string
            traceId?: string
          }
          return reply.status(err.statusCode ?? 502).send({
            error: err.code ?? 'ai_error',
            message: err.message,
            traceId: err.traceId,
            requestId: request.requestId,
          })
        }

        throw error
      }
    },
  )

  /** Lightweight business-user feedback on an assistant message — no extra LLM call. */
  app.post(
    '/api/v1/requests/:id/messages/:messageId/feedback',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z
        .object({
          id: z.string().min(1),
          messageId: z.string().min(1),
        })
        .parse(request.params)
      const body = z
        .object({
          helpful: z.boolean(),
          reason: z
            .enum([
              'incorrect_information',
              'repeated_question',
              'did_not_capture_supplied_information',
              'unhelpful_response',
              'other',
            ])
            .optional(),
          comment: z.string().max(2000).optional(),
        })
        .parse(request.body)

      const intake = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (!intake || intake.isEvaluation || !canReadRequest(request.user!, intake)) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const message = await options.prisma.intakeMessage.findUnique({
        where: { id: params.messageId },
        include: { conversation: true },
      })
      if (
        !message ||
        message.conversation.requestId !== params.id ||
        message.role !== 'ASSISTANT'
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Assistant message not found',
          requestId: request.requestId,
        })
      }

      const metadata =
        message.metadata &&
        typeof message.metadata === 'object' &&
        !Array.isArray(message.metadata)
          ? (message.metadata as Record<string, unknown>)
          : {}

      const item = await createFeedbackItem(options.prisma, {
        title: body.helpful
          ? 'Business feedback: helpful'
          : 'Business feedback: not helpful',
        description: body.comment ?? '',
        category: body.reason ?? 'other',
        severity: body.helpful ? 'low' : 'medium',
        source: 'BUSINESS_USER',
        agentOrWorkflow: 'intelligent_intake',
        observedBehavior: message.content.slice(0, 2000),
        businessRating: body.helpful ? 'helpful' : 'not_helpful',
        businessComment: body.comment,
        businessUserId: request.user!.id,
        messageId: message.id,
        conversationId: message.conversationId,
        traceId:
          typeof metadata.traceId === 'string' ? metadata.traceId : undefined,
      })

      return { feedback: { id: item.id }, requestId: request.requestId }
    },
  )
}
