/**
 * Reliable markers for administrative test / evaluation artifacts.
 *
 * Do not hide users solely because of email domain — demo personas and
 * seed accounts must remain visible. Only filter when markers are unambiguous.
 */

/** Evaluation intake drafts use OF-EVAL-* public IDs and isEvaluation=true. */
export function isEvaluationRequestArtifact(row: Record<string, unknown>): boolean {
  if (row.isEvaluation === true || row.isEvaluation === 'true') return true
  const publicId = typeof row.publicId === 'string' ? row.publicId : ''
  return publicId.startsWith('OF-EVAL-')
}

/** Non-business AI executions created by evaluations and candidate tests. */
export function isNonBusinessExecutionType(
  executionType: string | null | undefined,
): boolean {
  return (
    executionType === 'EVALUATION' ||
    executionType === 'CANDIDATE_TEST' ||
    executionType === 'DEBUG_REPLAY'
  )
}

/**
 * Users have no durable test metadata in the product schema.
 * Domain-only heuristics (e.g. @example.com) are intentionally not used —
 * legitimate accounts must remain visible.
 */
export function isEphemeralTestUser(user: {
  email?: string | null
  name?: string | null
}): boolean {
  void user
  return false
}
