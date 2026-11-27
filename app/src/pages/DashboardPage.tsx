import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Inbox, Server } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'
import {
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'

interface HealthResponse {
  status: 'ok'
  service: string
  version: string
  requestId: string
}

interface ReadyResponse {
  status: 'ready' | 'not_ready'
  database: 'up' | 'down'
  requestId: string
}

interface Summary {
  draftCount: number
  submittedCount: number
  pendingAssessmentCount: number
  partiallyEstimatedCount: number
  estimationCompleteCount: number
  averageCompleteness: number
  totalEstimatedHours: number
  roleView: string
  recentRequests: Array<{
    id: string
    publicId: string
    status: string
    completenessPercent: number
    totalEstimatedHours?: number | null
    projectName?: string | null
    serviceNowNumber?: string | null
    jiraIssueKeys: string[]
    updatedAt: string
  }>
  recentDrafts: Array<{
    id: string
    publicId: string
    status: string
    completenessPercent: number
    projectName?: string | null
  }>
}

export function DashboardPage() {
  const { permissions } = useAuth()
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [ready, setReady] = useState<ReadyResponse | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [healthData, readyData, summaryData] = await Promise.all([
          apiRequest<HealthResponse>('/api/v1/health'),
          apiRequest<ReadyResponse>('/api/v1/ready'),
          apiRequest<{ summary: Summary }>('/api/v1/dashboard/summary'),
        ])
        if (cancelled) return
        setHealth(healthData)
        setReady(readyData)
        setSummary(summaryData.summary)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Dashboard load failed')
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const apiOk = health?.status === 'ok'
  const dbOk = ready?.status === 'ready'
  const recent = summary?.recentRequests ?? []

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        title="Dashboard"
        description="Delivery overview based on database-backed requests you are authorized to see."
      />

      {error ? (
        <p className="text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {permissions?.canCreateDraft ? (
          <>
            <Panel>
              <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Drafts
              </p>
              <p className="mt-2 text-3xl font-semibold text-of-ink">
                {summary?.draftCount ?? '—'}
              </p>
            </Panel>
            <Panel>
              <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Submitted
              </p>
              <p className="mt-2 text-3xl font-semibold text-of-ink">
                {summary?.submittedCount ?? '—'}
              </p>
            </Panel>
            <Panel>
              <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Avg draft completeness
              </p>
              <p className="mt-2 text-3xl font-semibold text-of-ink">
                {summary ? `${summary.averageCompleteness}%` : '—'}
              </p>
            </Panel>
          </>
        ) : (
          <>
            <Panel>
              <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Submitted
              </p>
              <p className="mt-2 text-3xl font-semibold text-of-ink">
                {summary?.submittedCount ?? '—'}
              </p>
            </Panel>
            <Panel>
              <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Pending assessment
              </p>
              <p className="mt-2 text-3xl font-semibold text-of-ink">
                {summary?.pendingAssessmentCount ?? '—'}
              </p>
            </Panel>
            <Panel>
              <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Estimation complete
              </p>
              <p className="mt-2 text-3xl font-semibold text-of-ink">
                {summary?.estimationCompleteCount ?? '—'}
              </p>
            </Panel>
          </>
        )}
        <Panel>
          <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
            System
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone={apiOk ? 'success' : 'danger'}>
              API {apiOk ? 'Healthy' : 'Down'}
            </Badge>
            <Badge tone={dbOk ? 'success' : 'danger'}>
              DB {dbOk ? 'Ready' : 'Down'}
            </Badge>
          </div>
          {summary && summary.totalEstimatedHours > 0 ? (
            <p className="mt-3 text-sm text-of-ink-secondary">
              {summary.totalEstimatedHours}h total estimated effort
            </p>
          ) : null}
        </Panel>
      </div>

      <Panel>
        <PanelHeader
          title="Recent requests"
          description="Live records from PostgreSQL for your persona."
        />
        {recent.length > 0 ? (
          <ul className="space-y-3">
            {recent.map((item) => (
              <li key={item.id}>
                <Link
                  to={`/requests/${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-of-border px-4 py-3 hover:bg-of-canvas"
                >
                  <div>
                    <p className="text-sm font-medium text-of-ink">
                      {item.publicId} · {item.projectName ?? 'Untitled'}
                    </p>
                    <p className="mt-1 text-xs text-of-ink-muted">
                      {item.serviceNowNumber
                        ? `${item.serviceNowNumber} · `
                        : ''}
                      {item.jiraIssueKeys.join(', ') || 'No external IDs yet'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={projectStatusTone(item.status)}>
                      {projectStatusLabel(item.status)}
                    </Badge>
                    {item.status === 'DRAFT' ? (
                      <Badge tone="primary">{item.completenessPercent}%</Badge>
                    ) : item.totalEstimatedHours != null ? (
                      <Badge tone="success">{item.totalEstimatedHours}h</Badge>
                    ) : null}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={Inbox}
            title="No delivery activity yet"
            description="Requests you can access will appear here. Metrics are calculated from the database."
            action={
              <div className="inline-flex items-center gap-2 text-xs text-of-ink-muted">
                <Server className="h-3.5 w-3.5" aria-hidden="true" />
                Foundation services connected
              </div>
            }
          />
        )}
      </Panel>
    </div>
  )
}
