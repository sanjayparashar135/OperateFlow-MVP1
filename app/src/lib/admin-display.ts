import type { BadgeTone } from '../components/ui/badgeTone'

/** Shared display helpers for Administrator AI operations surfaces. */

export const AI_AGENT_OPTIONS = [
  {
    id: 'intelligent_intake',
    label: 'Intelligent Intake',
    legacy: false,
  },
  {
    id: 'intent_classification',
    label: 'Intent Classification',
    legacy: false,
  },
  {
    id: 'request_assessment',
    label: 'Request Assessment',
    legacy: false,
  },
  {
    id: 'delivery_planning',
    label: 'Delivery Planning',
    legacy: false,
  },
  {
    id: 'estimation_analysis',
    label: 'Estimation Analysis',
    legacy: true,
  },
] as const

export function agentLabel(agentId: string | null | undefined): string {
  if (!agentId) return '—'
  const normalized = agentId
    .replace(/Agent$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toLowerCase()
  const known = AI_AGENT_OPTIONS.find(
    (item) => item.id === agentId || item.id === normalized,
  )
  if (known) {
    return known.legacy ? `${known.label} (legacy)` : known.label
  }
  return normalized
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function isLegacyAgent(agentId: string | null | undefined): boolean {
  if (!agentId) return false
  return AI_AGENT_OPTIONS.some((item) => item.id === agentId && item.legacy)
}

const WORKFLOW_LABELS: Record<string, string> = {
  intelligent_intake_turn: 'Intelligent Intake',
  request_assessment: 'Request Assessment',
  delivery_planning: 'Delivery Planning',
  evaluation_intent_classification: 'Evaluation · Intent Classification',
  evaluation_request_assessment: 'Evaluation · Request Assessment',
  evaluation_delivery_planning: 'Evaluation · Delivery Planning',
  estimation_analysis: 'Estimation Analysis (legacy)',
  intent_classification: 'Intent Classification',
}

export function workflowLabel(workflowName: string | null | undefined): string {
  if (!workflowName) return '—'
  if (WORKFLOW_LABELS[workflowName]) return WORKFLOW_LABELS[workflowName]
  return agentLabel(workflowName)
}

export function formatCad(
  value: number | null | undefined,
  options?: { empty?: string; digits?: number },
): string {
  if (value == null || Number.isNaN(value)) return options?.empty ?? '—'
  const digits = options?.digits ?? 4
  return `CA$${value.toFixed(digits)}`
}

export function formatDurationMs(
  value: number | null | undefined,
  options?: { empty?: string },
): string {
  if (value == null || Number.isNaN(value)) return options?.empty ?? '—'
  if (value < 1000) return `${Math.round(value)} ms`
  if (value < 60_000) return `${(value / 1000).toFixed(2)} s`
  const minutes = Math.floor(value / 60_000)
  const seconds = ((value % 60_000) / 1000).toFixed(1)
  return `${minutes}m ${seconds}s`
}

export function formatCompactNumber(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toLocaleString()
}

export function aiStatusLabel(status: string | null | undefined): string {
  if (!status) return '—'
  switch (status.toUpperCase()) {
    case 'SUCCEEDED':
    case 'PASSED':
      return status.toUpperCase() === 'PASSED' ? 'Passed' : 'Succeeded'
    case 'FAILED':
      return 'Failed'
    case 'PARTIAL':
      return 'Partial'
    case 'RUNNING':
      return 'Running'
    case 'CANCELLED':
    case 'CANCELED':
      return 'Cancelled'
    case 'QUEUED':
      return 'Queued'
    default:
      return status
        .split(/[_\s]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join(' ')
  }
}

export function aiStatusTone(status: string | null | undefined): BadgeTone {
  const normalized = (status ?? '').toUpperCase()
  if (
    normalized === 'SUCCEEDED' ||
    normalized === 'PASSED' ||
    normalized === 'ACTIVE' ||
    normalized === 'PUBLISHED' ||
    normalized === 'HEALTHY' ||
    normalized === 'READY' ||
    normalized === 'OK'
  ) {
    return 'success'
  }
  if (normalized === 'FAILED' || normalized === 'INACTIVE' || normalized === 'DOWN') {
    return 'danger'
  }
  if (
    normalized === 'PARTIAL' ||
    normalized === 'RUNNING' ||
    normalized === 'QUEUED' ||
    normalized === 'INVESTIGATING' ||
    normalized === 'EVALUATING' ||
    normalized === 'WARNING'
  ) {
    return 'warning'
  }
  return 'neutral'
}

export function executionTypeLabel(value: string | null | undefined): string {
  switch ((value ?? 'BUSINESS').toUpperCase()) {
    case 'BUSINESS':
      return 'Business'
    case 'EVALUATION':
      return 'Evaluation'
    case 'CANDIDATE_TEST':
      return 'Candidate test'
    case 'DEBUG_REPLAY':
      return 'Debug replay'
    default:
      return value ?? 'Business'
  }
}

export function executionTypeTone(value: string | null | undefined): BadgeTone {
  const normalized = (value ?? 'BUSINESS').toUpperCase()
  if (normalized === 'BUSINESS') return 'primary'
  return 'warning'
}

export function versionStatusLabel(status: string | null | undefined): string {
  switch ((status ?? '').toUpperCase()) {
    case 'PUBLISHED':
      return 'Published'
    case 'DRAFT':
      return 'Candidate'
    case 'ARCHIVED':
      return 'Archived'
    default:
      return aiStatusLabel(status)
  }
}

export function versionStatusTone(status: string | null | undefined): BadgeTone {
  switch ((status ?? '').toUpperCase()) {
    case 'PUBLISHED':
      return 'success'
    case 'DRAFT':
      return 'primary'
    case 'ARCHIVED':
      return 'neutral'
    default:
      return 'neutral'
  }
}

export function feedbackStatusLabel(status: string | null | undefined): string {
  switch ((status ?? '').toUpperCase()) {
    case 'OPEN':
      return 'Identified'
    case 'INVESTIGATING':
      return 'Investigating'
    case 'EVALUATING':
      return 'Evaluating'
    case 'RESOLVED':
      return 'Implemented'
    case 'WONT_FIX':
    case 'WONTFIX':
      return 'Won’t fix'
    default:
      return aiStatusLabel(status)
  }
}

export function feedbackStatusTone(status: string | null | undefined): BadgeTone {
  switch ((status ?? '').toUpperCase()) {
    case 'OPEN':
      return 'warning'
    case 'INVESTIGATING':
    case 'EVALUATING':
      return 'primary'
    case 'RESOLVED':
      return 'success'
    case 'WONT_FIX':
    case 'WONTFIX':
      return 'neutral'
    default:
      return 'neutral'
  }
}

export function feedbackCategoryLabel(category: string | null | undefined): string {
  if (!category) return '—'
  return category
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function debugCaptureLabel(mode: string | null | undefined): string {
  switch ((mode ?? '').toLowerCase()) {
    case 'enabled':
      return 'Enabled'
    case 'disabled':
      return 'Disabled'
    default:
      return mode ?? '—'
  }
}

export function healthStateLabel(input: {
  configured?: boolean
  healthy?: boolean
  verified?: boolean
  unavailable?: boolean
}): string {
  if (input.unavailable) return 'Unavailable'
  if (input.healthy === false) return 'Unavailable'
  if (input.verified) return 'Verified'
  if (input.healthy) return 'Healthy'
  if (input.configured) return 'Configured'
  return 'Not configured'
}

export function healthStateTone(label: string): BadgeTone {
  switch (label) {
    case 'Verified':
    case 'Healthy':
      return 'success'
    case 'Configured':
      return 'primary'
    case 'Unavailable':
    case 'Not configured':
      return 'danger'
    default:
      return 'neutral'
  }
}
