export interface RequestActivityEvent {
  id: string
  label: string
  detail?: string
  at: string
}

interface ActivityFlowInput {
  flowId: string
  flowKey: string
  name: string
  finalizedAt: string | null
}

/**
 * Builds requester Activity events from persisted lifecycle timestamps only.
 * Does not invent times or fabricate intermediate workflow steps.
 */
export function buildRequesterActivityEvents(input: {
  publicId: string
  submittedAt?: string | null
  flows: ActivityFlowInput[]
}): RequestActivityEvent[] {
  const events: RequestActivityEvent[] = []

  if (input.submittedAt) {
    events.push({
      id: `submitted-${input.publicId}`,
      label: 'Request submitted',
      detail: input.publicId,
      at: input.submittedAt,
    })
  }

  for (const flow of input.flows) {
    if (!flow.finalizedAt) continue
    events.push({
      id: `approved-${flow.flowId}`,
      label: 'Effort approved',
      detail:
        input.flows.length > 1
          ? `${flow.flowKey} · ${flow.name}`
          : undefined,
      at: flow.finalizedAt,
    })
  }

  return events.sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
  )
}
