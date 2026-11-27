import { X } from 'lucide-react'
import { Badge } from '../ui/Badge'
import { SecondaryButton } from '../ui/Field'
import { displayValue } from '../../lib/status'

export type IntegrationKind = 'servicenow' | 'jira'

interface IntegrationRecordDrawerProps {
  open: boolean
  kind: IntegrationKind
  loading: boolean
  error: string | null
  label: string | null
  record: Record<string, unknown> | null
  onClose: () => void
}

function Field({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
        {label}
      </dt>
      <dd className="mt-1 whitespace-pre-wrap text-sm text-of-ink">
        {displayValue(value)}
      </dd>
    </div>
  )
}

export function IntegrationRecordDrawer({
  open,
  kind,
  loading,
  error,
  label,
  record,
  onClose,
}: IntegrationRecordDrawerProps) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30">
      <button
        type="button"
        className="h-full flex-1 cursor-default"
        aria-label="Close drawer"
        onClick={onClose}
      />
      <aside className="flex h-full w-full max-w-lg flex-col border-l border-of-border bg-of-surface shadow-of-panel">
        <div className="flex items-start justify-between gap-3 border-b border-of-border px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-of-ink">
              {kind === 'servicenow' ? 'ServiceNow record' : 'Jira record'}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Badge tone="warning">Simulated integration</Badge>
              {record?.snowNumber || record?.issueKey ? (
                <Badge tone="primary">
                  {String(record.snowNumber ?? record.issueKey)}
                </Badge>
              ) : null}
            </div>
            {label ? (
              <p className="mt-2 text-xs text-of-ink-muted">{label}</p>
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
            <p className="text-sm text-rose-700" role="alert">
              {error}
            </p>
          ) : null}
          {record ? (
            <dl className="space-y-4">
              {Object.entries(record)
                .filter(([key]) => !['request', 'jiraIssues', 'serviceNow', 'flow', 'assessment'].includes(key))
                .map(([key, value]) => (
                  <Field key={key} label={key} value={value} />
                ))}
            </dl>
          ) : null}
        </div>
      </aside>
    </div>
  )
}
