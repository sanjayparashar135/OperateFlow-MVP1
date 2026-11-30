import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ClipboardCheck } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { MetricCard, MetricStrip } from '../../components/admin/MetricCard'
import { JsonBlock } from '../../components/admin/JsonBlock'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { Tabs, TabPanel } from '../../components/ui/Tabs'
import { PrimaryButton, SecondaryButton } from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'
import {
  aiStatusLabel,
  aiStatusTone,
  formatCad,
  formatDurationMs,
} from '../../lib/admin-display'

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

type ResultTab = 'assertions' | 'expected' | 'actual' | 'transcript' | 'metrics'

const RESULT_TABS: Array<{ id: ResultTab; label: string }> = [
  { id: 'assertions', label: 'Assertions' },
  { id: 'expected', label: 'Expected' },
  { id: 'actual', label: 'Actual' },
  { id: 'transcript', label: 'Transcript' },
  { id: 'metrics', label: 'Metrics' },
]

export function AdminEvaluationRunPage() {
  const { runId } = useParams()
  const [run, setRun] = useState<RunDetail | null>(null)
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null)
  const [resultTab, setResultTab] = useState<ResultTab>('assertions')
  const [error, setError] = useState<string | null>(null)
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null)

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
    setFeedbackMessage(null)
    try {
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
      setFeedbackMessage('Feedback item created')
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to create feedback',
      )
    }
  }

  if (!run) {
    return (
      <div className="of-page">
        <p className="text-sm text-of-ink-muted">
          {error ?? 'Loading evaluation run…'}
        </p>
      </div>
    )
  }

  const metrics = run.summaryMetrics ?? {}
  const passRate =
    typeof metrics.passRate === 'number'
      ? `${(Number(metrics.passRate) * 100).toFixed(0)}%`
      : '—'

  return (
    <div className="of-page space-y-5">
      <PageHeader
        description={`${run.name}${run.comparisonMode ? ' · baseline vs candidate comparison' : ''}`}
        actions={
          <Link to="/admin/evaluations">
            <SecondaryButton type="button" className="!px-3 !py-2 text-xs">
              Back to evaluations
            </SecondaryButton>
          </Link>
        }
      />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}
      {feedbackMessage ? (
        <p className="text-sm text-emerald-700" role="status">
          {feedbackMessage}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={aiStatusTone(run.status)}>
          {aiStatusLabel(run.status)}
        </Badge>
        {run.comparisonMode ? (
          <Badge tone="warning">Comparison mode</Badge>
        ) : (
          <Badge tone="neutral">Standard run</Badge>
        )}
      </div>

      <MetricStrip>
        <MetricCard emphasize label="Pass rate" value={passRate} />
        <MetricCard
          emphasize
          label="Passed"
          value={String(metrics.passed ?? '—')}
        />
        <MetricCard
          emphasize
          label="Failed"
          value={String(metrics.failed ?? '—')}
        />
        <MetricCard
          emphasize
          label="Est. CAD"
          value={
            run.estimatedCostCad != null
              ? formatCad(run.estimatedCostCad)
              : '—'
          }
        />
      </MetricStrip>

      {metrics && Object.keys(metrics).length > 0 ? (
        <Panel>
          <PanelHeader
            title="Score breakdown"
            description="Summary metrics persisted with this run."
          />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {Object.entries(metrics).map(([key, value]) => (
              <div
                key={key}
                className="rounded-lg border border-of-border bg-of-canvas px-3 py-2"
              >
                <p className="m-0 text-xs text-of-ink-muted">{key}</p>
                <p className="mt-1 m-0 text-sm font-medium text-of-ink">
                  {typeof value === 'number'
                    ? key.toLowerCase().includes('rate')
                      ? `${(value * 100).toFixed(1)}%`
                      : String(value)
                    : typeof value === 'object'
                      ? JSON.stringify(value)
                      : String(value ?? '—')}
                </p>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
        <Panel>
          <PanelHeader title="Scenario results" />
          {run.results.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="No results yet"
              description="Results appear as the evaluation run progresses."
            />
          ) : (
            <ul className="m-0 max-h-[560px] list-none space-y-2 overflow-auto p-0">
              {run.results.map((result) => (
                <li key={result.id}>
                  <button
                    type="button"
                    className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
                      selectedResultId === result.id
                        ? 'border-of-primary bg-of-primary-soft'
                        : 'border-of-border'
                    }`}
                    onClick={() => {
                      setSelectedResultId(result.id)
                      setResultTab('assertions')
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-of-ink">
                        {result.scenario.name}
                      </span>
                      <Badge tone={aiStatusTone(result.status)}>
                        {aiStatusLabel(result.status)}
                      </Badge>
                    </div>
                    <span className="mt-1 block text-xs text-of-ink-muted">
                      {result.arm} · {result.scenario.category}
                      {result.scenario.isHeldOut ? ' · held-out' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel>
          {selected ? (
            <>
              <PanelHeader
                title={selected.scenario.name}
                description={`${selected.scenario.key} · latency ${formatDurationMs(selected.latencyMs)}${
                  selected.estimatedCostCad != null
                    ? ` · ${formatCad(selected.estimatedCostCad)}`
                    : ''
                }`}
                action={
                  <div className="flex flex-wrap gap-2">
                    {selected.traceIds[0] ? (
                      <Link
                        className="inline-flex"
                        to={`/admin/debugger?traceId=${selected.traceIds[0]}`}
                      >
                        <SecondaryButton
                          type="button"
                          className="!px-3 !py-1.5 text-xs"
                        >
                          Open debugger
                        </SecondaryButton>
                      </Link>
                    ) : null}
                    {selected.status === 'FAILED' ? (
                      <PrimaryButton
                        type="button"
                        className="!px-3 !py-1.5 text-xs"
                        onClick={() => void createFeedback()}
                      >
                        Create feedback
                      </PrimaryButton>
                    ) : null}
                  </div>
                }
              />
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Badge tone={aiStatusTone(selected.status)}>
                  {aiStatusLabel(selected.status)}
                </Badge>
                {selected.scenario.isHeldOut ? (
                  <Badge tone="warning">Held-out</Badge>
                ) : null}
              </div>
              <Tabs
                tabs={RESULT_TABS}
                value={resultTab}
                onChange={setResultTab}
                ariaLabel="Scenario result detail"
              />
              <TabPanel
                id="assertions"
                active={resultTab === 'assertions'}
                className="pt-4"
              >
                <JsonBlock
                  label="Failed assertions"
                  value={selected.failedAssertions ?? []}
                />
              </TabPanel>
              <TabPanel
                id="expected"
                active={resultTab === 'expected'}
                className="pt-4"
              >
                <JsonBlock label="Expected" value={selected.expected} />
              </TabPanel>
              <TabPanel
                id="actual"
                active={resultTab === 'actual'}
                className="pt-4"
              >
                <JsonBlock label="Actual" value={selected.actual} />
              </TabPanel>
              <TabPanel
                id="transcript"
                active={resultTab === 'transcript'}
                className="pt-4"
              >
                <JsonBlock label="Transcript" value={selected.transcript} />
              </TabPanel>
              <TabPanel
                id="metrics"
                active={resultTab === 'metrics'}
                className="pt-4"
              >
                <JsonBlock label="Result metrics" value={selected.metrics} />
              </TabPanel>
            </>
          ) : (
            <EmptyState
              icon={ClipboardCheck}
              title="Select a scenario result"
              description="Choose a result from the list to inspect assertions and outcomes."
            />
          )}
        </Panel>
      </div>
    </div>
  )
}
