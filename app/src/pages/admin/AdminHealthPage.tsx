import { useEffect, useState } from 'react'
import { Activity, Database, KeyRound, Sparkles } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { PrimaryButton, SecondaryButton } from '../../components/ui/Field'
import {
  healthStateLabel,
  healthStateTone,
} from '../../lib/admin-display'
import { formatDateTime } from '../../lib/format'
import { apiRequest, ApiError } from '../../lib/api'

interface HealthPayload {
  backend: boolean
  database: boolean
  openaiConfigured: boolean
  openaiConnectivityVerified: boolean
  note: string
  checkedAt?: string
}

export function AdminHealthPage() {
  const [health, setHealth] = useState<HealthPayload | null>(null)
  const [checkedAt, setCheckedAt] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<string | null>(null)
  const [testBusy, setTestBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  async function refresh() {
    const data = await apiRequest<{ health: HealthPayload }>(
      '/api/v1/admin/ai/health',
    )
    setHealth(data.health)
    setCheckedAt(data.health.checkedAt ?? new Date().toISOString())
  }

  useEffect(() => {
    void refresh()
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Unable to load health'),
      )
      .finally(() => setLoading(false))
  }, [])

  const components = health
    ? [
        {
          id: 'api',
          title: 'OperateFlow API',
          icon: Activity,
          description: 'Application HTTP service readiness.',
          state: healthStateLabel({
            healthy: health.backend,
            unavailable: !health.backend,
          }),
        },
        {
          id: 'db',
          title: 'PostgreSQL database',
          icon: Database,
          description: 'Persistence layer connectivity.',
          state: healthStateLabel({
            healthy: health.database,
            unavailable: !health.database,
          }),
        },
        {
          id: 'openai-config',
          title: 'AI provider credentials',
          icon: KeyRound,
          description: 'Server-side OpenAI configuration without exposing keys.',
          state: healthStateLabel({
            configured: health.openaiConfigured,
            unavailable: !health.openaiConfigured,
          }),
        },
        {
          id: 'openai-verify',
          title: 'AI provider connectivity',
          icon: Sparkles,
          description:
            'Verified only after an explicit paid connectivity test.',
          state: health.openaiConnectivityVerified
            ? healthStateLabel({ verified: true, healthy: true })
            : health.openaiConfigured
              ? 'Configured'
              : healthStateLabel({ unavailable: true }),
        },
      ]
    : []

  return (
    <div className="of-page space-y-5">
      <PageHeader
        description="Operational status for the API, database, and AI provider. Paid connectivity tests are never run automatically."
        actions={
          <SecondaryButton
            type="button"
            disabled={loading}
            onClick={() => {
              setLoading(true)
              setError(null)
              void refresh()
                .catch((err) =>
                  setError(
                    err instanceof ApiError ? err.message : 'Refresh failed',
                  ),
                )
                .finally(() => setLoading(false))
            }}
          >
            Refresh status
          </SecondaryButton>
        }
      />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Panel>
        <PanelHeader
          title="Component status"
          description={
            checkedAt
              ? `Last checked ${formatDateTime(checkedAt)}`
              : 'Waiting for health response'
          }
        />
        {loading && !health ? (
          <p className="text-sm text-of-ink-muted">Loading system health…</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {components.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-of-border px-4 py-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <item.icon
                        className="h-4 w-4 text-of-primary"
                        aria-hidden
                      />
                      <p className="m-0 text-sm font-semibold text-of-ink">
                        {item.title}
                      </p>
                    </div>
                    <p className="mt-1 m-0 text-xs text-of-ink-muted">
                      {item.description}
                    </p>
                  </div>
                  <Badge tone={healthStateTone(item.state)}>{item.state}</Badge>
                </div>
              </div>
            ))}
          </div>
        )}
        {health?.note ? (
          <p className="mt-4 m-0 text-xs text-of-ink-muted">{health.note}</p>
        ) : null}
      </Panel>

      <Panel>
        <PanelHeader
          title="Paid AI connectivity test"
          description="Optional secondary check. This invokes the configured OpenAI provider and may incur a small usage charge."
        />
        <p className="m-0 text-sm text-of-ink-secondary">
          Use this only when you need to verify live connectivity. Routine page
          loads remain read-only and do not call the model.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <PrimaryButton
            type="button"
            disabled={testBusy || !health?.openaiConfigured}
            onClick={() => {
              setTestBusy(true)
              setTestResult(null)
              void apiRequest<{
                ok: boolean
                message?: string
                responseId?: string
              }>('/api/v1/admin/ai/health/openai-test', {
                method: 'POST',
                body: JSON.stringify({ confirmPaidCall: true }),
              })
                .then(async (data) => {
                  setTestResult(
                    data.ok
                      ? `Connectivity verified (${data.responseId ?? 'response received'})`
                      : (data.message ?? 'Connectivity failed'),
                  )
                  await refresh().catch(() => undefined)
                })
                .catch((err) =>
                  setTestResult(
                    err instanceof ApiError
                      ? err.message
                      : 'Connectivity test failed',
                  ),
                )
                .finally(() => setTestBusy(false))
            }}
          >
            {testBusy ? 'Testing…' : 'Run OpenAI connectivity test'}
          </PrimaryButton>
          {!health?.openaiConfigured ? (
            <span className="text-xs text-of-ink-muted">
              Configure OpenAI credentials before testing.
            </span>
          ) : null}
        </div>
        {testResult ? (
          <p className="mt-3 m-0 text-sm text-of-ink" role="status">
            {testResult}
          </p>
        ) : null}
      </Panel>
    </div>
  )
}
