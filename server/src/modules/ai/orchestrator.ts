import type { Env } from '../../config/env.js'
import { isOpenAiConfigured } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  classifyIntent,
  runAssistanceAgent,
  runIntakeTurnAgent,
  runReviewAgent,
} from './agents.js'
import { applyIntakeTurnUpdates } from './apply-updates.js'
import {
  appendMessage,
  getOrCreateConversation,
} from './conversation-service.js'
import {
  buildDynamicContextPayload,
  loadIntakeAiContext,
} from './context.js'
import {
  createOpenAiClient,
  OpenAiNotConfiguredError,
  sanitizeProviderError,
} from './openai-client.js'
import type { IntentClassification } from './schemas.js'
import {
  finishSpan,
  finishTrace,
  startSpan,
  startTrace,
} from './tracing.js'

export type RouteDecision =
  | 'intake_turn'
  | 'review'
  | 'assistance'
  | 'unrelated'

export function routeIntent(intent: IntentClassification): RouteDecision {
  switch (intent.intent) {
    case 'new_requirement':
    case 'additional_information':
    case 'correction':
      return 'intake_turn'
    case 'review_request':
      return 'review'
    case 'clarification_question':
    case 'process_question':
      return 'assistance'
    case 'unrelated':
    default:
      return 'unrelated'
  }
}

export async function processIntakeMessage(input: {
  prisma: PrismaClient
  env: Env
  requestId: string
  userId: string
  correlationId: string
  userMessage: string
}) {
  if (!isOpenAiConfigured(input.env)) {
    throw new OpenAiNotConfiguredError()
  }

  const client = createOpenAiClient(input.env)
  const conversation = await getOrCreateConversation(
    input.prisma,
    input.requestId,
  )
  await appendMessage(input.prisma, conversation.id, {
    role: 'USER',
    content: input.userMessage,
  })

  const trace = await startTrace(input.prisma, {
    correlationId: input.correlationId,
    userId: input.userId,
    workflowName: 'intelligent_intake_turn',
    requestId: input.requestId,
  })

  try {
    const prepareSpan = await startSpan(input.prisma, {
      traceId: trace.id,
      name: 'ContextPreparation',
      operationType: 'deterministic',
    })
    const context = await loadIntakeAiContext(input.prisma, input.requestId)
    const dynamicContext = buildDynamicContextPayload(context)
    await finishSpan(input.prisma, prepareSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
    })

    const intent = await classifyIntent({
      prisma: input.prisma,
      env: input.env,
      client,
      traceId: trace.id,
      userMessage: input.userMessage,
      draftSummary: {
        publicId: context.request.publicId,
        flows: context.request.flows.map((flow) => ({
          flowKey: flow.flowKey,
          name: flow.name,
          platform: flow.platform,
          requestType: flow.requestType,
        })),
        projectKeys: Object.keys(context.request.projectValues),
      },
    })

    const routeSpan = await startSpan(input.prisma, {
      traceId: trace.id,
      name: 'IntelligentRouter',
      operationType: 'deterministic',
    })
    const route = routeIntent(intent)
    await finishSpan(input.prisma, routeSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      metadata: { intent: intent.intent, route },
    })

    let assistantMessage = ''
    let ambiguities: string[] = []
    let applySummary = {
      appliedProjectKeys: [] as string[],
      appliedFlowKeys: [] as string[],
      skipped: [] as string[],
      errors: [] as string[],
    }

    if (route === 'unrelated') {
      assistantMessage =
        'I can help with OIC/OMFT intake requirements for this project. Share project goals, stakeholders, or integration flows to continue.'
    } else if (route === 'assistance') {
      const assistance = await runAssistanceAgent({
        prisma: input.prisma,
        env: input.env,
        client,
        traceId: trace.id,
        userMessage: input.userMessage,
        dynamicContext,
      })
      assistantMessage = assistance.assistantMessage
    } else if (route === 'review') {
      const review = await runReviewAgent({
        prisma: input.prisma,
        env: input.env,
        client,
        traceId: trace.id,
        userMessage: input.userMessage,
        dynamicContext,
      })
      assistantMessage = review.assistantMessage
      ambiguities = [
        ...review.ambiguities,
        ...review.acceptanceCriteriaNotes,
        ...review.suggestedImprovements,
      ]
    } else {
      const turn = await runIntakeTurnAgent({
        prisma: input.prisma,
        env: input.env,
        client,
        traceId: trace.id,
        userMessage: input.userMessage,
        intent,
        dynamicContext,
      })
      assistantMessage = turn.assistantMessage
      ambiguities = turn.ambiguities

      const persistSpan = await startSpan(input.prisma, {
        traceId: trace.id,
        name: 'DraftPersistenceAndValidation',
        operationType: 'deterministic',
      })
      try {
        applySummary = await applyIntakeTurnUpdates(
          input.prisma,
          input.requestId,
          context.request.contentRevision,
          turn,
        )
        await finishSpan(input.prisma, persistSpan.id, {
          status: applySummary.errors.length > 0 ? 'FAILED' : 'SUCCEEDED',
          usdToCad: input.env.OPENAI_USD_TO_CAD,
          errorSanitized:
            applySummary.errors.length > 0
              ? applySummary.errors.join('; ').slice(0, 400)
              : undefined,
          metadata: applySummary,
        })
      } catch (error) {
        const sanitized = sanitizeProviderError(error)
        await finishSpan(input.prisma, persistSpan.id, {
          status: 'FAILED',
          usdToCad: input.env.OPENAI_USD_TO_CAD,
          errorSanitized: sanitized.message,
        })
        throw error
      }
    }

    if (applySummary.errors.length > 0) {
      assistantMessage += `\n\nSome suggested field updates could not be saved: ${applySummary.errors.join('; ')}`
    } else if (
      applySummary.skipped.some((item) => item.includes('Draft changed'))
    ) {
      assistantMessage +=
        '\n\nYour latest form edits were preserved; I did not overwrite them with older AI suggestions.'
    }

    const assistant = await appendMessage(input.prisma, conversation.id, {
      role: 'ASSISTANT',
      content: assistantMessage,
      metadata: {
        intent: intent.intent,
        route,
        ambiguities,
        applySummary,
        traceId: trace.id,
      },
    })

    await finishTrace(input.prisma, trace.id, {
      status: applySummary.errors.length > 0 ? 'PARTIAL' : 'SUCCEEDED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
    })

    const refreshed = await loadIntakeAiContext(input.prisma, input.requestId)

    return {
      conversationId: conversation.id,
      message: assistant,
      intent,
      route,
      ambiguities,
      applySummary,
      traceId: trace.id,
      request: refreshed.request,
      missingRequired: refreshed.missingRequired,
    }
  } catch (error) {
    const sanitized = sanitizeProviderError(error)
    await finishTrace(input.prisma, trace.id, {
      status: 'FAILED',
      errorCategory: sanitized.category,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
    }).catch(() => undefined)

    const fallback = await appendMessage(input.prisma, conversation.id, {
      role: 'ASSISTANT',
      content: `${sanitized.message} You can continue editing the intake form manually while AI is unavailable.`,
      metadata: {
        errorCategory: sanitized.category,
        traceId: trace.id,
      },
    })

    throw Object.assign(error instanceof Error ? error : new Error(sanitized.message), {
      statusCode:
        error instanceof OpenAiNotConfiguredError
          ? 503
          : sanitized.category === 'rate_limit'
            ? 429
            : 502,
      assistantMessage: fallback,
      traceId: trace.id,
      code: sanitized.category,
    })
  }
}
