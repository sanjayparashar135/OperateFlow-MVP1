import type { BadgeTone } from '../components/ui/badgeTone'

const DELIVERY_APPROVED_STATUSES = new Set([
  'READY_FOR_DELIVERY_PLANNING',
  'ASSIGNED_FOR_DELIVERY',
  'DEVELOPMENT_IN_PROGRESS',
  'UNIT_TESTING_IN_PROGRESS',
  'READY_FOR_SIT',
  'SIT_IN_PROGRESS',
  'UAT_IN_PROGRESS',
  'PRODUCTION_DEPLOYED',
  'DELIVERY_COMPLETE',
])

export function isRequesterApprovedStatus(status: string): boolean {
  return DELIVERY_APPROVED_STATUSES.has(status)
}

export function projectStatusLabel(status: string): string {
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
    case 'ASSIGNED_FOR_DELIVERY':
      return 'Assigned for Delivery'
    case 'DEVELOPMENT_IN_PROGRESS':
      return 'Development in Progress'
    case 'UNIT_TESTING_IN_PROGRESS':
      return 'Unit Testing in Progress'
    case 'READY_FOR_SIT':
      return 'Ready for SIT'
    case 'SIT_IN_PROGRESS':
      return 'SIT in Progress'
    case 'UAT_IN_PROGRESS':
      return 'UAT in Progress'
    case 'PRODUCTION_DEPLOYED':
      return 'Production Deployed'
    case 'DELIVERY_COMPLETE':
      return 'Delivery Complete'
    case 'WITHDRAWN':
      return 'Withdrawn'
    case 'ESTIMATION_COMPLETE':
      return 'Awaiting Requester Approval'
    default:
      return status
  }
}

export function projectStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'DRAFT':
      return 'neutral'
    case 'SUBMITTED':
      return 'primary'
    case 'ASSESSMENT_IN_PROGRESS':
      return 'ai'
    case 'PARTIALLY_ESTIMATED':
      return 'warning'
    case 'AWAITING_REQUESTER_APPROVAL':
      return 'warning'
    case 'REVISION_REQUESTED':
      return 'warning'
    case 'REASSESSMENT_IN_PROGRESS':
      return 'ai'
    case 'READY_FOR_DELIVERY_PLANNING':
      return 'success'
    case 'ASSIGNED_FOR_DELIVERY':
      return 'success'
    case 'DEVELOPMENT_IN_PROGRESS':
    case 'UNIT_TESTING_IN_PROGRESS':
      return 'primary'
    case 'READY_FOR_SIT':
    case 'SIT_IN_PROGRESS':
    case 'UAT_IN_PROGRESS':
      return 'ai'
    case 'PRODUCTION_DEPLOYED':
      return 'success'
    case 'DELIVERY_COMPLETE':
      return 'success'
    case 'WITHDRAWN':
      return 'danger'
    case 'ESTIMATION_COMPLETE':
      return 'warning'
    default:
      return 'neutral'
  }
}

export function flowStatusLabel(status: string): string {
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

export function flowStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'PENDING_ASSESSMENT':
      return 'neutral'
    case 'ASSESSMENT_IN_PROGRESS':
      return 'ai'
    case 'ESTIMATED':
      return 'success'
    default:
      return 'neutral'
  }
}

export function flowExecutionStageLabel(stage: string): string {
  switch (stage) {
    case 'ASSIGNED_FOR_DELIVERY':
      return 'Assigned for Delivery'
    case 'DEVELOPMENT_IN_PROGRESS':
      return 'Development in Progress'
    case 'UNIT_TESTING_IN_PROGRESS':
      return 'Unit Testing in Progress'
    case 'DEVELOPMENT_COMPLETE':
      return 'Development Complete'
    case 'READY_FOR_SIT':
      return 'Ready for SIT'
    case 'SIT_IN_PROGRESS':
      return 'SIT in Progress'
    case 'SIT_COMPLETE':
      return 'SIT Complete'
    case 'UAT_IN_PROGRESS':
      return 'UAT in Progress'
    case 'UAT_COMPLETE':
      return 'UAT Complete'
    case 'PRODUCTION_DEPLOYED':
      return 'Production Deployed'
    case 'DELIVERY_COMPLETE':
      return 'Delivery Complete'
    default:
      return stage
  }
}

export function flowExecutionStageTone(stage: string): BadgeTone {
  switch (stage) {
    case 'DELIVERY_COMPLETE':
    case 'PRODUCTION_DEPLOYED':
      return 'success'
    case 'DEVELOPMENT_IN_PROGRESS':
    case 'UNIT_TESTING_IN_PROGRESS':
    case 'SIT_IN_PROGRESS':
    case 'UAT_IN_PROGRESS':
      return 'primary'
    case 'READY_FOR_SIT':
    case 'SIT_COMPLETE':
    case 'UAT_COMPLETE':
      return 'ai'
    default:
      return 'neutral'
  }
}

/** Business-facing blocked overlay while retaining underlying stage. */
export function displayExecutionStatusLabel(
  stage: string | null | undefined,
  isBlocked: boolean,
  requestStatus?: string | null,
): string {
  const base = stage
    ? flowExecutionStageLabel(stage)
    : requestStatus
      ? projectStatusLabel(requestStatus)
      : '—'
  if (!isBlocked) return base
  if (stage === 'DEVELOPMENT_IN_PROGRESS') return 'Development Blocked'
  if (stage === 'UNIT_TESTING_IN_PROGRESS') return 'Unit Testing Blocked'
  if (
    stage === 'SIT_IN_PROGRESS' ||
    stage === 'UAT_IN_PROGRESS' ||
    stage === 'UAT_COMPLETE' ||
    stage === 'READY_FOR_SIT' ||
    stage === 'SIT_COMPLETE' ||
    stage === 'PRODUCTION_DEPLOYED'
  ) {
    return 'Technical Assistance Required'
  }
  return `${base} (Blocked)`
}

/** Who needs to act next on an escalation. */
export function escalationStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'OPEN':
    case 'AWAITING_LEAD_RESPONSE':
      return 'Awaiting Development Lead'
    case 'AWAITING_DEVELOPER_VERIFICATION':
      return 'Awaiting Developer Resolution'
    case 'AWAITING_OPS_VERIFICATION':
      return 'Awaiting Operations Verification'
    case 'RESOLVED':
      return 'Resolution Accepted'
    default:
      return status?.trim() ? status : '—'
  }
}

export function displayValue(value: unknown): string {
  if (value == null || value === '') return '—'
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value)
}
