/**
 * Markers for disposable automated browser / validation fixtures.
 *
 * Prefer explicit provenance (projectCode prefixes written by validation scripts)
 * over title heuristics. Evaluation drafts use isEvaluation / OF-EVAL-*.
 */

/**
 * Browser validation scripts own these projectCode patterns:
 * - PRJ-B10-A / PRJ-B10-B / PRJ-B10-C (build10-browser-validation.mjs)
 * - PRJ-B10R1-* (build10-r1-dialog-focus.mjs)
 * - PRJ-B11-* (build11 browser validation scripts)
 *
 * Do not match broader PRJ-B10-* values used by isolated Vitest fixtures
 * (e.g. PRJ-B10-ApproveA), which clean themselves up after the suite.
 */
const BROWSER_FIXTURE_PROJECT_CODE_PATTERN =
  /^(PRJ-B10-[A-Z]$|PRJ-B10R1-|PRJ-B11-)/

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

export function isEvaluationRequest(row: {
  isEvaluation?: boolean | null
  publicId?: string | null
}): boolean {
  if (row.isEvaluation === true) return true
  return Boolean(row.publicId?.startsWith('OF-EVAL-'))
}

/** Isolated browser validation fixtures created by scripts/build10-*.mjs and Build 11 scripts. */
export function isBrowserValidationFixture(projectValues: unknown): boolean {
  const values = asRecord(projectValues)
  const projectCode =
    typeof values.projectCode === 'string' ? values.projectCode.trim() : ''
  return BROWSER_FIXTURE_PROJECT_CODE_PATTERN.test(projectCode)
}

export function isNonBusinessRequestArtifact(row: {
  isEvaluation?: boolean | null
  publicId?: string | null
  projectValues?: unknown
}): boolean {
  return (
    isEvaluationRequest(row) ||
    isBrowserValidationFixture(row.projectValues)
  )
}
