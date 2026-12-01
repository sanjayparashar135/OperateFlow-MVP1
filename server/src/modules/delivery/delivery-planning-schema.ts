import { z } from 'zod'

export const deliveryPlanningAgentSchema = z.object({
  recommendedResourceId: z.string().min(1),
  recommendationExplanation: z.string().min(1),
  considerations: z.array(z.string()).min(1).max(3),
  risksOrDependencies: z.array(z.string()).max(3),
})

export type DeliveryPlanningAgentResult = z.infer<
  typeof deliveryPlanningAgentSchema
>

export function validateDeliveryPlanningOutput(
  parsed: DeliveryPlanningAgentResult,
  eligibleCandidateIds: string[],
):
  | { ok: true; result: DeliveryPlanningAgentResult }
  | { ok: false; errors: string[] } {
  const errors: string[] = []
  const eligible = new Set(eligibleCandidateIds)

  if (!eligible.has(parsed.recommendedResourceId)) {
    errors.push(
      'recommendedResourceId must be one of the provided eligible candidate ids',
    )
  }

  const clean = (items: string[], max: number) =>
    items.map((item) => item.trim()).filter(Boolean).slice(0, max)

  const considerations = clean(parsed.considerations, 3)
  if (considerations.length < 1) {
    errors.push('considerations must include 1-3 non-empty items')
  }

  const risksOrDependencies = clean(parsed.risksOrDependencies, 3)

  if (!parsed.recommendationExplanation.trim()) {
    errors.push('recommendationExplanation is required')
  }

  if (errors.length > 0) return { ok: false, errors }

  return {
    ok: true,
    result: {
      recommendedResourceId: parsed.recommendedResourceId,
      recommendationExplanation: parsed.recommendationExplanation.trim(),
      considerations,
      risksOrDependencies,
    },
  }
}
