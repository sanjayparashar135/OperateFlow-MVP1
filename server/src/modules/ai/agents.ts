import OpenAI from 'openai'
import { zodTextFormat } from 'openai/helpers/zod'
import type { Env } from '../../config/env.js'
import { resolveReasoningEffort } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  extractTokenUsage,
  sanitizeProviderError,
} from './openai-client.js'
import { JsonStringFieldStreamer } from './json-string-streamer.js'
import {
  INTENT_CLASSIFIER_INSTRUCTIONS,
  INTELLIGENT_INTAKE_INSTRUCTIONS,
  PROMPT_VERSION,
  STABLE_SYSTEM_PREFIX,
} from './prompts/versions.js'
import {
  intelligentIntakeResultSchema,
  intentSchema,
  type IntentClassification,
  type IntelligentIntakeResult,
} from './schemas.js'
import { finishSpan, startSpan } from './tracing.js'

async function runStructured<T>(input: {
  prisma: PrismaClient
  env: Env
  client: OpenAI
  traceId: string
  parentSpanId?: string
  name: string
  model: string
  reasoningEffort: ReturnType<typeof resolveReasoningEffort>
  schema: Parameters<typeof zodTextFormat>[0]
  schemaName: string
  instructions: string
  userPayload: unknown
  metadata?: Record<string, unknown>
}): Promise<{ parsed: T; usage: ReturnType<typeof extractTokenUsage> }> {
  const span = await startSpan(input.prisma, {
    traceId: input.traceId,
    parentSpanId: input.parentSpanId,
    name: input.name,
    operationType: 'llm',
    model: input.model,
    promptVersion: PROMPT_VERSION,
  })

  try {
    const response = await input.client.responses.parse({
      model: input.model,
      instructions: input.instructions,
      input: [
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: JSON.stringify(input.userPayload),
            },
          ],
        },
      ],
      text: {
        format: zodTextFormat(input.schema, input.schemaName),
      },
      reasoning: { effort: input.reasoningEffort },
      max_output_tokens: input.env.OPENAI_MAX_OUTPUT_TOKENS,
    })

    const usage = extractTokenUsage(response)
    const parsed = response.output_parsed as T | null
    if (!parsed) {
      throw new Error('Model returned no structured output')
    }

    await finishSpan(input.prisma, span.id, {
      status: 'SUCCEEDED',
      model: input.model,
      ...usage,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      metadata: {
        cachedTokensReported: usage.cachedInputTokens,
        reasoningTokensReported: usage.reasoningTokens,
        promptVersion: PROMPT_VERSION,
        reasoningEffort: input.reasoningEffort,
        providerSuccess: true,
        ...(input.metadata ?? {}),
      },
    })

    return { parsed, usage }
  } catch (error) {
    const sanitized = sanitizeProviderError(error)
    await finishSpan(input.prisma, span.id, {
      status: 'FAILED',
      model: input.model,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      errorSanitized: sanitized.message,
      metadata: {
        providerSuccess: false,
        reasoningEffort: input.reasoningEffort,
        ...(input.metadata ?? {}),
      },
    })
    throw error
  }
}

export async function classifyIntent(input: {
  prisma: PrismaClient
  env: Env
  client: OpenAI
  traceId: string
  parentSpanId?: string
  userMessage: string
  draftSummary: unknown
  recentConversation?: unknown
}): Promise<IntentClassification> {
  const model = input.env.OPENAI_CLASSIFIER_MODEL
  const reasoningEffort = resolveReasoningEffort(
    model,
    input.env.OPENAI_CLASSIFIER_REASONING_EFFORT,
  )
  const { parsed } = await runStructured<IntentClassification>({
    ...input,
    name: 'IntentClassificationAgent',
    model,
    reasoningEffort,
    schema: intentSchema,
    schemaName: 'intent_classification',
    instructions: `${STABLE_SYSTEM_PREFIX}\n\n${INTENT_CLASSIFIER_INSTRUCTIONS}`,
    userPayload: {
      userMessage: input.userMessage,
      draftSummary: input.draftSummary,
      recentConversation: input.recentConversation ?? [],
    },
    metadata: { agentRole: 'intent_classification' },
  })
  return parsed
}

/**
 * Single substantive Intelligent Intake call per requirement-related turn.
 * Streams assistantMessage text to the UI without exposing raw JSON.
 * Field updates are available only after the full structured payload validates.
 */
export async function streamIntelligentIntakeAgent(input: {
  prisma: PrismaClient
  env: Env
  client: OpenAI
  traceId: string
  parentSpanId?: string
  userMessage: string
  intent: IntentClassification
  turnContext: unknown
  onDelta: (delta: string) => void | Promise<void>
}): Promise<{
  result: IntelligentIntakeResult
  assistantMessage: string
  usage: ReturnType<typeof extractTokenUsage>
  timeToFirstTokenMs: number | null
}> {
  const model = input.env.OPENAI_PRIMARY_MODEL
  const reasoningEffort = resolveReasoningEffort(
    model,
    input.env.OPENAI_REASONING_EFFORT,
  )
  const span = await startSpan(input.prisma, {
    traceId: input.traceId,
    parentSpanId: input.parentSpanId,
    name: 'IntelligentIntakeAgent',
    operationType: 'llm',
    model,
    promptVersion: PROMPT_VERSION,
  })

  const startedAt = Date.now()
  let firstVisibleAt: number | null = null
  let rawJson = ''
  let usage = {
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    reasoningTokens: 0,
  }
  const messageStreamer = new JsonStringFieldStreamer('assistantMessage')

  const userPayload = {
    intent: input.intent,
    latestUserMessage: input.userMessage,
    turnContext: input.turnContext,
  }

  try {
    const stream = await input.client.responses.create({
      model,
      instructions: `${STABLE_SYSTEM_PREFIX}\n\n${INTELLIGENT_INTAKE_INSTRUCTIONS}`,
      input: [
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: JSON.stringify(userPayload),
            },
          ],
        },
      ],
      text: {
        format: zodTextFormat(
          intelligentIntakeResultSchema,
          'intelligent_intake_turn',
        ),
      },
      reasoning: { effort: reasoningEffort },
      stream: true,
      max_output_tokens: input.env.OPENAI_MAX_OUTPUT_TOKENS,
    })

    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') {
        const delta =
          'delta' in event && typeof event.delta === 'string' ? event.delta : ''
        if (!delta) continue
        rawJson += delta
        const visible = messageStreamer.push(delta)
        if (visible) {
          if (firstVisibleAt == null) firstVisibleAt = Date.now()
          await input.onDelta(visible)
        }
      } else if (event.type === 'response.completed') {
        const completed = event as {
          response?: Parameters<typeof extractTokenUsage>[0]
        }
        if (completed.response) {
          usage = extractTokenUsage(completed.response)
        }
      }
    }

    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(rawJson)
    } catch {
      throw new Error('IntelligentIntakeAgent returned invalid JSON')
    }

    const parsed = intelligentIntakeResultSchema.safeParse(parsedJson)
    if (!parsed.success) {
      throw new Error(
        `IntelligentIntakeAgent output failed validation: ${parsed.error.issues
          .slice(0, 3)
          .map((issue) => issue.message)
          .join('; ')}`,
      )
    }

    const result = parsed.data
    if (!result.assistantMessage.trim()) {
      throw new Error('IntelligentIntakeAgent returned an empty assistantMessage')
    }

    const timeToFirstTokenMs =
      firstVisibleAt == null ? null : firstVisibleAt - startedAt

    await finishSpan(input.prisma, span.id, {
      status: 'SUCCEEDED',
      model,
      ...usage,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      metadata: {
        cachedTokensReported: usage.cachedInputTokens,
        reasoningTokensReported: usage.reasoningTokens,
        promptVersion: PROMPT_VERSION,
        reasoningEffort,
        providerSuccess: true,
        agentRole: 'intelligent_intake',
        streamed: true,
        timeToFirstTokenMs,
        totalStreamDurationMs: Date.now() - startedAt,
        followUpQuestionCount: result.followUpQuestions.length,
        intakeReady: result.intakeReady,
      },
    })

    return {
      result,
      assistantMessage: result.assistantMessage,
      usage,
      timeToFirstTokenMs,
    }
  } catch (error) {
    const sanitized = sanitizeProviderError(error)
    await finishSpan(input.prisma, span.id, {
      status: 'FAILED',
      model,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      errorSanitized: sanitized.message,
      metadata: {
        providerSuccess: false,
        agentRole: 'intelligent_intake',
        streamed: true,
        reasoningEffort,
      },
    })
    throw error
  }
}
