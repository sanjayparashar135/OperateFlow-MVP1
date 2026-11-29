import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { PrimaryButton, TextInput } from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'

interface Scenario {
  id: string
  key: string
  name: string
  category: string
  agentOrWorkflow: string
  enabled: boolean
  isHeldOut: boolean
}

interface Run {
  id: string
  name: string
  status: string
  comparisonMode: boolean
  summaryMetrics: Record<string, unknown> | null
  estimatedCostCad: number | null
  createdAt: string
  _count?: { results: number }
}

export function AdminEvaluationsPage() {
  const [scenarios, setScenarios] = useState<Scenario[]>([])
  const [runs, setRuns] = useState<Run[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [runName, setRunName] = useState('Baseline evaluation')
  const [includeHeldOut, setIncludeHeldOut] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function refresh() {
    const [scenarioData, runData] = await Promise.all([
      apiRequest<{ scenarios: Scenario[] }>(
        '/api/v1/admin/ai/evaluations/scenarios',
      ),
      apiRequest<{ runs: Run[] }>('/api/v1/admin/ai/evaluations/runs'),
    ])
    setScenarios(scenarioData.scenarios)
    setRuns(runData.runs)
  }

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Unable to load evaluations'),
    )
  }, [])

  async function startRun(comparisonMode = false) {
    setBusy(true)
    setError(null)
    try {
      await apiRequest('/api/v1/admin/ai/evaluations/runs', {
        method: 'POST',
        body: JSON.stringify({
          name: runName,
          scenarioIds: selected.length > 0 ? selected : undefined,
          includeHeldOut,
          comparisonMode,
          confirmCost: true,
          maxScenarios: selected.length > 0 ? selected.length : 8,
          maxTurns: 4,
          maxApiCalls: 24,
        }),
      })
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to start evaluation')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader description="Run deterministic evaluations against production agents and inspect field-level results." />
      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      <Panel>
        <PanelHeader title="Run evaluation" />
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <TextInput
              value={runName}
              onChange={(e) => setRunName(e.target.value)}
              placeholder="Run name"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-of-ink-secondary">
            <input
              type="checkbox"
              checked={includeHeldOut}
              onChange={(e) => setIncludeHeldOut(e.target.checked)}
            />
            Include held-out regression suite
          </label>
          <PrimaryButton type="button" disabled={busy} onClick={() => void startRun(false)}>
            {busy ? 'Starting…' : 'Run selected / suite'}
          </PrimaryButton>
        </div>
        <p className="mt-2 text-xs text-of-ink-muted">
          Cost is approximate. Suite runs require confirmation and use bounded concurrency.
        </p>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel>
          <PanelHeader
            title={`Scenarios (${scenarios.length})`}
            description="Human-authored expected outcomes. Held-out scenarios are marked."
          />
          <ul className="m-0 max-h-[420px] list-none space-y-2 overflow-auto p-0">
            {scenarios.map((scenario) => {
              const checked = selected.includes(scenario.id)
              return (
                <li
                  key={scenario.id}
                  className="rounded-lg border border-of-border px-3 py-2 text-sm"
                >
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelected((prev) =>
                          checked
                            ? prev.filter((id) => id !== scenario.id)
                            : [...prev, scenario.id],
                        )
                      }
                    />
                    <span>
                      <span className="font-medium text-of-ink">{scenario.name}</span>
                      <span className="mt-1 block text-xs text-of-ink-muted">
                        {scenario.key} · {scenario.category} · {scenario.agentOrWorkflow}
                        {scenario.isHeldOut ? ' · held-out' : ''}
                      </span>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        </Panel>

        <Panel>
          <PanelHeader title="Recent runs" />
          <ul className="m-0 list-none space-y-2 p-0">
            {runs.length === 0 ? (
              <li className="text-sm text-of-ink-muted">No evaluation runs yet.</li>
            ) : (
              runs.map((run) => (
                <li
                  key={run.id}
                  className="rounded-lg border border-of-border px-3 py-2 text-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Link className="font-medium text-of-primary underline" to={`/admin/evaluations/${run.id}`}>
                      {run.name}
                    </Link>
                    <Badge tone={run.status === 'PASSED' ? 'success' : run.status === 'FAILED' ? 'danger' : 'neutral'}>
                      {run.status}
                    </Badge>
                  </div>
                  <p className="mt-1 m-0 text-xs text-of-ink-muted">
                    {new Date(run.createdAt).toLocaleString()}
                    {run.estimatedCostCad != null
                      ? ` · CA$${run.estimatedCostCad.toFixed(4)}`
                      : ''}
                    {typeof run.summaryMetrics?.passRate === 'number'
                      ? ` · pass rate ${(run.summaryMetrics.passRate * 100).toFixed(0)}%`
                      : ''}
                  </p>
                </li>
              ))
            )}
          </ul>
        </Panel>
      </div>
    </div>
  )
}
