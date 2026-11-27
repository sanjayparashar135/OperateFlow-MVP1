import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Inbox, Server } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'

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

export function DashboardPage() {
  const { permissions } = useAuth()
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [ready, setReady] = useState<ReadyResponse | null>(null)
  const [summary, setSummary] = useState<{
    draftCount: number
    averageCompleteness: number
    recentDrafts: Array<{
      id: string
      publicId: string
      completenessPercent: number
      projectValues: Record<string, unknown>
    }>
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [healthData, readyData, summaryData] = await Promise.all([
          apiRequest<HealthResponse>('/api/v1/health'),
          apiRequest<ReadyResponse>('/api/v1/ready'),
          apiRequest<{ summary: typeof summary }>('/api/v1/dashboard/summary'),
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

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        title="Dashboard"
        description="Delivery overview based on data you are authorized to see."
      />

      {error ? (
        <p className="text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Panel>
          <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
            Visible drafts
          </p>
          <p className="mt-2 text-3xl font-semibold text-of-ink">
            {summary?.draftCount ?? '—'}
          </p>
        </Panel>
        <Panel>
          <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
            Avg completeness
          </p>
          <p className="mt-2 text-3xl font-semibold text-of-ink">
            {summary ? `${summary.averageCompleteness}%` : '—'}
          </p>
        </Panel>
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
        </Panel>
      </div>

      <Panel>
        <PanelHeader
          title="Recent drafts"
          description={
            permissions?.canCreateDraft
              ? 'Your private intake drafts.'
              : 'No private draft visibility for this role in Build 2.'
          }
        />
        {summary && summary.recentDrafts.length > 0 ? (
          <ul className="space-y-3">
            {summary.recentDrafts.map((draft) => (
              <li key={draft.id}>
                <Link
                  to={`/requests/${draft.id}`}
                  className="flex items-center justify-between rounded-lg border border-of-border px-4 py-3 hover:bg-of-canvas"
                >
                  <span className="text-sm font-medium text-of-ink">
                    {draft.publicId} ·{' '}
                    {String(draft.projectValues.projectName ?? 'Untitled')}
                  </span>
                  <Badge tone="primary">{draft.completenessPercent}%</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={Inbox}
            title="No delivery activity yet"
            description="Drafts you can access will appear here. Metrics are calculated from the database."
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
