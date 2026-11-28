/**
 * Keeps provider/consumer (and similar) system fields as clean system names.
 * Strips trailing schedule, priority, and narrative fragments.
 */

const CUT_PATTERN =
  /\s+(every|nightly|daily|on\s+a\s+schedule|scheduled|high[- ]?priority|medium[- ]?priority|low[- ]?priority|this\s+is|which\s+|using\s+|so\s+that|so\s+finance|,|;|:|\.).*$/i

export function sanitizeSystemName(value: string): string {
  let cleaned = value.trim()
  if (!cleaned) return ''
  cleaned = cleaned.replace(CUT_PATTERN, '')
  cleaned = cleaned.replace(/[.,;:]+$/g, '').trim()
  // System names are short labels, not sentences.
  const tokens = cleaned.split(/\s+/).filter(Boolean).slice(0, 5)
  return tokens.join(' ')
}

export function looksLikePollutedSystemName(value: string): boolean {
  if (/\b(every|nightly|daily|high-?priority|this is)\b/i.test(value)) return true
  if (value.trim().split(/\s+/).length > 5) return true
  return false
}

/** System-oriented flow field keys that must remain clean names/labels. */
export const SYSTEM_NAME_FIELD_KEYS = new Set([
  'providerSystems',
  'consumerSystems',
  'sourceConnectionDetails',
  'targetConnectionDetails',
])
