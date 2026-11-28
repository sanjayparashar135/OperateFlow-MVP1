/**
 * Deterministic acknowledgement / confirmation detection.
 * Avoids unnecessary LLM intent calls for short contextual agreement.
 */

const ACK_PATTERN =
  /^(looks?\s+good|that'?s\s+correct|that\s+is\s+correct|perfect|all\s+good|sounds?\s+good|yes(?:[,.]?\s+that'?s\s+right)?|confirm(?:ed)?|ok(?:ay)?|great|lgtm)[.!]*$/i

const EXPLICIT_REVIEW_PATTERN =
  /\b((please\s+)?review\s+(the\s+)?(requirement|intake|draft|acceptance criteria)|quality\s+review|review\s+for\s+(gaps|ambiguities|issues)|can you review)\b/i

export function isSimpleAcknowledgement(message: string): boolean {
  const trimmed = message.trim()
  if (!trimmed || trimmed.length > 80) return false
  return ACK_PATTERN.test(trimmed)
}

export function explicitlyRequestsReview(message: string): boolean {
  return EXPLICIT_REVIEW_PATTERN.test(message.trim())
}

export function isAcceptanceCriteriaConfirmation(message: string): boolean {
  const trimmed = message.trim()
  if (/confirm acceptance criteria/i.test(trimmed)) return true
  if (/^confirm$/i.test(trimmed)) return true
  if (/these look right/i.test(trimmed)) return true
  if (isSimpleAcknowledgement(trimmed)) return true
  return false
}
