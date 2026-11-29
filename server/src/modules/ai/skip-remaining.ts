import type { IntakeReadinessSummary } from './field-resolution.js'
import type { IntelligentIntakeResult } from './schemas.js'

const SKIP_REMAINING_PATTERN =
  /\b(skip\s+(all\s+)?(the\s+)?remaining|remaining\s+(as\s+|are\s+)?tbd|proceed\s+with\s+(the\s+)?remaining|mark\s+(the\s+)?rest\s+(as\s+)?tbd|leave\s+(the\s+)?rest\s+(as\s+)?tbd|don'?t\s+know\s+(the\s+)?rest|not\s+sure\s+about\s+(the\s+)?rest)\b/i

/**
 * When the requester explicitly asks to skip remaining questions / proceed with
 * TBD, mark every still-unresolved information area as confirmed TBD.
 */
export function applyExplicitSkipRemaining(
  userMessage: string,
  result: IntelligentIntakeResult,
  readiness: IntakeReadinessSummary,
): IntelligentIntakeResult {
  if (!SKIP_REMAINING_PATTERN.test(userMessage)) return result

  const unknownFields = [...(result.unknownFields ?? [])]
  const pushUnknown = (
    fieldKey: string,
    scope: 'PROJECT' | 'FLOW',
  ) => {
    if (
      unknownFields.some(
        (item) => item.fieldKey === fieldKey && item.scope === scope,
      )
    ) {
      return
    }
    unknownFields.push({
      fieldKey,
      scope,
      flowKey: null,
      reason: 'deferred',
    })
  }

  for (const key of readiness.unresolvedFields) {
    if (key === 'technology') pushUnknown('platform', 'FLOW')
    else if (key === 'requestType') pushUnknown('flowRequestType', 'FLOW')
    else pushUnknown(key, 'PROJECT')
  }

  const next = {
    ...result,
    unknownFields,
    followUpQuestions: [],
  }

  if (
    readiness.unresolvedFields.includes('expectedBusinessLogic') &&
    !next.businessLogicResolution
  ) {
    next.businessLogicResolution = 'CONFIRMED_TBD'
  }

  return next
}

export function isExplicitSkipRemaining(userMessage: string): boolean {
  return SKIP_REMAINING_PATTERN.test(userMessage)
}
