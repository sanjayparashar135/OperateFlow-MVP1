import type {
  FlowAssessmentStatus,
  FlowExecutionStage,
  IntakeRequestStatus,
} from '../../generated/prisma/client.js'

/** Statuses that are no longer driven solely by flow aggregation. */
export const REQUEST_DECISION_STATUSES: IntakeRequestStatus[] = [
  'AWAITING_REQUESTER_APPROVAL',
  'REVISION_REQUESTED',
  'REASSESSMENT_IN_PROGRESS',
  'READY_FOR_DELIVERY_PLANNING',
  'ASSIGNED_FOR_DELIVERY',
  'DEVELOPMENT_IN_PROGRESS',
  'UNIT_TESTING_IN_PROGRESS',
  'READY_FOR_SIT',
  'SIT_IN_PROGRESS',
  'UAT_IN_PROGRESS',
  'PRODUCTION_DEPLOYED',
  'DELIVERY_COMPLETE',
  'WITHDRAWN',
]

/** Request statuses that belong to post-assignment delivery execution. */
export const DELIVERY_EXECUTION_STATUSES: IntakeRequestStatus[] = [
  'ASSIGNED_FOR_DELIVERY',
  'DEVELOPMENT_IN_PROGRESS',
  'UNIT_TESTING_IN_PROGRESS',
  'READY_FOR_SIT',
  'SIT_IN_PROGRESS',
  'UAT_IN_PROGRESS',
  'PRODUCTION_DEPLOYED',
  'DELIVERY_COMPLETE',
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

const EXECUTION_STAGE_RANK: Record<FlowExecutionStage, number> = {
  ASSIGNED_FOR_DELIVERY: 0,
  DEVELOPMENT_IN_PROGRESS: 1,
  UNIT_TESTING_IN_PROGRESS: 2,
  DEVELOPMENT_COMPLETE: 3,
  READY_FOR_SIT: 4,
  SIT_IN_PROGRESS: 5,
  SIT_COMPLETE: 6,
  UAT_IN_PROGRESS: 7,
  UAT_COMPLETE: 8,
  PRODUCTION_DEPLOYED: 9,
  DELIVERY_COMPLETE: 10,
}

export function isTerminalBusinessStatus(
  status: IntakeRequestStatus,
): boolean {
  return (
    status === 'WITHDRAWN' ||
    status === 'READY_FOR_DELIVERY_PLANNING' ||
    status === 'ASSIGNED_FOR_DELIVERY' ||
    status === 'DEVELOPMENT_IN_PROGRESS' ||
    status === 'UNIT_TESTING_IN_PROGRESS' ||
    status === 'READY_FOR_SIT' ||
    status === 'SIT_IN_PROGRESS' ||
    status === 'UAT_IN_PROGRESS' ||
    status === 'PRODUCTION_DEPLOYED' ||
    status === 'DELIVERY_COMPLETE'
  )
}

export function isDeliveryExecutionStatus(
  status: IntakeRequestStatus,
): boolean {
  return DELIVERY_EXECUTION_STATUSES.includes(status)
}

/**
 * Derive assessment-phase project status from flow statuses.
 * Preserves decision-phase and delivery-execution statuses
 * unless all flows are again fully estimated after reassessment.
 */
export function deriveProjectStatus(
  flowStatuses: FlowAssessmentStatus[],
  currentStatus?: IntakeRequestStatus | null,
): IntakeRequestStatus {
  if (currentStatus === 'WITHDRAWN') return 'WITHDRAWN'
  if (currentStatus && isDeliveryExecutionStatus(currentStatus)) {
    return currentStatus
  }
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

/** Map a per-flow execution stage onto the nearest request-level status. */
export function requestStatusForExecutionStage(
  stage: FlowExecutionStage,
): IntakeRequestStatus {
  switch (stage) {
    case 'ASSIGNED_FOR_DELIVERY':
      return 'ASSIGNED_FOR_DELIVERY'
    case 'DEVELOPMENT_IN_PROGRESS':
      return 'DEVELOPMENT_IN_PROGRESS'
    case 'UNIT_TESTING_IN_PROGRESS':
      return 'UNIT_TESTING_IN_PROGRESS'
    case 'DEVELOPMENT_COMPLETE':
    case 'READY_FOR_SIT':
      return 'READY_FOR_SIT'
    case 'SIT_IN_PROGRESS':
    case 'SIT_COMPLETE':
      return 'SIT_IN_PROGRESS'
    case 'UAT_IN_PROGRESS':
    case 'UAT_COMPLETE':
      return 'UAT_IN_PROGRESS'
    case 'PRODUCTION_DEPLOYED':
      return 'PRODUCTION_DEPLOYED'
    case 'DELIVERY_COMPLETE':
      return 'DELIVERY_COMPLETE'
    default:
      return 'ASSIGNED_FOR_DELIVERY'
  }
}

/**
 * Multi-flow roll-up: bottleneck (least advanced) ACTIVE stage wins.
 * Empty stages fall back to ASSIGNED_FOR_DELIVERY.
 */
export function deriveRequestStatusFromExecutionStages(
  stages: FlowExecutionStage[],
): IntakeRequestStatus {
  if (stages.length === 0) return 'ASSIGNED_FOR_DELIVERY'
  if (stages.every((s) => s === 'DELIVERY_COMPLETE')) {
    return 'DELIVERY_COMPLETE'
  }
  let minStage: FlowExecutionStage = stages[0]!
  let minRank = EXECUTION_STAGE_RANK[minStage]
  for (const stage of stages) {
    const rank = EXECUTION_STAGE_RANK[stage]
    if (rank < minRank) {
      minRank = rank
      minStage = stage
    }
  }
  return requestStatusForExecutionStage(minStage)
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

export function flowExecutionStageLabel(stage: FlowExecutionStage): string {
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

export function displayBlockedLabel(baseLabel: string): string {
  return `${baseLabel} (Blocked)`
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
    default:
      return status
  }
}

export function jiraStatusForFlow(status: FlowAssessmentStatus): string {
  return flowStatusLabel(status)
}

/** Preferred Jira status when an execution cycle exists. */
export function jiraStatusForExecution(
  stage: FlowExecutionStage,
  isBlocked = false,
): string {
  const base = flowExecutionStageLabel(stage)
  return isBlocked ? displayBlockedLabel(base) : base
}

export function jiraStatusForRequest(
  status: IntakeRequestStatus,
  flowStatus: FlowAssessmentStatus,
  options?: { executionStage?: FlowExecutionStage; isBlocked?: boolean },
): string {
  if (options?.executionStage) {
    return jiraStatusForExecution(
      options.executionStage,
      options.isBlocked === true,
    )
  }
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
    default:
      return jiraStatusForFlow(flowStatus)
  }
}

export function serviceNowStatusForRequest(
  status: IntakeRequestStatus,
  options?: { isBlocked?: boolean },
): string {
  let base: string
  switch (status) {
    case 'AWAITING_REQUESTER_APPROVAL':
      base = 'Awaiting Requester Approval'
      break
    case 'REVISION_REQUESTED':
      base = 'Revision Requested'
      break
    case 'REASSESSMENT_IN_PROGRESS':
      base = 'Reassessment in Progress'
      break
    case 'READY_FOR_DELIVERY_PLANNING':
      base = 'Ready for Delivery Planning'
      break
    case 'ASSIGNED_FOR_DELIVERY':
      base = 'Assigned for Delivery'
      break
    case 'DEVELOPMENT_IN_PROGRESS':
      base = 'Development in Progress'
      break
    case 'UNIT_TESTING_IN_PROGRESS':
      base = 'Unit Testing in Progress'
      break
    case 'READY_FOR_SIT':
      base = 'Ready for SIT'
      break
    case 'SIT_IN_PROGRESS':
      base = 'SIT in Progress'
      break
    case 'UAT_IN_PROGRESS':
      base = 'UAT in Progress'
      break
    case 'PRODUCTION_DEPLOYED':
      base = 'Production Deployed'
      break
    case 'DELIVERY_COMPLETE':
      base = 'Closed'
      break
    case 'WITHDRAWN':
      base = 'Cancelled'
      break
    default:
      base = 'Open'
  }
  if (options?.isBlocked && status !== 'WITHDRAWN' && status !== 'DELIVERY_COMPLETE') {
    return displayBlockedLabel(base)
  }
  return base
}

export function serviceNowStatusForExecution(
  stage: FlowExecutionStage,
  isBlocked = false,
): string {
  return serviceNowStatusForRequest(requestStatusForExecutionStage(stage), {
    isBlocked,
  })
}
