import type {
  FlowAssessmentStatus,
  IntakeRequestStatus,
} from '../../generated/prisma/client.js'

export function deriveProjectStatus(
  flowStatuses: FlowAssessmentStatus[],
): IntakeRequestStatus {
  if (flowStatuses.length === 0) return 'SUBMITTED'

  const estimated = flowStatuses.filter((s) => s === 'ESTIMATED').length
  const inProgress = flowStatuses.filter(
    (s) => s === 'ASSESSMENT_IN_PROGRESS',
  ).length

  if (estimated === flowStatuses.length) return 'ESTIMATION_COMPLETE'
  if (estimated > 0) return 'PARTIALLY_ESTIMATED'
  if (inProgress > 0) return 'ASSESSMENT_IN_PROGRESS'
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
    case 'ESTIMATION_COMPLETE':
      return 'Estimation Complete'
    default:
      return status
  }
}

export function jiraStatusForFlow(
  status: FlowAssessmentStatus,
): string {
  return flowStatusLabel(status)
}
