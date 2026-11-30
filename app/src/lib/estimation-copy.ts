function technologyName(platform: string | null | undefined): string | null {
  if (platform === 'OIC') return 'Oracle Integration Cloud'
  if (platform === 'OMFT') return 'Oracle Managed File Transfer'
  return null
}

function requestTypeName(requestType: string | null | undefined): string | null {
  if (requestType === 'NEW') return 'new development'
  if (requestType === 'ENHANCEMENT') return 'enhancement'
  return null
}

function requestKind(
  platform: string | null | undefined,
  requestType: string | null | undefined,
): string {
  return [technologyName(platform), requestTypeName(requestType)]
    .filter(Boolean)
    .join(' ')
}

/** Requester-facing explanation of where a suggested effort comes from. */
export function describeSuggestedEffort(input: {
  platform: string | null | undefined
  requestType: string | null | undefined
  referenceCount: number
  suggestedHours: number
}): string {
  const kind = requestKind(input.platform, input.requestType)
  const basis =
    input.referenceCount === 1
      ? `a comparable ${kind} request`
      : `${input.referenceCount} comparable ${kind} requests`
  return `Based on ${basis} assessed and approved in the past, the suggested effort for your request is approximately ${input.suggestedHours} hours.`
}

/** Architect-facing one-line basis for the suggested estimate. */
export function describeSuggestionBasis(input: {
  platform: string | null | undefined
  requestType: string | null | undefined
  referenceCount: number
}): string {
  const kind = requestKind(input.platform, input.requestType)
  return input.referenceCount === 1
    ? `Suggested from 1 previously approved ${kind} request.`
    : `Suggested from ${input.referenceCount} previously approved ${kind} requests.`
}
