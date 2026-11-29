import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { PrimaryButton } from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'

interface RunDetail {
  id: string
  name: string
  status: string
  comparisonMode: boolean
  summaryMetrics: Record<string, unknown> | null
  gateResult: Record<string, unknown> | null
  estimatedCostCad: number | null
  results: Array<{
    id: string
    arm: string
    status: string
    latencyMs: number | null
    estimatedCostCad: number | null
    failedAssertions: unknown
    metrics: unknown
    actual: unknown
    expected: unknown
    transcript: unknown
    traceIds: string[]
    scenario: {
      id: string
      key: string
      name: string
      category: string
      isHeldOut: boolean
    }
  }>
}

export function AdminEvaluationRunPage() {
  const { runId } = useParams()
  const [run, setRun] = useState<RunDetail | null>(null)
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    if (!runId) return
    const data = await apiRequest<{ run: RunDetail }>(
      `/api/v1/admin/ai/evaluations/runs/${runId}`,
    )
    setRun(data.run)
    setSelectedResultId((prev) => prev ?? data.run.results[0]?.id ?? null)
  }

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Unable to load run'),
    )
    const timer = window.setInterval(() => {
      void refresh().catch(() => undefined)
    }, 4000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId])

  const selected = run?.results.find((item) => item.id === selectedResultId)

  async function createFeedback() {
    if (!selected || !run) return
    await apiRequest('/api/v1/admin/ai/feedback', {
      method: 'POST',
      body: JSON.stringify({
        title: `Eval failure: ${selected.scenario.name}`,
        category: 'incorrect_information_extraction',
        source: 'EVALUATION',
        evaluationRunId: run.id,
        evaluationScenarioResultId: selected.id,
        observedBehavior: JSON.stringify(selected.actual),
        expectedBehavior: JSON.stringify(selected.expected),
        traceId: selected.traceIds[0],
      }),
    })
  }

  if (!run) {
    return <p className="text-sm text-of-ink-muted">{error ?? 'Loading evaluation run…'}</p>
  }

  const metrics = run.summaryMetrics ?? {}

  return (
    <div className="space-y-4">
      <PageHeader
        description={`${run.name} · Status ${run.status}${run.comparisonMode ? ' · baseline vs candidate' : ''}`}
      />
      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['Pass rate', metrics.passRate == null ? '—' : `${Number(metrics.passRate) * 100}%`],
          ['Passed', String(metrics.passed ?? '—')],
          ['Failed', String(metrics.failed ?? '—')],
          [
            'Est. CAD',
            run.estimatedCostCad == null ? '—' : `CA$${run.estimatedCostCad.toFixed(4)}`,
          ],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-of-border bg-of-surface px-3 py-3">
            <p className="m-0 text-xs text-of-ink-muted">{label}</p>
            <p className="mt-1 m-0 text-lg font-semibold">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <Panel>
          <PanelHeader title="Scenario results" />
          <ul className="m-0 max-h-[520px] list-none space-y-2 overflow-auto p-0">
            {run.results.map((result) => (
              <li key={result.id}>
                <button
                  type="button"
                  className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
                    selectedResultId === result.id
                      ? 'border-of-primary bg-of-primary-soft'
                      : 'border-of-border'
                  }`}
                  onClick={() => setSelectedResultId(result.id)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{result.scenario.name}</span>
                    <Badge
                      tone={
                        result.status === 'PASSED'
                          ? 'success'
                          : result.status === 'FAILED'
                            ? 'danger'
                            : 'neutral'
                      }
                    >
                      {result.status}
                    </Badge>
                  </div>
                  <span className="mt-1 block text-xs text-of-ink-muted">
                    {result.arm} · {result.scenario.category}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel>
          {selected ? (
            <>
              <PanelHeader
                title={selected.scenario.name}
                action={
                  <div className="flex flex-wrap gap-2">
                    {selected.traceIds[0] ? (
                      <Link
                        className="text-sm text-of-primary underline"
                        to={`/admin/debugger?traceId=${selected.traceIds[0]}`}
                      >
                        Open debugger
                      </Link>
                    ) : null}
                    {selected.status === 'FAILED' ? (
                      <PrimaryButton type="button" onClick={() => void createFeedback()}>
                        Create feedback
                      </PrimaryButton>
                    ) : null}
                  </div>
                }
              />
              <div className="space-y-4 text-sm">
                <div>
                  <p className="m-0 font-semibold">Failed assertions</p>
                  <pre className="mt-1 overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
                    {JSON.stringify(selected.failedAssertions ?? [], null, 2)}
                  </pre>
                </div>
                <div className="grid gap-3 lg:grid-cols-2">
                  <div>
                    <p className="m-0 font-semibold">Expected</p>
                    <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
                      {JSON.stringify(selected.expected, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <p className="m-0 font-semibold">Actual</p>
                    <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
                      {JSON.stringify(selected.actual, null, 2)}
                    </pre>
                  </div>
                </div>
                <div>
                  <p className="m-0 font-semibold">Transcript</p>
                  <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
                    {JSON.stringify(selected.transcript, null, 2)}
                  </pre>
                </div>
                <div>
                  <p className="m-0 font-semibold">Metrics</p>
                  <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
                    {JSON.stringify(selected.metrics, null, 2)}
                  </pre>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-of-ink-muted">Select a scenario result.</p>
          )}
        </Panel>
      </div>
    </div>
  )
}
