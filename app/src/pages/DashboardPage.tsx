import { useEffect, useState } from 'react'
import { Inbox, Server } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import {
  ApiError,
  fetchHealth,
  fetchReady,
  type HealthResponse,
  type ReadyResponse,
} from '../lib/api'

type LoadState = 'loading' | 'ready' | 'error'

interface SystemStatus {
  health: HealthResponse | null
  ready: ReadyResponse | null
  healthError: string | null
  readyError: string | null
}

const INITIAL_STATUS: SystemStatus = {
  health: null,
  ready: null,
  healthError: null,
  readyError: null,
}

export function DashboardPage() {
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [status, setStatus] = useState<SystemStatus>(INITIAL_STATUS)

  useEffect(() => {
    let cancelled = false

    async function load() {
      setLoadState('loading')
      const next: SystemStatus = { ...INITIAL_STATUS }

      try {
        next.health = await fetchHealth()
      } catch (error) {
        next.healthError =
          error instanceof ApiError
            ? error.message
            : 'Unable to reach the API health endpoint.'
      }

      try {
        next.ready = await fetchReady()
      } catch (error) {
        next.readyError =
          error instanceof ApiError
            ? error.message
            : 'Unable to reach the API readiness endpoint.'
      }

      if (cancelled) {
        return
      }

      setStatus(next)
      setLoadState(
        next.healthError && next.readyError ? 'error' : 'ready',
      )
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const apiOk = status.health?.status === 'ok'
  const dbOk = status.ready?.status === 'ready' && status.ready.database === 'up'

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        title="Dashboard"
        description="Delivery overview and system status for OperateFlow coordination work."
      />

      <Panel>
        <PanelHeader
          title="System status"
          description="Live health and database readiness from the OperateFlow API."
        />

        {loadState === 'loading' ? (
          <p className="m-0 text-sm text-of-ink-muted" role="status">
            Checking API and database…
          </p>
        ) : null}

        {loadState !== 'loading' ? (
          <dl className="m-0 grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-of-border bg-of-canvas/60 px-4 py-3">
              <dt className="flex items-center justify-between gap-2 text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                API
                <Badge tone={apiOk ? 'success' : 'danger'}>
                  {apiOk ? 'Healthy' : 'Unavailable'}
                </Badge>
              </dt>
              <dd className="mt-2 m-0 text-sm text-of-ink-secondary">
                {apiOk ? (
                  <>
                    {status.health?.service} · v{status.health?.version}
                    {status.health?.requestId ? (
                      <span className="mt-1 block text-xs text-of-ink-muted">
                        Request ID: {status.health.requestId}
                      </span>
                    ) : null}
                  </>
                ) : (
                  status.healthError
                )}
              </dd>
            </div>

            <div className="rounded-lg border border-of-border bg-of-canvas/60 px-4 py-3">
              <dt className="flex items-center justify-between gap-2 text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Database
                <Badge tone={dbOk ? 'success' : 'danger'}>
                  {dbOk ? 'Ready' : 'Not ready'}
                </Badge>
              </dt>
              <dd className="mt-2 m-0 text-sm text-of-ink-secondary">
                {dbOk ? (
                  <>
                    PostgreSQL connectivity confirmed
                    {status.ready?.requestId ? (
                      <span className="mt-1 block text-xs text-of-ink-muted">
                        Request ID: {status.ready.requestId}
                      </span>
                    ) : null}
                  </>
                ) : (
                  status.readyError ??
                  (status.ready
                    ? 'Database reported not ready.'
                    : 'Readiness check did not complete.')
                )}
              </dd>
            </div>
          </dl>
        ) : null}
      </Panel>

      <Panel padding="lg" className="!p-0">
        <EmptyState
          icon={Inbox}
          title="No delivery activity yet"
          description="Requests, intake submissions, and estimates will appear here once those modules are implemented. Metrics are not fabricated for demonstration."
          action={
            <div className="inline-flex items-center gap-2 text-xs text-of-ink-muted">
              <Server className="h-3.5 w-3.5" aria-hidden="true" />
              Connected to the application foundation
            </div>
          }
        />
      </Panel>
    </div>
  )
}
