import OpenAI from 'openai'
import { zodTextFormat } from 'openai/helpers/zod'
import type { Env } from '../../config/env.js'
import type { ReasoningEffort } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { AGENT_IDS } from '../ai-admin/agent-ids.js'
import { maybeCaptureDebugPayload } from '../ai-admin/debug-capture.js'
import { resolveAgentRuntime } from '../ai-admin/runtime-resolution.js'
import {
  extractTokenUsage,
  sanitizeProviderError,
} from './openai-client.js'
import { JsonStringFieldStreamer } from './json-string-streamer.js'
import {
  intelligentIntakeResultSchema,
  intentSchema,
  type IntentClassification,
  type IntelligentIntakeResult,
} from './schemas.js'
import { finishSpan, startSpan } from './tracing.js'

export interface AgentRuntimeOverrides {
  promptVersion?: string | null
  modelConfigVersion?: string | null
  promptContent?: string | null
  model?: string | null
  reasoningEffort?: ReasoningEffort | null
  maxOutputTokens?: number | null
  forceDebugCapture?: boolean
}

async function runStructured<T>(input: {
  prisma: PrismaClient
  env: Env
  client: OpenAI
  traceId: string
  parentSpanId?: string
  name: string
  model: string
  reasoningEffort: ReasoningEffort
  maxOutputTokens: number
  promptVersion: string
  modelConfigVersion: string
  schema: Parameters<typeof zodTextFormat>[0]
  schemaName: string
  instructions: string
  userPayload: unknown
  metadata?: Record<string, unknown>
  forceDebugCapture?: boolean
}): Promise<{ parsed: T; usage: ReturnType<typeof extractTokenUsage> }> {
  const span = await startSpan(input.prisma, {
    traceId: input.traceId,
    parentSpanId: input.parentSpanId,
    name: input.name,
    operationType: 'llm',
    model: input.model,
    promptVersion: input.promptVersion,
    modelConfigVersion: input.modelConfigVersion,
  })

  const requestPayload = {
    model: input.model,
    reasoningEffort: input.reasoningEffort,
    maxOutputTokens: input.maxOutputTokens,
    promptVersion: input.promptVersion,
    modelConfigVersion: input.modelConfigVersion,
    instructions: input.instructions,
    userPayload: input.userPayload,
    structuredOutputSchema: input.schemaName,
  }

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
      max_output_tokens: input.maxOutputTokens,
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
        promptVersion: input.promptVersion,
        modelConfigVersion: input.modelConfigVersion,
        reasoningEffort: input.reasoningEffort,
        providerSuccess: true,
        providerResponseId:
          'id' in response && typeof response.id === 'string'
            ? response.id
            : undefined,
        ...(input.metadata ?? {}),
      },
    })

    await maybeCaptureDebugPayload(input.prisma, {
      spanId: span.id,
      traceId: input.traceId,
      force: input.forceDebugCapture,
      requestPayload,
      responsePayload: {
        providerResponseId:
          'id' in response && typeof response.id === 'string'
            ? response.id
            : null,
        parsed,
        usage,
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
        promptVersion: input.promptVersion,
        modelConfigVersion: input.modelConfigVersion,
        ...(input.metadata ?? {}),
      },
    })
    await maybeCaptureDebugPayload(input.prisma, {
      spanId: span.id,
      traceId: input.traceId,
      force: input.forceDebugCapture,
      requestPayload,
      responsePayload: {
        error: sanitized.message,
        category: sanitized.category,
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
  runtimeOverrides?: AgentRuntimeOverrides
}): Promise<IntentClassification & { _runtime?: { promptVersion: string; modelConfigVersion: string; model: string } }> {
  const runtime = await resolveAgentRuntime(
    input.prisma,
    input.env,
    AGENT_IDS.INTENT_CLASSIFICATION,
    input.runtimeOverrides,
  )
  const { parsed } = await runStructured<IntentClassification>({
    prisma: input.prisma,
    env: input.env,
    client: input.client,
    traceId: input.traceId,
    parentSpanId: input.parentSpanId,
    name: 'IntentClassificationAgent',
    model: runtime.model,
    reasoningEffort: runtime.reasoningEffort,
    maxOutputTokens: runtime.maxOutputTokens,
    promptVersion: runtime.promptVersion,
    modelConfigVersion: runtime.modelConfigVersion,
    schema: intentSchema,
    schemaName: 'intent_classification',
    instructions: runtime.promptContent,
    userPayload: {
      userMessage: input.userMessage,
      draftSummary: input.draftSummary,
      recentConversation: input.recentConversation ?? [],
    },
    metadata: { agentRole: 'intent_classification' },
    forceDebugCapture: input.runtimeOverrides?.forceDebugCapture,
  })
  return Object.assign(parsed, {
    _runtime: {
      promptVersion: runtime.promptVersion,
      modelConfigVersion: runtime.modelConfigVersion,
      model: runtime.model,
    },
  })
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
  runtimeOverrides?: AgentRuntimeOverrides
}): Promise<{
  result: IntelligentIntakeResult
  assistantMessage: string
  usage: ReturnType<typeof extractTokenUsage>
  timeToFirstTokenMs: number | null
  promptVersion: string
  modelConfigVersion: string
  model: string
}> {
  const runtime = await resolveAgentRuntime(
    input.prisma,
    input.env,
    AGENT_IDS.INTELLIGENT_INTAKE,
    input.runtimeOverrides,
  )
  const span = await startSpan(input.prisma, {
    traceId: input.traceId,
    parentSpanId: input.parentSpanId,
    name: 'IntelligentIntakeAgent',
    operationType: 'llm',
    model: runtime.model,
    promptVersion: runtime.promptVersion,
    modelConfigVersion: runtime.modelConfigVersion,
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

  const requestPayload = {
    model: runtime.model,
    reasoningEffort: runtime.reasoningEffort,
    maxOutputTokens: runtime.maxOutputTokens,
    promptVersion: runtime.promptVersion,
    modelConfigVersion: runtime.modelConfigVersion,
    instructions: runtime.promptContent,
    userPayload,
    structuredOutputSchema: 'intelligent_intake_turn',
  }

  try {
    const stream = await input.client.responses.create({
      model: runtime.model,
      instructions: runtime.promptContent,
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
      reasoning: { effort: runtime.reasoningEffort },
      stream: true,
      max_output_tokens: runtime.maxOutputTokens,
    })

    let providerResponseId: string | null = null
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
          response?: Parameters<typeof extractTokenUsage>[0] & { id?: string }
        }
        if (completed.response) {
          usage = extractTokenUsage(completed.response)
          providerResponseId =
            typeof completed.response.id === 'string'
              ? completed.response.id
              : null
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
      model: runtime.model,
      ...usage,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      metadata: {
        cachedTokensReported: usage.cachedInputTokens,
        reasoningTokensReported: usage.reasoningTokens,
        promptVersion: runtime.promptVersion,
        modelConfigVersion: runtime.modelConfigVersion,
        reasoningEffort: runtime.reasoningEffort,
        providerSuccess: true,
        agentRole: 'intelligent_intake',
        streamed: true,
        timeToFirstTokenMs,
        totalStreamDurationMs: Date.now() - startedAt,
        followUpQuestionCount: result.followUpQuestions.length,
        intakeReady: result.intakeReady,
        providerResponseId,
      },
    })

    await maybeCaptureDebugPayload(input.prisma, {
      spanId: span.id,
      traceId: input.traceId,
      force: input.runtimeOverrides?.forceDebugCapture,
      requestPayload,
      responsePayload: {
        providerResponseId,
        assembledStreamJson: rawJson,
        parsed: result,
        conversationalResponse: result.assistantMessage,
        usage,
        timeToFirstTokenMs,
      },
    })

    return {
      result,
      assistantMessage: result.assistantMessage,
      usage,
      timeToFirstTokenMs,
      promptVersion: runtime.promptVersion,
      modelConfigVersion: runtime.modelConfigVersion,
      model: runtime.model,
    }
  } catch (error) {
    const sanitized = sanitizeProviderError(error)
    await finishSpan(input.prisma, span.id, {
      status: 'FAILED',
      model: runtime.model,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      errorSanitized: sanitized.message,
      metadata: {
        providerSuccess: false,
        agentRole: 'intelligent_intake',
        streamed: true,
        reasoningEffort: runtime.reasoningEffort,
        promptVersion: runtime.promptVersion,
        modelConfigVersion: runtime.modelConfigVersion,
      },
    })
    await maybeCaptureDebugPayload(input.prisma, {
      spanId: span.id,
      traceId: input.traceId,
      force: input.runtimeOverrides?.forceDebugCapture,
      requestPayload,
      responsePayload: {
        error: sanitized.message,
        category: sanitized.category,
        partialRawJson: rawJson.slice(0, 4000),
      },
    })
    throw error
  }
}
