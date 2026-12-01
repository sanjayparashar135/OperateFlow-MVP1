import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Inbox, Wrench } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { EmptyState } from '../components/ui/EmptyState'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { useAuth } from '../context/AuthContext'
import { ApiError } from '../lib/api'
import { fetchOpsWork, type OpsWorkItem } from '../lib/delivery-api'
import { formatTechnology } from '../lib/intake-display'
import {
  displayExecutionStatusLabel,
  flowExecutionStageTone,
} from '../lib/status'

export function OperationsWorkPage() {
  const { permissions, user } = useAuth()
  const [items, setItems] = useState<OpsWorkItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const allowed =
    Boolean(permissions?.canExecuteOperations) &&
    user?.role === 'OPERATIONS_LEAD'

  useEffect(() => {
    if (!allowed) return
    let cancelled = false
    setLoading(true)
    void fetchOpsWork()
      .then((data) => {
        if (!cancelled) {
          setItems(data.items)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Unable to load operations work',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [allowed])

  const sections = useMemo(() => {
    const readyForSit = items.filter(
      (i) => i.stage === 'READY_FOR_SIT' && !i.isBlocked,
    )
    const testing = items.filter(
      (i) =>
        !i.isBlocked &&
        [
          'SIT_IN_PROGRESS',
          'SIT_COMPLETE',
          'UAT_IN_PROGRESS',
          'UAT_COMPLETE',
        ].includes(i.stage),
    )
    const assistance = items.filter((i) => i.isBlocked)
    const readyForProd = items.filter(
      (i) =>
        !i.isBlocked &&
        (i.stage === 'UAT_COMPLETE' || i.stage === 'PRODUCTION_DEPLOYED'),
    )
    const completed = items.filter((i) => i.stage === 'DELIVERY_COMPLETE')
    return { readyForSit, testing, assistance, readyForProd, completed }
  }, [items])

  if (!allowed) {
    return <Navigate to="/dashboard" replace />
  }

  function Section({
    title,
    rows,
  }: {
    title: string
    rows: OpsWorkItem[]
  }) {
    return (
      <Panel>
        <PanelHeader title={title} count={rows.length} />
        {rows.length === 0 ? (
          <p className="m-0 text-sm text-of-ink-muted">None</p>
        ) : (
          <ul className="m-0 list-none divide-y divide-of-border p-0">
            {rows.map((item) => (
              <li key={item.cycleId} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="of-record-title m-0 flex items-center gap-2">
                      <Wrench
                        className="h-3.5 w-3.5 text-of-ink-muted"
                        aria-hidden="true"
                      />
                      {item.title}
                    </p>
                    <p className="of-meta m-0 mt-0.5">
                      <span className="of-mono-id">{item.publicId}</span>
                      {item.jiraKey ? ` · ${item.jiraKey}` : ''}
                      {' · '}
                      {formatTechnology(item.platform)}
                    </p>
                    <div className="mt-2">
                      <Badge tone={flowExecutionStageTone(item.stage)}>
                        {displayExecutionStatusLabel(item.stage, item.isBlocked)}
                      </Badge>
                    </div>
                  </div>
                  <Link
                    to={`/operations-work/${item.cycleId}`}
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
      <PageHeader description="Testing, deployment confirmation, and delivery closure." />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="text-sm text-of-ink-muted">Loading operations work…</p>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="No operations work yet"
          description="Flows handed over from development will appear here."
          compact
        />
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <Section title="Ready for SIT" rows={sections.readyForSit} />
          <Section title="Testing in progress" rows={sections.testing} />
          <Section
            title="Awaiting technical assistance"
            rows={sections.assistance}
          />
          <Section title="Ready for production" rows={sections.readyForProd} />
          <Section title="Recently completed" rows={sections.completed} />
        </div>
      )}
    </div>
  )
}
