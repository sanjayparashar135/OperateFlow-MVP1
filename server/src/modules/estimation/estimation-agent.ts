/**
 * Legacy EstimationAnalysisAgent module.
 * Build 9 moves runtime qualitative assessment to RequestAssessmentAgent
 * (`assessment-agent.ts`). This file preserves legacy exports for tests and
 * historical prompt version identifiers.
 */
export { ESTIMATION_PROMPT_VERSION } from './assessment-agent.js'
export {
  runRequestAssessmentAgent,
  validateRequestAssessmentOutput,
  joinBulletLines,
} from './assessment-agent.js'

import type { EstimationAgentResult } from './assessment-schema.js'
import type { HistoricalJiraRecord } from './historical.js'
import { sumBreakdown } from './categories.js'

/** Legacy validator retained for historical estimation unit tests. */
export function validateEstimationAgentOutput(
  parsed: EstimationAgentResult,
  historicalRecords: HistoricalJiraRecord[],
):
  | { ok: true; result: EstimationAgentResult; total: number }
  | { ok: false; errors: string[] } {
  const errors: string[] = []
  const allowed = new Set(historicalRecords.map((r) => r.issueKey))

  for (const key of parsed.supportingJiraKeys) {
    if (!allowed.has(key)) {
      errors.push(`Invented or unknown Jira reference: ${key}`)
    }
  }

  const hours = parsed.suggestedHours
  for (const [key, value] of Object.entries(hours)) {
    if (!Number.isFinite(value) || value < 0) {
      errors.push(`Invalid hours for ${key}`)
    }
  }

  if (!parsed.rationale.trim()) {
    errors.push('Rationale is required')
  }

  if (errors.length > 0) return { ok: false, errors }

  const uniqueKeys = [...new Set(parsed.supportingJiraKeys)].filter((key) =>
    allowed.has(key),
  )

  return {
    ok: true,
    result: {
      ...parsed,
      supportingJiraKeys: uniqueKeys,
    },
    total: sumBreakdown(hours),
  }
}
