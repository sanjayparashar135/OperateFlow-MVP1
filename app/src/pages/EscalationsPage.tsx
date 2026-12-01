import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { AlertTriangle, Inbox } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { EmptyState } from '../components/ui/EmptyState'
import {
  FieldLabel,
  PrimaryButton,
  TextTextarea,
} from '../components/ui/Field'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { useAuth } from '../context/AuthContext'
import { ApiError } from '../lib/api'
import {
  fetchEscalation,
  fetchLeadEscalations,
  sendEscalationGuidance,
  type LeadEscalationItem,
} from '../lib/delivery-api'
import { formatTechnology } from '../lib/intake-display'
import {
  displayExecutionStatusLabel,
  escalationStatusLabel,
  flowExecutionStageLabel,
} from '../lib/status'

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function stringField(obj: Record<string, unknown> | null, key: string): string {
  const value = obj?.[key]
  return typeof value === 'string' ? value : ''
}

export function EscalationsPage() {
  const { escalationId } = useParams()
  const { permissions, user } = useAuth()
  const [items, setItems] = useState<LeadEscalationItem[]>([])
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [guidance, setGuidance] = useState('')
  const [busy, setBusy] = useState(false)

  const allowed =
    Boolean(permissions?.canHandleEscalations) &&
    user?.role === 'DEVELOPMENT_LEAD'

  const loadList = useCallback(async () => {
    const data = await fetchLeadEscalations()
    setItems(data.items)
  }, [])

  const loadDetail = useCallback(async (id: string) => {
    const data = await fetchEscalation(id)
    setSelected(data.escalation)
  }, [])

  useEffect(() => {
    if (!allowed) return
    let cancelled = false
    setLoading(true)
    void loadList()
      .then(() => {
        if (!cancelled) setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Unable to load escalations',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [allowed, loadList])

  useEffect(() => {
    if (!allowed || !escalationId) {
      setSelected(null)
      return
    }
    void loadDetail(escalationId).catch((err) =>
      setError(
        err instanceof ApiError ? err.message : 'Unable to load escalation',
      ),
    )
  }, [allowed, escalationId, loadDetail])

  const grouped = useMemo(() => {
    const open = items.filter((i) =>
      ['OPEN', 'AWAITING_LEAD_RESPONSE'].includes(i.status),
    )
    const awaitingDev = items.filter(
      (i) => i.status === 'AWAITING_DEVELOPER_VERIFICATION',
    )
    const awaitingOps = items.filter(
      (i) => i.status === 'AWAITING_OPS_VERIFICATION',
    )
    const resolved = items.filter((i) => i.status === 'RESOLVED').slice(0, 8)
    return { open, awaitingDev, awaitingOps, resolved }
  }, [items])

  if (!allowed) {
    return <Navigate to="/dashboard" replace />
  }

  const events = asArray(selected?.events)
  const aiCommunications = asArray(selected?.aiCommunications)
  const latestTechnical = (() => {
    for (let i = aiCommunications.length - 1; i >= 0; i -= 1) {
      const item = asRecord(aiCommunications[i])
      const summary = stringField(item, 'technicalSummary')
      if (summary) return summary
    }
    return ''
  })()
  const latestDetails = (() => {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = asRecord(events[i])
      if (!event) continue
      const kind = stringField(event, 'kind')
      if (
        [
          'BLOCKER_REPORTED',
          'OPS_ASSISTANCE_REQUESTED',
          'DEVELOPER_STILL_BLOCKED',
          'OPS_STILL_BLOCKED',
        ].includes(kind)
      ) {
        const body = stringField(event, 'technicalBody')
        if (body) return body
      }
    }
    return ''
  })()

  const canSendGuidance =
    selected &&
    ['OPEN', 'AWAITING_LEAD_RESPONSE'].includes(stringField(selected, 'status'))

  function Section({
    title,
    rows,
  }: {
    title: string
    rows: LeadEscalationItem[]
  }) {
    return (
      <Panel>
        <PanelHeader title={title} count={rows.length} />
        {rows.length === 0 ? (
          <p className="m-0 text-sm text-of-ink-muted">None</p>
        ) : (
          <ul className="m-0 list-none divide-y divide-of-border p-0">
            {rows.map((item) => (
              <li key={item.escalationId} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="m-0 text-sm font-medium text-of-ink">
                      {item.title}
                    </p>
                    <p className="of-meta m-0 mt-0.5">
                      <span className="of-mono-id">{item.publicId}</span>
                      {' · '}
                      {formatTechnology(item.platform)}
                      {' · '}
                      {displayExecutionStatusLabel(
                        item.interruptedStage,
                        true,
                      )}
                    </p>
                    <p className="m-0 mt-1 text-xs text-of-ink-muted">
                      Reported by {item.reporter.name}
                      {item.assignedDeveloper
                        ? ` · Developer ${item.assignedDeveloper.name}`
                        : ''}
                    </p>
                  </div>
                  <Link
                    to={`/escalations/${item.escalationId}`}
                    className="text-sm font-medium text-of-primary hover:underline"
                  >
                    Open
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    )
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Technical escalations requiring Development Lead guidance." />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      {escalationId && selected ? (
        <Panel>
          <PanelHeader
            title={stringField(asRecord(selected.request), 'publicId') || 'Escalation'}
            description={`${flowExecutionStageLabel(stringField(selected, 'interruptedStage'))} · ${escalationStatusLabel(stringField(selected, 'status'))}`}
            action={
              <Link
                to="/escalations"
                className="text-sm text-of-primary hover:underline"
              >
                Back to list
              </Link>
            }
          />
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <div>
              <p className="of-meta m-0">Origin</p>
              <p className="m-0 text-sm">
                {stringField(selected, 'origin') === 'OPERATIONS_ASSISTANCE'
                  ? 'Operations assistance'
                  : 'Developer blocker'}
              </p>
            </div>
            <div>
              <p className="of-meta m-0">Next action</p>
              <p className="m-0 text-sm">
                {escalationStatusLabel(stringField(selected, 'status'))}
              </p>
            </div>
            <div>
              <p className="of-meta m-0">Reporter</p>
              <p className="m-0 text-sm">
                {stringField(asRecord(selected.reporter), 'name') || '—'}
              </p>
            </div>
            <div>
              <p className="of-meta m-0">Assigned developer</p>
              <p className="m-0 text-sm">
                {stringField(asRecord(selected.assignedDeveloper), 'name') ||
                  '—'}
              </p>
            </div>
          </div>

          {latestTechnical ? (
            <div className="mb-4">
              <p className="of-meta m-0 mb-1">AI technical summary</p>
              <p className="m-0 whitespace-pre-wrap text-sm text-of-ink">
                {latestTechnical}
              </p>
            </div>
          ) : null}

          {latestDetails ? (
            <div className="mb-4">
              <p className="of-meta m-0 mb-1">Original technical details</p>
              <p className="m-0 whitespace-pre-wrap text-sm text-of-ink">
                {latestDetails}
              </p>
            </div>
          ) : null}

          <div className="mb-4">
            <p className="of-meta m-0 mb-2">Escalation history</p>
            <ul className="m-0 list-none space-y-2 p-0">
              {events.map((event, index) => {
                const row = asRecord(event)
                return (
                  <li
                    key={stringField(row, 'id') || String(index)}
                    className="rounded-lg border border-of-border px-3 py-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral">
                        {stringField(row, 'kind') || 'Event'}
                      </Badge>
                      <span className="text-xs text-of-ink-muted">
                        {stringField(row, 'createdAt')}
                      </span>
                    </div>
                    {stringField(row, 'technicalBody') ? (
                      <p className="mt-2 m-0 whitespace-pre-wrap text-of-ink">
                        {stringField(row, 'technicalBody')}
                      </p>
                    ) : null}
                    {stringField(row, 'businessBody') ? (
                      <p className="mt-2 m-0 whitespace-pre-wrap text-of-ink-secondary">
                        {stringField(row, 'businessBody')}
                      </p>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </div>

          {canSendGuidance ? (
            <div className="space-y-3 border-t border-of-border pt-4">
              <div>
                <FieldLabel htmlFor="lead-guidance" required>
                  Technical Resolution / Guidance
                </FieldLabel>
                <TextTextarea
                  id="lead-guidance"
                  rows={5}
                  value={guidance}
                  onChange={(e) => setGuidance(e.target.value)}
                  placeholder="Provide a proposed solution, troubleshooting steps, or required configuration changes."
                />
              </div>
              <PrimaryButton
                type="button"
                disabled={busy || guidance.trim().length < 8}
                onClick={() => {
                  const id = stringField(selected, 'id')
                  if (!id) return
                  setBusy(true)
                  void sendEscalationGuidance(id, guidance.trim())
                    .then(async () => {
                      setGuidance('')
                      await Promise.all([loadList(), loadDetail(id)])
                    })
                    .catch((err) =>
                      setError(
                        err instanceof ApiError
                          ? err.message
                          : 'Unable to send guidance',
                      ),
                    )
                    .finally(() => setBusy(false))
                }}
              >
                Send to Developer
              </PrimaryButton>
            </div>
          ) : null}
        </Panel>
      ) : null}

      {!escalationId ? (
        loading ? (
          <p className="text-sm text-of-ink-muted">Loading escalations…</p>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="No escalations"
            description="Developer-reported technical blockers requiring Lead guidance will appear here."
            compact
          />
        ) : (
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <Section title="Awaiting Development Lead" rows={grouped.open} />
            <Section
              title="Awaiting Developer Resolution"
              rows={grouped.awaitingDev}
            />
            <Section
              title="Awaiting Operations Verification"
              rows={grouped.awaitingOps}
            />
            <Section title="Resolution Accepted" rows={grouped.resolved} />
          </div>
        )
      ) : null}

      {escalationId && !selected && !error ? (
        <p className="flex items-center gap-2 text-sm text-of-ink-muted">
          <AlertTriangle className="h-4 w-4" />
          Loading escalation…
        </p>
      ) : null}
    </div>
  )
}
