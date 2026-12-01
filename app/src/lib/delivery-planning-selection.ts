import type {
  PlanningContext,
  ResourceCandidate,
} from './delivery-api'

/** Resolve the authoritative recommended resource for UI default selection. */
export function resolveRecommendedResourceId(
  planning: Pick<
    PlanningContext,
    'candidates' | 'recommendation' | 'selection'
  >,
): string | null {
  const deterministicId =
    planning.selection.recommendedResourceId ??
    planning.candidates[0]?.resourceId ??
    null

  const status = planning.recommendation?.aiGenerationStatus
  const aiId = planning.recommendation?.recommendedResourceId
  const aiEligible =
    typeof aiId === 'string' &&
    planning.candidates.some((candidate) => candidate.resourceId === aiId)

  // Prefer a fresh GENERATED recommendation only while it remains eligible.
  // STALE / FAILED / GENERATING fall back to deterministic ranking.
  if (status === 'GENERATED' && aiEligible) {
    return aiId
  }

  return deterministicId
}

export function findCandidate(
  candidates: ResourceCandidate[],
  resourceId: string | null | undefined,
): ResourceCandidate | null {
  if (!resourceId) return null
  return candidates.find((candidate) => candidate.resourceId === resourceId) ?? null
}

/**
 * Decide whether an incoming planning refresh should replace the current selection.
 * Deliberate PM picks are preserved while still eligible.
 */
export function nextSelectedResourceId(input: {
  previousSelectedId: string | null
  recommendedId: string | null
  candidates: ResourceCandidate[]
  userPickedResource: boolean
  forceSelectRecommended?: boolean
}): string | null {
  const { recommendedId, candidates, userPickedResource, forceSelectRecommended } =
    input

  if (forceSelectRecommended) {
    return recommendedId
  }

  if (userPickedResource && input.previousSelectedId) {
    const stillEligible = candidates.some(
      (candidate) => candidate.resourceId === input.previousSelectedId,
    )
    if (stillEligible) return input.previousSelectedId
  }

  return recommendedId
}

/** Proposed completion must never fall back to a non-selected recommendation. */
export function resolveProposedCompletion(input: {
  previewCompletion: string | null | undefined
  selectedCandidate: ResourceCandidate | null
}): string | null {
  return (
    input.previewCompletion ??
    input.selectedCandidate?.proposedCompletionDate ??
    null
  )
}

export function isStaleAiGuidance(
  status: string | null | undefined,
): boolean {
  return status === 'STALE' || status === 'FAILED'
}
