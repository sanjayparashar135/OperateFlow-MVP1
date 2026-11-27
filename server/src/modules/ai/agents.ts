import OpenAI from 'openai'
import { zodTextFormat } from 'openai/helpers/zod'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  extractTokenUsage,
  sanitizeProviderError,
} from './openai-client.js'
import { PROMPT_VERSION, STABLE_SYSTEM_PREFIX } from './prompts/versions.js'
import {
  assistanceSchema,
  intentSchema,
  intakeTurnSchema,
  reviewSchema,
  type IntentClassification,
  type IntakeTurnResult,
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
  schema: Parameters<typeof zodTextFormat>[0]
  schemaName: string
  instructions: string
  userPayload: unknown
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
      instructions: `${STABLE_SYSTEM_PREFIX}\n\n${input.instructions}`,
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
        promptVersion: PROMPT_VERSION,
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
}): Promise<IntentClassification> {
  const { parsed } = await runStructured<IntentClassification>({
    ...input,
    name: 'IntentClassificationAgent',
    model: input.env.OPENAI_CLASSIFIER_MODEL,
    schema: intentSchema,
    schemaName: 'intent_classification',
    instructions: `Classify the requester message for intake orchestration.
Return exactly one intent.
If the message updates an existing flow, set targetsExistingFlowKey to that flowKey when known from draft.
Set mentionsNewFlow true only when the user clearly introduces another integration.`,
    userPayload: {
      userMessage: input.userMessage,
      draftSummary: input.draftSummary,
    },
  })
  return parsed
}

export async function runIntakeTurnAgent(input: {
  prisma: PrismaClient
  env: Env
  client: OpenAI
  traceId: string
  parentSpanId?: string
  userMessage: string
  intent: IntentClassification
  dynamicContext: unknown
}): Promise<IntakeTurnResult> {
  const { parsed } = await runStructured<IntakeTurnResult>({
    ...input,
    name: 'RequirementsExtractionAndGuidanceAgent',
    model: input.env.OPENAI_PRIMARY_MODEL,
    schema: intakeTurnSchema,
    schemaName: 'intake_turn',
    instructions: `You combine requirements extraction and intake guidance.
Responsibilities:
1) Extract only facts present in the user message into projectUpdates / flowOperations using template fieldKeys.
2) Prefer update_flow when the user elaborates an existing flow; use add_flow only for a genuinely new flow with name+platform+requestType.
3) Ask natural follow-up questions for missing mandatory/conditional fields from missingRequired; do not re-ask filled fields.
4) Explain technical terms briefly when helpful.
5) List ambiguities without inventing facts.
Use explicitCorrection=true only when the user clearly corrects a prior value.
Leave values empty rather than inventing URLs, auth, schedules, or service names.`,
    userPayload: {
      userMessage: input.userMessage,
      intent: input.intent,
      context: input.dynamicContext,
    },
  })
  return parsed
}

export async function runAssistanceAgent(input: {
  prisma: PrismaClient
  env: Env
  client: OpenAI
  traceId: string
  parentSpanId?: string
  userMessage: string
  dynamicContext: unknown
}): Promise<{ assistantMessage: string }> {
  const { parsed } = await runStructured<{ assistantMessage: string }>({
    ...input,
    name: 'GeneralAssistanceAgent',
    model: input.env.OPENAI_PRIMARY_MODEL,
    schema: assistanceSchema,
    schemaName: 'assistance_response',
    instructions: `Answer questions about the OperateFlow intake process and applicable template fields.
Do not invent client-specific technical details.
If the question is unrelated, politely redirect to intake.`,
    userPayload: {
      userMessage: input.userMessage,
      context: input.dynamicContext,
    },
  })
  return parsed
}

export async function runReviewAgent(input: {
  prisma: PrismaClient
  env: Env
  client: OpenAI
  traceId: string
  parentSpanId?: string
  userMessage: string
  dynamicContext: unknown
}): Promise<{
  assistantMessage: string
  ambiguities: string[]
  acceptanceCriteriaNotes: string[]
  suggestedImprovements: string[]
}> {
  const { parsed } = await runStructured<{
    assistantMessage: string
    ambiguities: string[]
    acceptanceCriteriaNotes: string[]
    suggestedImprovements: string[]
  }>({
    ...input,
    name: 'RequirementsReviewAgent',
    model: input.env.OPENAI_PRIMARY_MODEL,
    schema: reviewSchema,
    schemaName: 'requirements_review',
    instructions: `Review the current draft for ambiguities, contradictions, and insufficient specificity.
Review acceptance criteria quality.
Suggest improvements without inventing facts.
Ask concise clarifying questions where needed.`,
    userPayload: {
      userMessage: input.userMessage,
      context: input.dynamicContext,
    },
  })
  return parsed
}
