/**
 * Reliable markers for administrative test / evaluation artifacts.
 *
 * Do not hide users solely because of email domain — demo personas and
 * seed accounts must remain visible. Only filter when markers are unambiguous.
 */

/**
 * Browser validation scripts own these projectCode patterns:
 * - PRJ-B10-A / PRJ-B10-B / PRJ-B10-C
 * - PRJ-B10R1-*
 * - PRJ-B11-*
 */
const BROWSER_FIXTURE_PROJECT_CODE_PATTERN =
  /^(PRJ-B10-[A-Z]$|PRJ-B10R1-|PRJ-B11-)/

/** Evaluation intake drafts use OF-EVAL-* public IDs and isEvaluation=true. */
export function isEvaluationRequestArtifact(row: Record<string, unknown>): boolean {
  if (row.isEvaluation === true || row.isEvaluation === 'true') return true
  const publicId = typeof row.publicId === 'string' ? row.publicId : ''
  return publicId.startsWith('OF-EVAL-')
}

/**
 * Automated browser validation fixtures (scripts/build10-*.mjs, Build 11 scripts).
 * Provenance is the script-owned projectCode pattern, not title text alone.
 */
export function isBrowserValidationFixture(
  row: Record<string, unknown>,
): boolean {
  const projectCode =
    typeof row.projectCode === 'string'
      ? row.projectCode
      : typeof (row.projectValues as { projectCode?: unknown } | undefined)
            ?.projectCode === 'string'
        ? String(
            (row.projectValues as { projectCode: string }).projectCode,
          )
        : ''
  return BROWSER_FIXTURE_PROJECT_CODE_PATTERN.test(projectCode)
}

export function isDisposableTestRequestArtifact(
  row: Record<string, unknown>,
): boolean {
  return isEvaluationRequestArtifact(row) || isBrowserValidationFixture(row)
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
