import type {
  FlowAssessmentStatus,
  IntakeRequestStatus,
} from '../../generated/prisma/client.js'

/** Statuses that are no longer driven solely by flow aggregation. */
export const REQUEST_DECISION_STATUSES: IntakeRequestStatus[] = [
  'AWAITING_REQUESTER_APPROVAL',
  'REVISION_REQUESTED',
  'REASSESSMENT_IN_PROGRESS',
  'READY_FOR_DELIVERY_PLANNING',
  'WITHDRAWN',
]

export const WITHDRAWABLE_STATUSES: IntakeRequestStatus[] = [
  'SUBMITTED',
  'ASSESSMENT_IN_PROGRESS',
  'PARTIALLY_ESTIMATED',
  'AWAITING_REQUESTER_APPROVAL',
  'REVISION_REQUESTED',
  'REASSESSMENT_IN_PROGRESS',
]

export const APPROVAL_ELIGIBLE_STATUSES: IntakeRequestStatus[] = [
  'AWAITING_REQUESTER_APPROVAL',
]

export function isTerminalBusinessStatus(
  status: IntakeRequestStatus,
): boolean {
  return (
    status === 'WITHDRAWN' || status === 'READY_FOR_DELIVERY_PLANNING'
  )
}

/**
 * Derive assessment-phase project status from flow statuses.
 * Preserves decision-phase statuses (approval / revision / withdrawn)
 * unless all flows are again fully estimated after reassessment.
 */
export function deriveProjectStatus(
  flowStatuses: FlowAssessmentStatus[],
  currentStatus?: IntakeRequestStatus | null,
): IntakeRequestStatus {
  if (currentStatus === 'WITHDRAWN') return 'WITHDRAWN'
  if (currentStatus === 'READY_FOR_DELIVERY_PLANNING') {
    return 'READY_FOR_DELIVERY_PLANNING'
  }

  if (flowStatuses.length === 0) return 'SUBMITTED'

  const estimated = flowStatuses.filter((s) => s === 'ESTIMATED').length
  const inProgress = flowStatuses.filter(
    (s) => s === 'ASSESSMENT_IN_PROGRESS',
  ).length

  if (estimated === flowStatuses.length) {
    if (currentStatus === 'REVISION_REQUESTED') {
      return 'REVISION_REQUESTED'
    }
    return 'AWAITING_REQUESTER_APPROVAL'
  }

  if (estimated > 0) {
    if (
      currentStatus === 'REVISION_REQUESTED' ||
      currentStatus === 'REASSESSMENT_IN_PROGRESS'
    ) {
      return 'REASSESSMENT_IN_PROGRESS'
    }
    return 'PARTIALLY_ESTIMATED'
  }

  if (inProgress > 0) {
    if (
      currentStatus === 'REVISION_REQUESTED' ||
      currentStatus === 'REASSESSMENT_IN_PROGRESS'
    ) {
      return 'REASSESSMENT_IN_PROGRESS'
    }
    return 'ASSESSMENT_IN_PROGRESS'
  }

  if (
    currentStatus === 'REVISION_REQUESTED' ||
    currentStatus === 'REASSESSMENT_IN_PROGRESS'
  ) {
    return currentStatus
  }

  return 'SUBMITTED'
}

export function flowStatusLabel(status: FlowAssessmentStatus): string {
  switch (status) {
    case 'PENDING_ASSESSMENT':
      return 'Pending Assessment'
    case 'ASSESSMENT_IN_PROGRESS':
      return 'Assessment in Progress'
    case 'ESTIMATED':
      return 'Estimated'
    default:
      return status
  }
}

export function projectStatusLabel(status: IntakeRequestStatus): string {
  switch (status) {
    case 'DRAFT':
      return 'Draft'
    case 'SUBMITTED':
      return 'Submitted'
    case 'ASSESSMENT_IN_PROGRESS':
      return 'Assessment in Progress'
    case 'PARTIALLY_ESTIMATED':
      return 'Partially Estimated'
    case 'AWAITING_REQUESTER_APPROVAL':
      return 'Awaiting Requester Approval'
    case 'REVISION_REQUESTED':
      return 'Revision Requested'
    case 'REASSESSMENT_IN_PROGRESS':
      return 'Reassessment in Progress'
    case 'READY_FOR_DELIVERY_PLANNING':
      return 'Ready for Delivery Planning'
    case 'WITHDRAWN':
      return 'Withdrawn'
    default:
      return status
  }
}

export function jiraStatusForFlow(status: FlowAssessmentStatus): string {
  return flowStatusLabel(status)
}

export function jiraStatusForRequest(
  status: IntakeRequestStatus,
  flowStatus: FlowAssessmentStatus,
): string {
  switch (status) {
    case 'AWAITING_REQUESTER_APPROVAL':
      return 'Awaiting Requester Approval'
    case 'REVISION_REQUESTED':
      return 'Revision Requested'
    case 'REASSESSMENT_IN_PROGRESS':
      return flowStatus === 'ESTIMATED'
        ? 'Estimated'
        : 'Reassessment in Progress'
    case 'READY_FOR_DELIVERY_PLANNING':
      return 'Ready for Delivery Planning'
    case 'WITHDRAWN':
      return 'Withdrawn'
    default:
      return jiraStatusForFlow(flowStatus)
  }
}

export function serviceNowStatusForRequest(
  status: IntakeRequestStatus,
): string {
  switch (status) {
    case 'AWAITING_REQUESTER_APPROVAL':
      return 'Awaiting Requester Approval'
    case 'REVISION_REQUESTED':
      return 'Revision Requested'
    case 'REASSESSMENT_IN_PROGRESS':
      return 'Reassessment in Progress'
    case 'READY_FOR_DELIVERY_PLANNING':
      return 'Ready for Delivery Planning'
    case 'WITHDRAWN':
      return 'Cancelled'
    default:
      return 'Open'
  }
}
