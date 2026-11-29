/**
 * Redact credentials and secret-bearing keys.
 * Do NOT redact performance metrics whose names merely contain "token"
 * (inputTokens, outputTokens, timeToFirstTokenMs, etc.).
 */
const SECRET_KEY_PATTERN =
  /(api[_-]?key|authorization|password|passwd|secret|credential|session|cookie|bearer|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token)/i

const METRIC_KEY_ALLOWLIST =
  /^(inputTokens|outputTokens|cachedInputTokens|reasoningTokens|totalTokens|promptTokens|completionTokens|timeToFirstTokenMs|timeToFirstVisibleMs|ttft|tokenCount|tokensPerSecond|durationMs|estimatedCostCad|estimatedCostUsd)$/i

const SECRET_VALUE_PATTERN =
  /\b(sk-[A-Za-z0-9_-]{10,}|Bearer\s+[A-Za-z0-9._~+/=-]{10,})\b/gi

export const REDACTED_MARKER = '[REDACTED]'

export function redactSecrets(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(SECRET_VALUE_PATTERN, REDACTED_MARKER)
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item))
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {}
    for (const [key, nested] of Object.entries(value)) {
      if (METRIC_KEY_ALLOWLIST.test(key)) {
        result[key] = nested
      } else if (SECRET_KEY_PATTERN.test(key) || /^token$/i.test(key)) {
        result[key] = REDACTED_MARKER
      } else if (/token/i.test(key) && typeof nested === 'string') {
        // Ambiguous *token* string keys (e.g. sessionToken) — redact.
        result[key] = REDACTED_MARKER
      } else if (/token/i.test(key) && typeof nested === 'number') {
        // Numeric token metrics nested under unusual names — preserve.
        result[key] = nested
      } else {
        result[key] = redactSecrets(nested)
      }
    }
    return result
  }
  return value
}

export function deepCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
