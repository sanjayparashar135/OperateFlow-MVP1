import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { Badge } from '../ui/Badge'
import { SecondaryButton } from '../ui/Field'
import {
  formatRequestType,
  formatTechnology,
} from '../../lib/intake-display'
import { displayValue } from '../../lib/status'
import { formatDisplayDate } from '../../lib/format'

export type IntegrationKind = 'servicenow' | 'jira'

interface IntegrationRecordDrawerProps {
  open: boolean
  kind: IntegrationKind
  loading: boolean
  error: string | null
  label: string | null
  simulated: boolean
  record: Record<string, unknown> | null
  onClose: () => void
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function Field({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div>
      <dt className="text-xs font-medium text-of-ink-muted">{label}</dt>
      <dd className="mt-1 text-sm text-of-ink">{children}</dd>
    </div>
  )
}

function formatDateTime(value: unknown): string {
  if (typeof value !== 'string' || !value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

function formatGoLive(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return '—'
  if (value === '__UNKNOWN__') return 'TBD'
  // Prefer calendar formatting for ISO dates (YYYY-MM-DD)
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return formatDisplayDate(value.slice(0, 10))
  }
  return value
}

export function IntegrationRecordDrawer({
  open,
  kind,
  loading,
  error,
  label,
  simulated,
  record,
  onClose,
}: IntegrationRecordDrawerProps) {
  if (!open) return null

  const request = asRecord(record?.request)
  const flow = asRecord(record?.flow)
  const serviceNow = asRecord(record?.serviceNow)
  const ticketId =
    kind === 'servicenow'
      ? String(record?.snowNumber ?? '—')
      : String(record?.issueKey ?? '—')
  const title =
    kind === 'servicenow'
      ? String(record?.shortDescription ?? record?.projectName ?? 'Untitled')
      : String(record?.summary ?? 'Untitled')
  const status = String(record?.status ?? '—')
  const requirements =
    kind === 'servicenow'
      ? String(record?.detailedDescription ?? '').trim()
      : String(record?.requirementDescription ?? '').trim()
  const technology =
    kind === 'jira'
      ? formatTechnology(String(record?.platform ?? ''))
      : null
  const requestType =
    kind === 'jira'
      ? formatRequestType(String(record?.requestType ?? ''))
      : null
  const approvedEffort =
    kind === 'jira' && record?.estimatedEffortHours != null
      ? `${displayValue(record.estimatedEffortHours)} hours`
      : null
  const linkedRequestId =
    typeof request?.id === 'string' ? request.id : null
  const linkedPublicId =
    typeof request?.publicId === 'string' ? request.publicId : null
  const projectValues = asRecord(request?.projectValues)
  const projectCode = displayValue(
    projectValues?.projectCode ??
      (kind === 'servicenow' ? record?.projectName : null),
  )

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30">
      <button
        type="button"
        className="h-full flex-1 cursor-default"
        aria-label="Close drawer"
        onClick={onClose}
      />
      <aside
        className="flex h-full w-full max-w-lg flex-col border-l border-of-border bg-of-surface shadow-of-panel"
        role="dialog"
        aria-modal="true"
        aria-label={kind === 'servicenow' ? 'ServiceNow record' : 'Jira record'}
      >
        <div className="flex items-start justify-between gap-3 border-b border-of-border px-5 py-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-of-ink">
              {kind === 'servicenow' ? 'ServiceNow record' : 'Jira record'}
            </p>
            <p className="of-mono-id mt-2 text-base font-semibold text-of-primary">
              {ticketId}
            </p>
            <p className="mt-1 text-sm leading-snug text-of-ink">{title}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Badge tone="primary">{status}</Badge>
              {simulated ? (
                <Badge tone="warning">Simulated integration</Badge>
              ) : null}
            </div>
            {label ? (
              <p className="mt-2 text-xs leading-relaxed text-of-ink-muted">
                {label}
              </p>
            ) : null}
          </div>
          <SecondaryButton type="button" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </SecondaryButton>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <p className="text-sm text-of-ink-muted">Loading record…</p>
          ) : null}
          {error ? (
            <p className="text-sm text-of-danger" role="alert">
              {error}
            </p>
          ) : null}
          {record && !loading ? (
            <dl className="space-y-4">
              <Field label="Linked request">
                {linkedRequestId && linkedPublicId ? (
                  <Link
                    to={`/requests/${linkedRequestId}`}
                    className="font-medium text-of-primary hover:underline"
                    onClick={onClose}
                  >
                    {linkedPublicId}
                  </Link>
                ) : (
                  '—'
                )}
              </Field>

              {kind === 'jira' && flow ? (
                <Field label="Integration flow">
                  {String(flow.name ?? flow.flowKey ?? '—')}
                  {typeof flow.assessmentStatus === 'string' ? (
                    <span className="mt-1 block text-xs text-of-ink-muted">
                      {flow.assessmentStatus.replaceAll('_', ' ').toLowerCase()}
                    </span>
                  ) : null}
                </Field>
              ) : null}

              {kind === 'jira' && serviceNow ? (
                <Field label="Linked ServiceNow">
                  <span className="of-mono-id">
                    {String(serviceNow.snowNumber ?? '—')}
                  </span>
                </Field>
              ) : null}

              {requirements ? (
                <Field label="Business requirements">
                  <div className="of-readonly">{requirements}</div>
                </Field>
              ) : null}

              {technology ? (
                <Field label="Technology">{technology}</Field>
              ) : null}
              {requestType ? (
                <Field label="Request type">{requestType}</Field>
              ) : null}
              {projectCode !== '—' ? (
                <Field label="Project code">{projectCode}</Field>
              ) : null}
              {kind === 'servicenow' ? (
                <Field label="Requester">
                  {displayValue(record.requesterName)}
                </Field>
              ) : null}
              {approvedEffort ? (
                <Field label="Approved effort">{approvedEffort}</Field>
              ) : null}

              {(() => {
                const goLive =
                  projectValues?.expectedGoLiveDate ?? record.expectedGoLiveDate
                if (goLive == null || goLive === '') return null
                return (
                  <Field label="Target go-live">{formatGoLive(goLive)}</Field>
                )
              })()}

              <Field label="Last updated">
                {formatDateTime(record.updatedAt)}
              </Field>
            </dl>
          ) : null}
        </div>
      </aside>
    </div>
  )
}
