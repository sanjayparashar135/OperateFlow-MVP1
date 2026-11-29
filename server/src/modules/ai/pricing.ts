/**
 * Estimated OpenAI list pricing assumptions (USD per 1M tokens).
 * These are for OperateFlow demo cost estimates only — not provider invoices.
 * Update when model pricing changes. Conversion uses OPENAI_USD_TO_CAD.
 *
 * Source: https://developers.openai.com/api/docs/pricing (standard short-context rates).
 */
export interface ModelPricing {
  inputPerMillionUsd: number
  cachedInputPerMillionUsd: number
  outputPerMillionUsd: number
}

/** Pricing snapshot date for documentation: 2026-11 (official public list rates). */
export const PRICING_ASSUMPTIONS_NOTE =
  'Estimated CAD costs use configurable USD→CAD conversion and approximate public list rates; not OpenAI invoices.'

const MODEL_PRICING: Record<string, ModelPricing> = {
  'gpt-6-luna': {
    inputPerMillionUsd: 0.1,
    cachedInputPerMillionUsd: 0.01,
    outputPerMillionUsd: 0.5,
  },
  'gpt-6.2-sol': {
    inputPerMillionUsd: 2,
    cachedInputPerMillionUsd: 0.1,
    outputPerMillionUsd: 10,
  },
  'gpt-6.1-terra': {
    inputPerMillionUsd: 1,
    cachedInputPerMillionUsd: 0.05,
    outputPerMillionUsd: 5,
  },
  'gpt-6.1-sol': {
    inputPerMillionUsd: 2,
    cachedInputPerMillionUsd: 0.1,
    outputPerMillionUsd: 10,
  },
  'gpt-6-sol': {
    inputPerMillionUsd: 2,
    cachedInputPerMillionUsd: 0.2,
    outputPerMillionUsd: 10,
  },
  // Retained for historical observability records only — not used as silent defaults.
  'gpt-4o-mini': {
    inputPerMillionUsd: 0.15,
    cachedInputPerMillionUsd: 0.075,
    outputPerMillionUsd: 0.6,
  },
  'gpt-4o': {
    inputPerMillionUsd: 2.5,
    cachedInputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10,
  },
  'gpt-4.1-mini': {
    inputPerMillionUsd: 0.4,
    cachedInputPerMillionUsd: 0.1,
    outputPerMillionUsd: 1.6,
  },
  'gpt-4.1': {
    inputPerMillionUsd: 2,
    cachedInputPerMillionUsd: 0.5,
    outputPerMillionUsd: 8,
  },
}

export function getModelPricing(model: string): ModelPricing | null {
  if (MODEL_PRICING[model]) return MODEL_PRICING[model]!
  // Prefer longest known prefix match (e.g. gpt-6.2-sol-2026-xx).
  const known = Object.keys(MODEL_PRICING).sort((a, b) => b.length - a.length)
  const match = known.find((key) => model === key || model.startsWith(`${key}-`))
  return match ? MODEL_PRICING[match]! : null
}

/** Snapshot of pricing assumptions used for a configuration version. */
export function getPricingSnapshot(model: string): {
  model: string
  pricing: ModelPricing | null
  note: string
  capturedAt: string
} {
  return {
    model,
    pricing: getModelPricing(model),
    note: PRICING_ASSUMPTIONS_NOTE,
    capturedAt: new Date().toISOString(),
  }
}

export function estimateCostUsd(input: {
  model: string
  inputTokens: number
  cachedInputTokens: number
  outputTokens: number
}): number | null {
  const pricing = getModelPricing(input.model)
  if (!pricing) return null

  const uncachedInput = Math.max(
    0,
    input.inputTokens - input.cachedInputTokens,
  )
  const usd =
    (uncachedInput / 1_000_000) * pricing.inputPerMillionUsd +
    (input.cachedInputTokens / 1_000_000) * pricing.cachedInputPerMillionUsd +
    (input.outputTokens / 1_000_000) * pricing.outputPerMillionUsd
  return Number(usd.toFixed(8))
}

export function toCad(
  usd: number | null | undefined,
  usdToCad: number,
): number | null {
  if (usd === null || usd === undefined) return null
  return Number((usd * usdToCad).toFixed(8))
}
