import OpenAI from 'openai'
import type { Env } from '../../config/env.js'
import { isOpenAiConfigured } from '../../config/env.js'

export class OpenAiNotConfiguredError extends Error {
  readonly statusCode = 503
  readonly code = 'OPENAI_NOT_CONFIGURED'

  constructor() {
    super(
      'OpenAI is not configured. Set OPENAI_API_KEY to enable Intelligent Intake AI.',
    )
    this.name = 'OpenAiNotConfiguredError'
  }
}

export function createOpenAiClient(env: Env): OpenAI {
  if (!isOpenAiConfigured(env)) {
    throw new OpenAiNotConfiguredError()
  }
  return new OpenAI({
    apiKey: env.OPENAI_API_KEY,
    timeout: env.OPENAI_TIMEOUT_MS,
    maxRetries: env.OPENAI_MAX_RETRIES,
  })
}

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  reasoningTokens: number
}

export function extractTokenUsage(response: {
  usage?: {
    input_tokens?: number | null
    output_tokens?: number | null
    input_tokens_details?: { cached_tokens?: number | null } | null
    output_tokens_details?: { reasoning_tokens?: number | null } | null
  } | null
}): TokenUsage {
  const usage = response.usage
  return {
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    cachedInputTokens: usage?.input_tokens_details?.cached_tokens ?? 0,
    reasoningTokens: usage?.output_tokens_details?.reasoning_tokens ?? 0,
  }
}

export function sanitizeProviderError(error: unknown): {
  message: string
  category: string
} {
  if (error instanceof OpenAiNotConfiguredError) {
    return { message: error.message, category: 'configuration' }
  }
  if (error && typeof error === 'object') {
    const status =
      'status' in error && typeof error.status === 'number'
        ? error.status
        : undefined
    const message =
      'message' in error && typeof error.message === 'string'
        ? error.message
        : 'OpenAI request failed'
    if (status === 401 || status === 403) {
      return {
        message: 'OpenAI credentials were rejected.',
        category: 'auth',
      }
    }
    if (status === 429) {
      return {
        message: 'OpenAI rate limit reached. Please retry shortly.',
        category: 'rate_limit',
      }
    }
    if (status === 408 || /timeout/i.test(message)) {
      return {
        message: 'OpenAI request timed out.',
        category: 'timeout',
      }
    }
    return {
      message: message.slice(0, 400),
      category: status && status >= 500 ? 'provider' : 'request',
    }
  }
  return { message: 'Unexpected AI failure', category: 'unknown' }
}
