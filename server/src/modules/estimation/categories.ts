/** Standard five-category estimation breakdown (hours). */
export const ESTIMATION_CATEGORIES = [
  {
    key: 'discovery',
    label: 'Discovery, Design & Analysis',
  },
  {
    key: 'development',
    label: 'Development, Documentation & Unit Testing',
  },
  {
    key: 'sit',
    label: 'SIT Deployment & Testing',
  },
  {
    key: 'uat',
    label: 'UAT Deployment & Testing',
  },
  {
    key: 'production',
    label: 'Production Deployment & Hypercare',
  },
] as const

export type EstimationCategoryKey = (typeof ESTIMATION_CATEGORIES)[number]['key']

export interface EstimationBreakdown {
  discovery: number
  development: number
  sit: number
  uat: number
  production: number
}

export function emptyBreakdown(): EstimationBreakdown {
  return {
    discovery: 0,
    development: 0,
    sit: 0,
    uat: 0,
    production: 0,
  }
}

export function sumBreakdown(breakdown: EstimationBreakdown): number {
  return (
    breakdown.discovery +
    breakdown.development +
    breakdown.sit +
    breakdown.uat +
    breakdown.production
  )
}

export function validateBreakdownHours(
  input: Partial<Record<EstimationCategoryKey, unknown>>,
  options: { requireAll: boolean },
): { ok: true; breakdown: EstimationBreakdown } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const result = emptyBreakdown()

  for (const category of ESTIMATION_CATEGORIES) {
    const raw = input[category.key]
    if (raw === undefined || raw === null || raw === '') {
      if (options.requireAll) {
        errors.push(`${category.label} hours are required`)
      }
      continue
    }
    const value = typeof raw === 'number' ? raw : Number(raw)
    if (!Number.isFinite(value) || value < 0) {
      errors.push(`${category.label} must be a non-negative number`)
      continue
    }
    result[category.key] = value
  }

  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, breakdown: result }
}

export function breakdownFromAssessment(assessment: {
  discoveryHours: number | null
  developmentHours: number | null
  sitHours: number | null
  uatHours: number | null
  productionHours: number | null
}): EstimationBreakdown | null {
  if (
    assessment.discoveryHours == null ||
    assessment.developmentHours == null ||
    assessment.sitHours == null ||
    assessment.uatHours == null ||
    assessment.productionHours == null
  ) {
    return null
  }
  return {
    discovery: assessment.discoveryHours,
    development: assessment.developmentHours,
    sit: assessment.sitHours,
    uat: assessment.uatHours,
    production: assessment.productionHours,
  }
}

export function aiBreakdownFromAssessment(assessment: {
  aiSuggestedDiscovery: number | null
  aiSuggestedDevelopment: number | null
  aiSuggestedSit: number | null
  aiSuggestedUat: number | null
  aiSuggestedProduction: number | null
}): EstimationBreakdown | null {
  if (
    assessment.aiSuggestedDiscovery == null ||
    assessment.aiSuggestedDevelopment == null ||
    assessment.aiSuggestedSit == null ||
    assessment.aiSuggestedUat == null ||
    assessment.aiSuggestedProduction == null
  ) {
    return null
  }
  return {
    discovery: assessment.aiSuggestedDiscovery,
    development: assessment.aiSuggestedDevelopment,
    sit: assessment.aiSuggestedSit,
    uat: assessment.aiSuggestedUat,
    production: assessment.aiSuggestedProduction,
  }
}
