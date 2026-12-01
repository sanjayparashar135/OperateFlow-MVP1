import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Briefcase, Inbox } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel } from '../components/ui/Panel'
import { useAuth } from '../context/AuthContext'
import { ApiError } from '../lib/api'
import {
  fetchMyAssignments,
  type AssignmentListItem,
} from '../lib/delivery-api'
import {
  formatDisplayDate,
  formatHoursLabel,
} from '../lib/format'
import {
  formatRequestType,
  formatTechnology,
} from '../lib/intake-display'
import {
  displayExecutionStatusLabel,
  flowExecutionStageTone,
} from '../lib/status'

export function MyAssignmentsPage() {
  const { permissions, user } = useAuth()
  const [items, setItems] = useState<AssignmentListItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const allowed =
    user?.role === 'DEVELOPER' && Boolean(permissions?.canExecuteDelivery)

  useEffect(() => {
    if (!allowed) return
    let cancelled = false
    setLoading(true)
    void fetchMyAssignments()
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
              : 'Unable to load assignments',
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
      <PageHeader description="Delivery work currently assigned to you." />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Panel>
        {loading ? (
          <p className="m-0 text-sm text-of-ink-muted">Loading assignments…</p>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="No assignments yet"
            description="Assigned delivery work will appear here."
            compact
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="of-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Technology</th>
                  <th>Stage</th>
                  <th>Effort</th>
                  <th>Planned dates</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const href = item.cycleId
                    ? `/my-assignments/${item.cycleId}`
                    : `/requests/${item.requestId}`
                  return (
                    <tr key={item.flowId}>
                      <td>
                        <p className="of-record-title m-0 flex items-center gap-2">
                          <Briefcase
                            className="h-3.5 w-3.5 text-of-ink-muted"
                            aria-hidden="true"
                          />
                          {item.projectTitle?.trim() ||
                            item.title?.trim() ||
                            'Untitled request'}
                        </p>
                        <p className="of-meta m-0 mt-0.5">
                          <span className="of-mono-id">{item.publicId}</span>
                          {item.jiraKey ? ` · ${item.jiraKey}` : ''}
                        </p>
                      </td>
                      <td>
                        <Badge tone="neutral">
                          {formatTechnology(item.platform)}
                        </Badge>
                        {item.requestType ? (
                          <span className="ml-2 text-sm text-of-ink-secondary">
                            {formatRequestType(item.requestType)}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <Badge
                          tone={flowExecutionStageTone(
                            item.executionStage ?? 'ASSIGNED_FOR_DELIVERY',
                          )}
                        >
                          {displayExecutionStatusLabel(
                            item.executionStage,
                            Boolean(item.isBlocked),
                            item.status === 'COMPLETED'
                              ? 'DELIVERY_COMPLETE'
                              : undefined,
                          )}
                        </Badge>
                      </td>
                      <td>{formatHoursLabel(item.approvedEffortHours)}</td>
                      <td className="text-sm">
                        {item.plannedStartDate
                          ? formatDisplayDate(item.plannedStartDate)
                          : '—'}
                        {' → '}
                        {item.plannedCompletionDate
                          ? formatDisplayDate(item.plannedCompletionDate)
                          : '—'}
                      </td>
                      <td className="text-right">
                        <Link
                          to={href}
                          className="text-sm font-medium text-of-primary hover:underline"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}
