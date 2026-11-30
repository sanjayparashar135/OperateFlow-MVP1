import type { BadgeTone } from '../components/ui/badgeTone'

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

export function displayValue(value: unknown): string {
  if (value == null || value === '') return '—'
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value)
}
