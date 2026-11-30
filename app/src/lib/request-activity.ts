export interface RequestActivityEvent {
  id: string
  label: string
  detail?: string
  actor?: string
  at: string
}

interface ActivityFlowInput {
  flowId: string
  flowKey: string
  name: string
  finalizedAt: string | null
  assessmentStartedAt?: string | null
  jiraIssueKey?: string | null
  jiraCreatedAt?: string | null
}

interface ActivityServiceNowInput {
  snowNumber: string
  createdAt?: string | null
}

/**
 * Builds Activity events from persisted lifecycle timestamps only.
 * Does not invent times, actors, or intermediate workflow steps.
 */
export function buildRequesterActivityEvents(input: {
  publicId: string
  submittedAt?: string | null
  requesterName?: string | null
  serviceNow?: ActivityServiceNowInput | null
  flows: ActivityFlowInput[]
}): RequestActivityEvent[] {
  const events: RequestActivityEvent[] = []

  if (input.submittedAt) {
    events.push({
      id: `submitted-${input.publicId}`,
      label: 'Request submitted',
      detail: input.publicId,
      actor: input.requesterName ?? undefined,
      at: input.submittedAt,
    })
  }

  if (input.serviceNow?.createdAt) {
    events.push({
      id: `sn-${input.serviceNow.snowNumber}`,
      label: 'ServiceNow record created',
      detail: input.serviceNow.snowNumber,
      at: input.serviceNow.createdAt,
    })
  }

  for (const flow of input.flows) {
    if (flow.jiraCreatedAt && flow.jiraIssueKey) {
      events.push({
        id: `jira-${flow.flowId}`,
        label: 'Jira record created',
        detail:
          input.flows.length > 1
            ? `${flow.jiraIssueKey} · ${flow.name}`
            : flow.jiraIssueKey,
        at: flow.jiraCreatedAt,
      })
    }

    if (flow.assessmentStartedAt) {
      events.push({
        id: `assessment-started-${flow.flowId}`,
        label: 'Assessment started',
        detail:
          input.flows.length > 1
            ? `${flow.flowKey} · ${flow.name}`
            : undefined,
        at: flow.assessmentStartedAt,
      })
    }

    if (flow.finalizedAt) {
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
  }

  return events.sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
  )
}
