import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Ruler } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel } from '../components/ui/Panel'
import { TextInput, TextSelect } from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'
import {
  formatDateTime,
  formatGoLiveDisplay,
  formatHoursLabel,
} from '../lib/format'
import { formatRequestType, formatTechnology } from '../lib/intake-display'
import {
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'

interface QueueItem {
  id: string
  publicId: string
  status: string
  submittedAt: string | null
  projectName: string | null
  expectedGoLiveDate?: string | null
  requester: { name: string; email: string }
  serviceNowNumber: string | null
  jiraIssueKeys: string[]
  platforms: string[]
  requestTypes: string[]
  flowCount: number
  estimatedFlowCount: number
  suggestedEffortHours?: number | null
  totalEstimatedHours: number | null
}

type QueueCategory = 'needs' | 'in_progress' | 'revision' | 'completed'

function categoryFor(status: string): QueueCategory {
  if (status === 'SUBMITTED') return 'needs'
  if (
    status === 'ASSESSMENT_IN_PROGRESS' ||
    status === 'PARTIALLY_ESTIMATED'
  ) {
    return 'in_progress'
  }
  if (
    status === 'REVISION_REQUESTED' ||
    status === 'REASSESSMENT_IN_PROGRESS'
  ) {
    return 'revision'
  }
  return 'completed'
}

const CATEGORIES: Array<{ id: QueueCategory; label: string }> = [
  { id: 'needs', label: 'Needs Assessment' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'revision', label: 'Revision Requested' },
  { id: 'completed', label: 'Completed' },
]

export function ArchitectWorkbenchPage() {
  const { permissions } = useAuth()
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [q, setQ] = useState('')
  const [platform, setPlatform] = useState('')
  const [requestType, setRequestType] = useState('')
  const [category, setCategory] = useState<QueueCategory | 'all'>('needs')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!permissions?.canAssessRequests) return
    let cancelled = false
    async function load() {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (q.trim()) params.set('q', q.trim())
        if (platform) params.set('platform', platform)
        if (requestType) params.set('requestType', requestType)
        const data = await apiRequest<{ queue: QueueItem[] }>(
          `/api/v1/architect/queue?${params.toString()}`,
        )
        if (!cancelled) setQueue(data.queue)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Failed to load queue')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [permissions?.canAssessRequests, q, platform, requestType])

  const counts = useMemo(() => {
    const next = { needs: 0, in_progress: 0, revision: 0, completed: 0 }
    for (const item of queue) next[categoryFor(item.status)] += 1
    return next
  }, [queue])

  const visible = useMemo(() => {
    if (category === 'all') return queue
    return queue.filter((item) => categoryFor(item.status) === category)
  }, [queue, category])

  if (!permissions?.canAssessRequests) {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Triage submitted requests for assessment, revision, and estimate finalization." />

      <Panel>
        <div className="mb-4 flex flex-wrap gap-2">
          {CATEGORIES.map((item) => {
            const active = category === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategory(item.id)}
                className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'border-of-primary bg-of-primary-soft text-of-primary'
                    : 'border-of-border bg-of-surface text-of-ink-secondary hover:bg-of-canvas'
                }`}
              >
                {item.label}
                <span className="ml-2 text-xs text-of-ink-muted">
                  {counts[item.id]}
                </span>
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              category === 'all'
                ? 'border-of-primary bg-of-primary-soft text-of-primary'
                : 'border-of-border bg-of-surface text-of-ink-secondary hover:bg-of-canvas'
            }`}
          >
            All
            <span className="ml-2 text-xs text-of-ink-muted">{queue.length}</span>
          </button>
        </div>

        <div className="mb-4 flex flex-wrap gap-3">
          <TextInput
            placeholder="Search project, SN, or Jira"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            className="max-w-xs"
          />
          <TextSelect
            value={platform}
            onChange={(event) => setPlatform(event.target.value)}
            className="max-w-[10rem]"
          >
            <option value="">All platforms</option>
            <option value="OIC">OIC</option>
            <option value="OMFT">OMFT</option>
          </TextSelect>
          <TextSelect
            value={requestType}
            onChange={(event) => setRequestType(event.target.value)}
            className="max-w-[14rem]"
          >
            <option value="">All request types</option>
            <option value="NEW">New development</option>
            <option value="ENHANCEMENT">Enhancement</option>
          </TextSelect>
        </div>

        {loading ? (
          <p className="text-sm text-of-ink-muted">Loading assessment queue…</p>
        ) : null}
        {error ? (
          <p className="text-sm text-of-danger" role="alert">
            {error}
          </p>
        ) : null}

        {!loading && !error && visible.length === 0 ? (
          <EmptyState
            icon={Ruler}
            title="No requests in this category"
            description="Submitted projects requiring assessment will appear here."
            compact
          />
        ) : null}

        {!loading && visible.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="of-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Technology / Type</th>
                  <th>Suggested</th>
                  <th>Estimate</th>
                  <th>Go-live</th>
                  <th>Status</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link
                        to={`/architect/${item.id}`}
                        className="font-medium text-of-primary"
                      >
                        {item.projectName ?? item.publicId}
                      </Link>
                      <span className="mt-1 block text-xs text-of-ink-muted">
                        <span className="of-mono-id">{item.publicId}</span>
                        {item.serviceNowNumber
                          ? ` · ${item.serviceNowNumber}`
                          : ''}
                        {item.jiraIssueKeys.length
                          ? ` · ${item.jiraIssueKeys.join(', ')}`
                          : ''}
                      </span>
                    </td>
                    <td>
                      <span className="block text-sm">
                        {item.platforms
                          .map((value) => formatTechnology(value))
                          .join(', ') || '—'}
                      </span>
                      <span className="mt-0.5 block text-xs text-of-ink-muted">
                        {item.requestTypes
                          .map((value) => formatRequestType(value))
                          .join(', ') || '—'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap">
                      {formatHoursLabel(item.suggestedEffortHours)}
                    </td>
                    <td className="whitespace-nowrap">
                      {formatHoursLabel(item.totalEstimatedHours)}
                    </td>
                    <td className="whitespace-nowrap">
                      {formatGoLiveDisplay(item.expectedGoLiveDate)}
                    </td>
                    <td>
                      <Badge tone={projectStatusTone(item.status)}>
                        {projectStatusLabel(item.status)}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap text-of-ink-muted">
                      {item.submittedAt
                        ? formatDateTime(item.submittedAt)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>
    </div>
  )
}
