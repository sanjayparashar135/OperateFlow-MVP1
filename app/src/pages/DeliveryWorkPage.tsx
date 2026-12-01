import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Inbox } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel } from '../components/ui/Panel'
import { useAuth } from '../context/AuthContext'
import { ApiError, apiRequest } from '../lib/api'
import {
  formatDisplayDate,
  formatGoLiveDisplay,
  formatHoursLabel,
} from '../lib/format'
import { formatTechnology } from '../lib/intake-display'

interface LeadWorkItem {
  planId: string
  requestId: string
  flowId: string
  title: string
  flowName: string
  platform: string
  publicId: string
  snowNumber: string | null
  jiraKey: string | null
  resourceName: string | null
  approvedEffortHours: number
  plannedStartDate: string | null
  plannedCompletionDate: string | null
  targetGoLiveDate: string | null
  solutionApproach: string | null
  executionStage?: string | null
  isBlocked?: boolean
  cycleId?: string | null
}

export function DeliveryWorkPage() {
  const { permissions, user } = useAuth()
  const [items, setItems] = useState<LeadWorkItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const allowed =
    (user?.role === 'DEVELOPMENT_LEAD' ||
      Boolean(permissions?.canHandleEscalations) ||
      Boolean(permissions?.canPlanDelivery)) &&
    Boolean(permissions?.canReadSubmitted)

  useEffect(() => {
    if (!allowed) return
    let cancelled = false
    setLoading(true)
    void apiRequest<{ items: LeadWorkItem[] }>('/api/v1/delivery/lead-work')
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
              : 'Unable to load delivery work',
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

  if (!allowed) {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Assigned integration work under technical oversight." />

      {error ? (
        <p className="m-0 text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Panel>
        {loading ? (
          <p className="m-0 text-sm text-of-ink-muted">Loading delivery work…</p>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="No assigned delivery work"
            description="Assigned integration flows will appear here."
            compact
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="of-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Flow</th>
                  <th>Stage</th>
                  <th>Developer</th>
                  <th>Effort</th>
                  <th>Planned</th>
                  <th>Go-live</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.planId}>
                    <td>
                      <Link
                        to={`/requests/${item.requestId}`}
                        className="of-record-title text-of-primary hover:underline"
                      >
                        {item.title}
                      </Link>
                      <div className="of-meta">
                        {item.publicId}
                        {item.snowNumber ? ` · ${item.snowNumber}` : ''}
                      </div>
                    </td>
                    <td>
                      <div className="font-medium text-of-ink">{item.flowName}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <Badge tone="neutral">
                          {formatTechnology(item.platform)}
                        </Badge>
                        {item.jiraKey ? (
                          <span className="of-mono-id">{item.jiraKey}</span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <Badge tone={item.isBlocked ? 'danger' : 'primary'}>
                        {item.isBlocked
                          ? 'Blocked'
                          : (item.executionStage ?? 'ASSIGNED_FOR_DELIVERY').replaceAll(
                              '_',
                              ' ',
                            )}
                      </Badge>
                    </td>
                    <td>{item.resourceName ?? '—'}</td>
                    <td>{formatHoursLabel(item.approvedEffortHours)}</td>
                    <td className="of-meta whitespace-nowrap">
                      {formatDisplayDate(item.plannedStartDate)} →{' '}
                      {formatDisplayDate(item.plannedCompletionDate)}
                    </td>
                    <td className="of-meta">
                      {formatGoLiveDisplay(item.targetGoLiveDate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}
