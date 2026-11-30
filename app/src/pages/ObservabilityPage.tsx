import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { MetricCard, MetricStrip } from '../components/admin/MetricCard'
import { SideDrawer } from '../components/admin/SideDrawer'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { Badge } from '../components/ui/Badge'
import { EmptyState } from '../components/ui/EmptyState'
import { Tabs, TabPanel } from '../components/ui/Tabs'
import {
  FieldLabel,
  PrimaryButton,
  TextInput,
  TextSelect,
} from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'
import { formatDateTime } from '../lib/format'
import {
  agentLabel,
  aiStatusLabel,
  aiStatusTone,
  executionTypeLabel,
  executionTypeTone,
  formatCad,
  formatCompactNumber,
  formatDurationMs,
  workflowLabel,
} from '../lib/admin-display'

interface Overview {
  totalTraces: number
  succeeded: number
  failed: number
  llmCalls: number
  totalTokens: number
  cachedInputTokens: number
  cacheUtilization: number
  estimatedCostCad: number | null
  averageLatencyMs: number | null
  p95LatencyMs: number | null
  pricingNote: string
}

interface TraceListItem {
  id: string
  startedAt: string
  workflowName: string
  executionType?: string
  status: string
  durationMs: number | null
  llmCallCount: number
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  estimatedCostCad: number | null
  correlationId: string
  request: { id: string; publicId: string; isEvaluation?: boolean } | null
}

interface TraceSpan {
  id: string
  parentSpanId: string | null
  name: string
  operationType: string
  model: string | null
  promptVersion: string | null
  modelConfigVersion?: string | null
  startedAt: string
  endedAt: string | null
  durationMs: number | null
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  reasoningTokens: number
  estimatedCostCad: number | null
  status: string
  retryAttempt: number
  errorSanitized: string | null
  metadata?: unknown
}

interface TraceDetail {
  id: string
  correlationId: string
  workflowName: string
  executionType?: string
  agentName?: string | null
  promptVersion?: string | null
  modelConfigVersion?: string | null
  timeToFirstVisibleMs?: number | null
  status: string
  startedAt: string
  endedAt: string | null
  durationMs: number | null
  llmCallCount: number
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  estimatedCostCad: number | null
  errorCategory?: string | null
  request: { id: string; publicId: string } | null
  spans: TraceSpan[]
}

type DetailTab = 'overview' | 'execution' | 'usage' | 'validation'

const DETAIL_TABS: Array<{ id: DetailTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'execution', label: 'Execution' },
  { id: 'usage', label: 'Usage' },
  { id: 'validation', label: 'Validation' },
]

export function ObservabilityPage() {
  const { permissions } = useAuth()
  const [overview, setOverview] = useState<Overview | null>(null)
  const [traces, setTraces] = useState<TraceListItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<TraceDetail | null>(null)
  const [selectedSpanId, setSelectedSpanId] = useState<string | null>(null)
  const [detailTab, setDetailTab] = useState<DetailTab>('overview')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  /** Default hides evaluation / candidate-test / debug-replay artifacts. */
  const [executionType, setExecutionType] = useState('BUSINESS')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [apiOk, setApiOk] = useState<boolean | null>(null)
  const [dbOk, setDbOk] = useState<boolean | null>(null)
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({})
  const returnFocusId = useRef<string | null>(null)

  const refreshList = useCallback(async () => {
    const params = new URLSearchParams()
    if (query.trim()) params.set('q', query.trim())
    if (status) params.set('status', status)
    if (executionType) params.set('executionType', executionType)
    const [overviewRes, tracesRes, healthRes, readyRes] = await Promise.all([
      apiRequest<{ overview: Overview }>('/api/v1/observability/overview'),
      apiRequest<{ traces: TraceListItem[] }>(
        `/api/v1/observability/traces?${params.toString()}`,
      ),
      apiRequest<{ status: string }>('/api/v1/health'),
      apiRequest<{ status: string; database: string }>('/api/v1/ready'),
    ])
    setOverview(overviewRes.overview)
    setTraces(tracesRes.traces)
    setApiOk(healthRes.status === 'ok')
    setDbOk(readyRes.status === 'ready' && readyRes.database === 'up')
  }, [query, status, executionType])

  useEffect(() => {
    if (!permissions?.canAccessObservability) {
      setLoading(false)
      return
    }
    void refreshList()
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Failed to load'),
      )
      .finally(() => setLoading(false))
    // Initial load only; subsequent refreshes use Apply.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permissions])

  useEffect(() => {
    if (!selectedId) {
      setDetail(null)
      setSelectedSpanId(null)
      return
    }
    void apiRequest<{ trace: TraceDetail }>(
      `/api/v1/observability/traces/${selectedId}`,
    )
      .then((payload) => {
        setDetail(payload.trace)
        setSelectedSpanId(payload.trace.spans[0]?.id ?? null)
        setDetailTab('overview')
      })
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Failed to load trace'),
      )
  }, [selectedId])

  const closeDrawer = useCallback(() => {
    const focusId = returnFocusId.current ?? selectedId
    setSelectedId(null)
    setDetail(null)
    setSelectedSpanId(null)
    if (focusId) {
      requestAnimationFrame(() => {
        rowRefs.current[focusId]?.focus()
      })
    }
  }, [selectedId])

  const selectedSpan = useMemo(
    () => detail?.spans.find((span) => span.id === selectedSpanId) ?? null,
    [detail, selectedSpanId],
  )

  const waterfall = useMemo(() => {
    if (!detail || detail.spans.length === 0) return []
    const origin = new Date(detail.startedAt).getTime()
    const end = Math.max(
      ...detail.spans.map((span) =>
        new Date(span.endedAt ?? span.startedAt).getTime(),
      ),
      origin + 1,
    )
    const total = end - origin
    return detail.spans.map((span) => {
      const start = new Date(span.startedAt).getTime() - origin
      const spanEnd = new Date(span.endedAt ?? span.startedAt).getTime() - origin
      return {
        ...span,
        leftPct: (start / total) * 100,
        widthPct: Math.max(1.5, ((spanEnd - start) / total) * 100),
      }
    })
  }, [detail])

  if (!permissions?.canAccessObservability) {
    return (
      <Panel>
        <p className="text-sm text-of-ink-muted">
          Observability is available to authorized personas only.
        </p>
      </Panel>
    )
  }

  if (loading) {
    return (
      <div className="of-page">
        <p className="text-sm text-of-ink-muted">Loading observability…</p>
      </div>
    )
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Execution traces, latency, and estimated CAD cost." />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-xs text-of-ink-muted">
        <span>Readiness</span>
        <Badge tone={apiOk ? 'success' : 'danger'}>
          API {apiOk ? 'Healthy' : 'Down'}
        </Badge>
        <Badge tone={dbOk ? 'success' : 'danger'}>
          Database {dbOk ? 'Ready' : 'Down'}
        </Badge>
      </div>

      {overview ? (
        <>
          <MetricStrip>
            <MetricCard
              emphasize
              label="Traces"
              value={formatCompactNumber(overview.totalTraces)}
              hint={`${formatCompactNumber(overview.llmCalls)} LLM calls`}
            />
            <MetricCard
              emphasize
              label="Succeeded / Failed"
              value={`${overview.succeeded} / ${overview.failed}`}
            />
            <MetricCard
              emphasize
              label="P95 latency"
              value={formatDurationMs(overview.p95LatencyMs)}
              hint={`Avg ${formatDurationMs(overview.averageLatencyMs)}`}
            />
            <MetricCard
              emphasize
              label="Est. CAD cost"
              value={formatCad(overview.estimatedCostCad)}
            />
          </MetricStrip>
          <p className="m-0 text-xs text-of-ink-muted">{overview.pricingNote}</p>
        </>
      ) : null}

      <Panel>
        <PanelHeader
          title="Traces"
          description="Filter business or evaluation executions and open a trace for span-level detail."
        />
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[12rem] flex-1">
            <FieldLabel htmlFor="obs-q" showOptionalHint={false}>
              Search
            </FieldLabel>
            <TextInput
              id="obs-q"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Correlation ID or request"
            />
          </div>
          <div className="w-36">
            <FieldLabel htmlFor="obs-status" showOptionalHint={false}>
              Status
            </FieldLabel>
            <TextSelect
              id="obs-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All</option>
              <option value="SUCCEEDED">Succeeded</option>
              <option value="FAILED">Failed</option>
              <option value="PARTIAL">Partial</option>
              <option value="RUNNING">Running</option>
            </TextSelect>
          </div>
          <div className="w-44">
            <FieldLabel htmlFor="obs-execution" showOptionalHint={false}>
              Execution type
            </FieldLabel>
            <TextSelect
              id="obs-execution"
              value={executionType}
              onChange={(event) => setExecutionType(event.target.value)}
            >
              <option value="BUSINESS">Business</option>
              <option value="">All types</option>
              <option value="EVALUATION">Evaluation</option>
              <option value="CANDIDATE_TEST">Candidate test</option>
              <option value="DEBUG_REPLAY">Debug replay</option>
            </TextSelect>
          </div>
          <PrimaryButton
            type="button"
            onClick={() => {
              void refreshList().catch((err) =>
                setError(
                  err instanceof ApiError ? err.message : 'Refresh failed',
                ),
              )
            }}
          >
            Apply
          </PrimaryButton>
        </div>

        {traces.length === 0 ? (
          <EmptyState
            icon={Activity}
            title="No traces match these filters"
            description="Run an Intelligent Intake conversation or clear filters to populate observability."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="of-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Workflow</th>
                  <th>Type</th>
                  <th>Request</th>
                  <th>Status</th>
                  <th>Duration</th>
                  <th>LLM</th>
                  <th>Tokens</th>
                  <th>CAD</th>
                </tr>
              </thead>
              <tbody>
                {traces.map((trace) => (
                  <tr
                    key={trace.id}
                    ref={(node) => {
                      rowRefs.current[trace.id] = node
                    }}
                    tabIndex={0}
                    className={`cursor-pointer focus:outline-none focus:ring-2 focus:ring-of-primary/30 ${
                      selectedId === trace.id ? 'bg-of-primary-soft/40' : ''
                    }`}
                    onClick={() => {
                      returnFocusId.current = trace.id
                      setSelectedId(trace.id)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        returnFocusId.current = trace.id
                        setSelectedId(trace.id)
                      }
                    }}
                  >
                    <td className="whitespace-nowrap">
                      {formatDateTime(trace.startedAt)}
                    </td>
                    <td>{workflowLabel(trace.workflowName)}</td>
                    <td>
                      <Badge tone={executionTypeTone(trace.executionType)}>
                        {executionTypeLabel(trace.executionType)}
                      </Badge>
                    </td>
                    <td className="of-mono-id">
                      {trace.request?.publicId ?? '—'}
                    </td>
                    <td>
                      <Badge tone={aiStatusTone(trace.status)}>
                        {aiStatusLabel(trace.status)}
                      </Badge>
                    </td>
                    <td>{formatDurationMs(trace.durationMs)}</td>
                    <td>{trace.llmCallCount}</td>
                    <td>{trace.inputTokens + trace.outputTokens}</td>
                    <td>{formatCad(trace.estimatedCostCad)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <SideDrawer
        open={Boolean(selectedId)}
        size="xl"
        title="Trace detail"
        subtitle={
          detail
            ? `${workflowLabel(detail.workflowName)} · ${detail.correlationId}`
            : 'Loading…'
        }
        onClose={closeDrawer}
        headerActions={
          detail ? (
            <Link
              className="inline-flex"
              to={`/admin/debugger?traceId=${detail.id}`}
            >
              <PrimaryButton type="button" className="!px-3 !py-2 text-xs">
                Open AI Debugger
              </PrimaryButton>
            </Link>
          ) : null
        }
      >
        {!detail ? (
          <p className="text-sm text-of-ink-muted">Loading trace…</p>
        ) : (
          <>
            <Tabs
              tabs={DETAIL_TABS}
              value={detailTab}
              onChange={setDetailTab}
              ariaLabel="Trace detail sections"
            />

            <TabPanel id="overview" active={detailTab === 'overview'} className="pt-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-of-ink-muted">Status</dt>
                  <dd className="mt-0.5">
                    <Badge tone={aiStatusTone(detail.status)}>
                      {aiStatusLabel(detail.status)}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Workflow</dt>
                  <dd className="mt-0.5 font-medium text-of-ink">
                    {workflowLabel(detail.workflowName)}
                  </dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Request</dt>
                  <dd className="mt-0.5">{detail.request?.publicId ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Trace ID</dt>
                  <dd className="mt-0.5 break-all of-mono-id">{detail.id}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Prompt version</dt>
                  <dd className="mt-0.5">{detail.promptVersion ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Model configuration</dt>
                  <dd className="mt-0.5">{detail.modelConfigVersion ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Duration</dt>
                  <dd className="mt-0.5">{formatDurationMs(detail.durationMs)}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Time to first response</dt>
                  <dd className="mt-0.5">
                    {formatDurationMs(detail.timeToFirstVisibleMs)}
                  </dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Agent</dt>
                  <dd className="mt-0.5">{agentLabel(detail.agentName)}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Execution type</dt>
                  <dd className="mt-0.5">
                    <Badge tone={executionTypeTone(detail.executionType)}>
                      {executionTypeLabel(detail.executionType)}
                    </Badge>
                  </dd>
                </div>
              </dl>
            </TabPanel>

            <TabPanel id="execution" active={detailTab === 'execution'} className="pt-4">
              <div className="grid gap-4 xl:grid-cols-5">
                <div className="space-y-2 xl:col-span-3">
                  <p className="m-0 text-sm font-semibold text-of-ink">
                    Execution spans
                  </p>
                  {waterfall.map((span) => (
                    <button
                      key={span.id}
                      type="button"
                      onClick={() => setSelectedSpanId(span.id)}
                      className={`block w-full rounded-lg border px-3 py-2 text-left ${
                        selectedSpanId === span.id
                          ? 'border-of-primary bg-of-primary-soft/30'
                          : 'border-of-border'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-of-ink">
                          {span.name}
                        </span>
                        <span className="text-xs text-of-ink-muted">
                          {formatDurationMs(span.durationMs)}
                        </span>
                      </div>
                      <div className="relative h-2 rounded-full bg-of-canvas">
                        <div
                          className={`absolute top-0 h-2 rounded-full ${
                            span.operationType === 'llm'
                              ? 'bg-of-primary'
                              : 'bg-of-ink-muted/50'
                          }`}
                          style={{
                            left: `${span.leftPct}%`,
                            width: `${span.widthPct}%`,
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
                <div className="xl:col-span-2">
                  <p className="mb-2 m-0 text-sm font-semibold text-of-ink">
                    Span detail
                  </p>
                  {selectedSpan ? (
                    <dl className="space-y-2 text-sm">
                      <div>
                        <dt className="text-of-ink-muted">Name</dt>
                        <dd className="font-medium text-of-ink">
                          {selectedSpan.name}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-of-ink-muted">Type</dt>
                        <dd>{selectedSpan.operationType}</dd>
                      </div>
                      <div>
                        <dt className="text-of-ink-muted">Model</dt>
                        <dd>{selectedSpan.model ?? '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-of-ink-muted">Prompt version</dt>
                        <dd>{selectedSpan.promptVersion ?? '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-of-ink-muted">Duration</dt>
                        <dd>{formatDurationMs(selectedSpan.durationMs)}</dd>
                      </div>
                      <div>
                        <dt className="text-of-ink-muted">Status</dt>
                        <dd>
                          <Badge tone={aiStatusTone(selectedSpan.status)}>
                            {aiStatusLabel(selectedSpan.status)}
                          </Badge>
                          {selectedSpan.retryAttempt > 0
                            ? ` · retry ${selectedSpan.retryAttempt}`
                            : ''}
                        </dd>
                      </div>
                      {selectedSpan.errorSanitized ? (
                        <div>
                          <dt className="text-of-ink-muted">Error</dt>
                          <dd className="text-of-danger">
                            {selectedSpan.errorSanitized}
                          </dd>
                        </div>
                      ) : null}
                    </dl>
                  ) : (
                    <p className="text-sm text-of-ink-muted">Select a span.</p>
                  )}
                </div>
              </div>
            </TabPanel>

            <TabPanel id="usage" active={detailTab === 'usage'} className="pt-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-of-ink-muted">LLM calls</dt>
                  <dd>{detail.llmCallCount}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Input tokens</dt>
                  <dd>{detail.inputTokens}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Output tokens</dt>
                  <dd>{detail.outputTokens}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Cached input tokens</dt>
                  <dd>{detail.cachedInputTokens}</dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Estimated CAD cost</dt>
                  <dd>{formatCad(detail.estimatedCostCad)}</dd>
                </div>
                {selectedSpan ? (
                  <>
                    <div>
                      <dt className="text-of-ink-muted">Selected span tokens</dt>
                      <dd>
                        in {selectedSpan.inputTokens} / out{' '}
                        {selectedSpan.outputTokens} / cached{' '}
                        {selectedSpan.cachedInputTokens}
                        {selectedSpan.reasoningTokens
                          ? ` / reasoning ${selectedSpan.reasoningTokens}`
                          : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-of-ink-muted">Selected span CAD</dt>
                      <dd>{formatCad(selectedSpan.estimatedCostCad)}</dd>
                    </div>
                  </>
                ) : null}
              </dl>
            </TabPanel>

            <TabPanel
              id="validation"
              active={detailTab === 'validation'}
              className="pt-4"
            >
              <div className="space-y-3 text-sm">
                <div>
                  <p className="m-0 text-of-ink-muted">Error category</p>
                  <p className="mt-1 m-0 font-medium text-of-ink">
                    {detail.errorCategory ?? 'None'}
                  </p>
                </div>
                {detail.spans.some((span) => span.errorSanitized) ? (
                  <div className="space-y-2">
                    <p className="m-0 font-semibold text-of-ink">
                      Span validation / errors
                    </p>
                    {detail.spans
                      .filter((span) => span.errorSanitized)
                      .map((span) => (
                        <div
                          key={span.id}
                          className="rounded-lg border border-of-border bg-of-canvas px-3 py-2"
                        >
                          <p className="m-0 font-medium text-of-ink">{span.name}</p>
                          <p className="mt-1 m-0 text-of-danger">
                            {span.errorSanitized}
                          </p>
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="m-0 text-of-ink-muted">
                    No validation diagnostics recorded for this trace.
                  </p>
                )}
              </div>
            </TabPanel>
          </>
        )}
      </SideDrawer>
    </div>
  )
}
