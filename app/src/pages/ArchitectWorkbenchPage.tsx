import { useEffect, useState } from 'react'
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
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'

interface QueueItem {
  id: string
  publicId: string
  status: string
  submittedAt: string | null
  projectName: string | null
  businessPriority: string | null
  requester: { name: string; email: string }
  serviceNowNumber: string | null
  jiraIssueKeys: string[]
  platforms: string[]
  requestTypes: string[]
  flowCount: number
  estimatedFlowCount: number
  totalEstimatedHours: number | null
}

export function ArchitectWorkbenchPage() {
  const { permissions } = useAuth()
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [q, setQ] = useState('')
  const [platform, setPlatform] = useState('')
  const [requestType, setRequestType] = useState('')
  const [status, setStatus] = useState('')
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
        if (status) params.set('status', status)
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
  }, [permissions?.canAssessRequests, q, platform, requestType, status])

  if (!permissions?.canAssessRequests) {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        title="Architect Workbench"
        description="Assessment queue for submitted OIC/OMFT integration requests."
      />

      <Panel>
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
            className="max-w-[12rem]"
          >
            <option value="">All request types</option>
            <option value="NEW">New</option>
            <option value="ENHANCEMENT">Enhancement</option>
          </TextSelect>
          <TextSelect
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="max-w-[14rem]"
          >
            <option value="">All statuses</option>
            <option value="SUBMITTED">Submitted</option>
            <option value="ASSESSMENT_IN_PROGRESS">Assessment in Progress</option>
            <option value="PARTIALLY_ESTIMATED">Partially Estimated</option>
            <option value="ESTIMATION_COMPLETE">Estimation Complete</option>
          </TextSelect>
        </div>

        {loading ? (
          <p className="text-sm text-of-ink-muted">Loading assessment queue…</p>
        ) : null}
        {error ? (
          <p className="text-sm text-rose-700" role="alert">
            {error}
          </p>
        ) : null}

        {!loading && !error && queue.length === 0 ? (
          <EmptyState
            icon={Ruler}
            title="No submitted requests"
            description="Submitted projects requiring architect assessment will appear here."
          />
        ) : null}

        {!loading && queue.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-of-border text-of-ink-muted">
                <tr>
                  <th className="px-2 py-2 font-medium">Project</th>
                  <th className="px-2 py-2 font-medium">ServiceNow</th>
                  <th className="px-2 py-2 font-medium">Jira</th>
                  <th className="px-2 py-2 font-medium">Platform</th>
                  <th className="px-2 py-2 font-medium">Type</th>
                  <th className="px-2 py-2 font-medium">Priority</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium">Submitted</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((item) => (
                  <tr key={item.id} className="border-b border-of-border/70">
                    <td className="px-2 py-3">
                      <Link
                        to={`/architect/${item.id}`}
                        className="font-medium text-of-primary"
                      >
                        {item.projectName ?? item.publicId}
                      </Link>
                      <span className="mt-1 block text-xs text-of-ink-muted">
                        {item.publicId} · {item.estimatedFlowCount}/
                        {item.flowCount} estimated
                      </span>
                    </td>
                    <td className="px-2 py-3 text-of-ink-secondary">
                      {item.serviceNowNumber ?? '—'}
                    </td>
                    <td className="px-2 py-3 text-of-ink-secondary">
                      {item.jiraIssueKeys.join(', ') || '—'}
                    </td>
                    <td className="px-2 py-3">{item.platforms.join(', ')}</td>
                    <td className="px-2 py-3">{item.requestTypes.join(', ')}</td>
                    <td className="px-2 py-3">
                      {item.businessPriority ?? '—'}
                    </td>
                    <td className="px-2 py-3">
                      <Badge tone={projectStatusTone(item.status)}>
                        {projectStatusLabel(item.status)}
                      </Badge>
                    </td>
                    <td className="px-2 py-3 text-of-ink-muted">
                      {item.submittedAt
                        ? new Date(item.submittedAt).toLocaleString()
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
