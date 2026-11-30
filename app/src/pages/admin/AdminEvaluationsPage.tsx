import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ClipboardCheck } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { MetricCard, MetricStrip } from '../../components/admin/MetricCard'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
} from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import {
  agentLabel,
  aiStatusLabel,
  aiStatusTone,
  formatCad,
} from '../../lib/admin-display'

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
  const [loading, setLoading] = useState(true)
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
    void refresh()
      .catch((err) =>
        setError(
          err instanceof ApiError ? err.message : 'Unable to load evaluations',
        ),
      )
      .finally(() => setLoading(false))
  }, [])

  const suiteCount = useMemo(() => {
    return scenarios.filter((scenario) => {
      if (!scenario.enabled) return false
      if (scenario.isHeldOut && !includeHeldOut) return false
      return true
    }).length
  }, [scenarios, includeHeldOut])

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
      setError(
        err instanceof ApiError ? err.message : 'Unable to start evaluation',
      )
    } finally {
      setBusy(false)
    }
  }

  function toggleAllVisible() {
    const enabledIds = scenarios
      .filter((s) => s.enabled && (!s.isHeldOut || includeHeldOut))
      .map((s) => s.id)
    const allSelected =
      enabledIds.length > 0 && enabledIds.every((id) => selected.includes(id))
    setSelected(allSelected ? [] : enabledIds)
  }

  if (loading) {
    return (
      <div className="of-page">
        <p className="text-sm text-of-ink-muted">Loading evaluations…</p>
      </div>
    )
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Quality management for production agents — human-authored scenarios, explicit suite runs, and field-level results. Evaluations never start automatically." />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      <MetricStrip>
        <MetricCard
          emphasize
          label="Scenarios"
          value={scenarios.length}
          hint={`${scenarios.filter((s) => s.isHeldOut).length} held-out`}
        />
        <MetricCard
          emphasize
          label="Selected"
          value={selected.length}
          hint={
            selected.length === 0
              ? `Suite would run ${suiteCount} enabled scenarios`
              : 'Run selected only'
          }
        />
        <MetricCard emphasize label="Recent runs" value={runs.length} />
        <MetricCard
          emphasize
          label="Latest status"
          value={
            runs[0] ? (
              <Badge tone={aiStatusTone(runs[0].status)}>
                {aiStatusLabel(runs[0].status)}
              </Badge>
            ) : (
              '—'
            )
          }
        />
      </MetricStrip>

      <Panel>
        <PanelHeader
          title="Start evaluation"
          description="Select scenarios below, or leave empty to run the enabled suite. Comparison mode uses baseline vs candidate when supported by the run."
        />
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <FieldLabel htmlFor="eval-run-name">Run name</FieldLabel>
            <TextInput
              id="eval-run-name"
              value={runName}
              onChange={(e) => setRunName(e.target.value)}
              placeholder="Run name"
            />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm text-of-ink-secondary">
            <input
              type="checkbox"
              checked={includeHeldOut}
              onChange={(e) => setIncludeHeldOut(e.target.checked)}
            />
            Include held-out regression suite
          </label>
          <PrimaryButton
            type="button"
            disabled={busy || (selected.length === 0 && suiteCount === 0)}
            onClick={() => void startRun(false)}
          >
            {busy
              ? 'Starting…'
              : selected.length > 0
                ? `Run selected (${selected.length})`
                : `Run suite (${suiteCount})`}
          </PrimaryButton>
          <SecondaryButton
            type="button"
            disabled={busy || (selected.length === 0 && suiteCount === 0)}
            onClick={() => void startRun(true)}
          >
            Run with comparison
          </SecondaryButton>
        </div>
        <p className="mt-2 m-0 text-xs text-of-ink-muted">
          Cost is approximate. Suite runs require confirmation and use bounded
          concurrency. Live AI evaluation uses production agents with isolated
          drafts.
        </p>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel>
          <PanelHeader
            title={`Scenarios (${scenarios.length})`}
            description="Human-authored expected outcomes. Held-out scenarios stay out of the default suite."
            action={
              <SecondaryButton
                type="button"
                className="!px-3 !py-1.5 text-xs"
                onClick={toggleAllVisible}
              >
                Toggle enabled
              </SecondaryButton>
            }
          />
          {scenarios.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="No scenarios defined"
              description="Evaluation scenarios appear here once authored for quality management."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="of-table">
                <thead>
                  <tr>
                    <th className="w-10" />
                    <th>Scenario</th>
                    <th>Category</th>
                    <th>Agent</th>
                    <th>Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {scenarios.map((scenario) => {
                    const checked = selected.includes(scenario.id)
                    return (
                      <tr key={scenario.id}>
                        <td>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!scenario.enabled}
                            aria-label={`Select ${scenario.name}`}
                            onChange={() =>
                              setSelected((prev) =>
                                checked
                                  ? prev.filter((id) => id !== scenario.id)
                                  : [...prev, scenario.id],
                              )
                            }
                          />
                        </td>
                        <td>
                          <p className="m-0 font-medium text-of-ink">
                            {scenario.name}
                          </p>
                          <p className="mt-0.5 m-0 text-xs text-of-ink-muted">
                            {scenario.key}
                            {!scenario.enabled ? ' · disabled' : ''}
                          </p>
                        </td>
                        <td>{scenario.category}</td>
                        <td>{agentLabel(scenario.agentOrWorkflow)}</td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {scenario.isHeldOut ? (
                              <Badge tone="warning">Held-out</Badge>
                            ) : (
                              <Badge tone="neutral">Suite</Badge>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHeader
            title="Run history"
            description="Pass/fail, score, and cost when estimated. Comparison mode is shown when present."
          />
          {runs.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="No evaluation runs yet"
              description="Start a selected or suite run above. Runs never execute automatically."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="of-table">
                <thead>
                  <tr>
                    <th>Run</th>
                    <th>Status</th>
                    <th>Score</th>
                    <th>Mode</th>
                    <th>Cost</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => {
                    const passRate = run.summaryMetrics?.passRate
                    return (
                      <tr key={run.id}>
                        <td>
                          <Link
                            className="font-medium text-of-primary hover:underline"
                            to={`/admin/evaluations/${run.id}`}
                          >
                            {run.name}
                          </Link>
                          {run._count?.results != null ? (
                            <p className="mt-0.5 m-0 text-xs text-of-ink-muted">
                              {run._count.results} results
                            </p>
                          ) : null}
                        </td>
                        <td>
                          <Badge tone={aiStatusTone(run.status)}>
                            {aiStatusLabel(run.status)}
                          </Badge>
                        </td>
                        <td>
                          {typeof passRate === 'number'
                            ? `${(passRate * 100).toFixed(0)}%`
                            : '—'}
                        </td>
                        <td>
                          {run.comparisonMode ? (
                            <Badge tone="warning">Comparison</Badge>
                          ) : (
                            <Badge tone="neutral">Standard</Badge>
                          )}
                        </td>
                        <td>
                          {run.estimatedCostCad != null
                            ? formatCad(run.estimatedCostCad)
                            : '—'}
                        </td>
                        <td className="whitespace-nowrap">
                          {formatDateTime(run.createdAt)}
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
    </div>
  )
}
