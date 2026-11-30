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

export interface ServerHistoryEvent {
  id: string
  eventType: string
  detail?: string | null
  effortHours?: number | null
  estimationVersion?: number | null
  createdAt: string
  actor?: { name?: string | null } | null
  actorRole?: string | null
}

const SERVER_HISTORY_LABELS: Record<string, string> = {
  REQUEST_SUBMITTED: 'Request submitted',
  ASSESSMENT_STARTED: 'Assessment started',
  ASSESSMENT_FINALIZED: 'Architect estimate finalized',
  ESTIMATE_SUBMITTED_FOR_APPROVAL: 'Estimate submitted for approval',
  REQUESTER_APPROVED_ESTIMATE: 'Estimate approved',
  REQUESTER_REQUESTED_REVISION: 'Revision requested',
  ARCHITECT_REASSESSMENT_STARTED: 'Reassessment started',
  REVISED_ESTIMATE_FINALIZED: 'Revised estimate finalized',
  REQUESTER_WITHDREW_REQUEST: 'Request withdrawn',
  STAGING_RECORDS_CLOSED: 'Staging records closed',
}

function detailForServerEvent(event: ServerHistoryEvent): string | undefined {
  const parts: string[] = []
  if (event.estimationVersion != null) {
    parts.push(`Version ${event.estimationVersion}`)
  }
  if (event.effortHours != null) {
    parts.push(`${event.effortHours}h`)
  }
  if (event.detail?.trim()) {
    parts.push(event.detail.trim())
  }
  return parts.length > 0 ? parts.join(' · ') : undefined
}

/**
 * Maps persisted request history events from the server into Activity rows.
 */
export function mapServerHistoryEvents(
  history: ServerHistoryEvent[],
): RequestActivityEvent[] {
  return history
    .map((event) => ({
      id: event.id,
      label: SERVER_HISTORY_LABELS[event.eventType] ?? event.eventType,
      detail: detailForServerEvent(event),
      actor: event.actor?.name ?? undefined,
      at: event.createdAt,
    }))
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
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
  history?: ServerHistoryEvent[] | null
}): RequestActivityEvent[] {
  if (input.history && input.history.length > 0) {
    return mapServerHistoryEvents(input.history)
  }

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
        id: `finalized-${flow.flowId}`,
        label: 'Architect estimate finalized',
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
