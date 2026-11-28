/**
 * Strict standalone greeting detection — keep in sync with server greetings.ts.
 * Avoids broad keyword matching that could misclassify business requirements.
 */
const STANDALONE_GREETING =
  /^(hi|hello|hey|howdy|greetings|good\s+(morning|afternoon|evening))([!?.\s]*)$/i

const MAX_GREETING_LENGTH = 32

export const GREETING_RESPONSE =
  'Hi! What would you like the team to work on?'

export function isStandaloneGreeting(message: string): boolean {
  const trimmed = message.trim()
  if (!trimmed || trimmed.length > MAX_GREETING_LENGTH) return false
  if (/[0-9]/.test(trimmed)) return false
  if (/[/\\@:]/.test(trimmed)) return false
  return STANDALONE_GREETING.test(trimmed)
}
