import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Inbox } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel } from '../components/ui/Panel'
import { TextInput, TextSelect } from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { ApiError } from '../lib/api'
import {
  fetchPlanningQueue,
  type PlanningQueueRequest,
} from '../lib/delivery-api'
import {
  formatCompactDate,
  formatGoLiveDisplay,
  formatHoursLabel,
} from '../lib/format'
import {
  formatRequestType,
  formatTechnologyAbbrev,
} from '../lib/intake-display'

export function DeliveryPlanningPage() {
  const { permissions } = useAuth()
  const [items, setItems] = useState<PlanningQueueRequest[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [technology, setTechnology] = useState('')

  useEffect(() => {
    if (!permissions?.canPlanDelivery) return
    let cancelled = false
    async function load() {
      setLoading(true)
      try {
        const data = await fetchPlanningQueue()
        if (!cancelled) {
          setItems(data.items)
          setError(null)
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Unable to load delivery planning queue',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [permissions?.canPlanDelivery])

  const rows = useMemo(() => {
    const flattened = items.flatMap((request) =>
      request.flows.map((flow) => ({ request, flow })),
    )
    const query = search.trim().toLowerCase()
    return flattened.filter(({ request, flow }) => {
      if (technology && flow.platform !== technology) return false
      if (!query) return true
      const title = (request.projectName ?? '').toLowerCase()
      const jira = (flow.jiraIssueKey ?? '').toLowerCase()
      return (
        title.includes(query) ||
        request.publicId.toLowerCase().includes(query) ||
        flow.name.toLowerCase().includes(query) ||
        flow.flowKey.toLowerCase().includes(query) ||
        jira.includes(query)
      )
    })
  }, [items, search, technology])

  if (!permissions?.canPlanDelivery) {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Approved flows ready for resource assignment." />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Panel>
        <div className="mb-4 flex flex-wrap gap-2">
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search request, Jira, or flow"
            aria-label="Search planning queue"
            className="!w-64"
          />
          <TextSelect
            value={technology}
            onChange={(event) => setTechnology(event.target.value)}
            aria-label="Filter by technology"
            className="!w-36"
          >
            <option value="">All technologies</option>
            <option value="OIC">OIC</option>
            <option value="OMFT">OMFT</option>
          </TextSelect>
        </div>

        {loading ? (
          <p className="m-0 text-sm text-of-ink-muted">Loading planning queue…</p>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="No flows awaiting planning"
            description="Approved estimates ready for delivery assignment will appear here."
            compact
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="of-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Technology</th>
                  <th>Type</th>
                  <th>Effort</th>
                  <th>Go-live</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ request, flow }) => {
                  const title =
                    request.projectName?.trim() || 'Untitled request'
                  const showFlowName =
                    request.totalFlowCount > 1 ||
                    (flow.name.trim() &&
                      flow.name.trim().toLowerCase() !== title.toLowerCase())
                  const goLiveRaw = request.expectedGoLiveDate
                  const goLiveCompact =
                    goLiveRaw &&
                    typeof goLiveRaw === 'string' &&
                    /^\d{4}-\d{2}-\d{2}/.test(goLiveRaw)
                      ? formatCompactDate(goLiveRaw.slice(0, 10))
                      : formatGoLiveDisplay(goLiveRaw)

                  return (
                    <tr key={flow.id}>
                      <td>
                        <p className="of-record-title m-0">{title}</p>
                        <p className="of-meta m-0 mt-0.5">
                          <span className="of-mono-id">{request.publicId}</span>
                          {flow.jiraIssueKey ? (
                            <>
                              {' · '}
                              <span className="of-mono-id">
                                {flow.jiraIssueKey}
                              </span>
                            </>
                          ) : null}
                          {showFlowName ? <> · {flow.name}</> : null}
                        </p>
                      </td>
                      <td>{formatTechnologyAbbrev(flow.platform)}</td>
                      <td>{formatRequestType(flow.requestType)}</td>
                      <td>{formatHoursLabel(flow.approvedEffortHours)}</td>
                      <td>{goLiveCompact}</td>
                      <td>
                        <Badge tone="primary">Ready to plan</Badge>
                      </td>
                      <td className="whitespace-nowrap text-right">
                        <Link
                          to={`/delivery-planning/${flow.id}`}
                          className="text-sm font-semibold text-of-primary hover:underline"
                        >
                          Plan Delivery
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
