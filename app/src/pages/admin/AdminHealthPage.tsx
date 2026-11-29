import { useEffect, useState } from 'react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { PrimaryButton } from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'

export function AdminHealthPage() {
  const [health, setHealth] = useState<{
    backend: boolean
    database: boolean
    openaiConfigured: boolean
    openaiConnectivityVerified: boolean
    note: string
  } | null>(null)
  const [testResult, setTestResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void apiRequest<{
      health: {
        backend: boolean
        database: boolean
        openaiConfigured: boolean
        openaiConnectivityVerified: boolean
        note: string
      }
    }>('/api/v1/admin/ai/health')
      .then((data) => setHealth(data.health))
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Unable to load health'),
      )
  }, [])

  return (
    <div className="space-y-4">
      <PageHeader description="Application readiness and explicit AI connectivity testing." />
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <Panel>
        <PanelHeader title="Current status" />
        {!health ? (
          <p className="text-sm text-of-ink-muted">Loading…</p>
        ) : (
          <ul className="m-0 list-none space-y-2 p-0 text-sm">
            <li>Backend: {health.backend ? 'OK' : 'Down'}</li>
            <li>Database: {health.database ? 'OK' : 'Down'}</li>
            <li>
              OpenAI credential configured:{' '}
              {health.openaiConfigured ? 'Yes' : 'No'}
            </li>
            <li>
              OpenAI connectivity verified:{' '}
              {health.openaiConnectivityVerified ? 'Yes' : 'Not tested'}
            </li>
            <li className="text-of-ink-muted">{health.note}</li>
          </ul>
        )}
        <div className="mt-4">
          <PrimaryButton
            type="button"
            onClick={() =>
              void apiRequest<{
                ok: boolean
                message?: string
                responseId?: string
              }>('/api/v1/admin/ai/health/openai-test', {
                method: 'POST',
                body: JSON.stringify({ confirmPaidCall: true }),
              })
                .then((data) =>
                  setTestResult(
                    data.ok
                      ? `Connectivity OK (${data.responseId ?? 'response received'})`
                      : data.message ?? 'Connectivity failed',
                  ),
                )
                .catch((err) =>
                  setTestResult(
                    err instanceof ApiError ? err.message : 'Connectivity test failed',
                  ),
                )
            }
          >
            Run OpenAI connectivity test (paid)
          </PrimaryButton>
          {testResult ? <p className="mt-2 text-sm">{testResult}</p> : null}
        </div>
      </Panel>
    </div>
  )
}
