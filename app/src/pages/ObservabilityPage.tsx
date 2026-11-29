import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { Badge } from '../components/ui/Badge'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
} from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'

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
  status: string
  durationMs: number | null
  llmCallCount: number
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  estimatedCostCad: number | null
  correlationId: string
  request: { id: string; publicId: string } | null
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

function formatCad(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'Unavailable'
  return `CA$${value.toFixed(4)}`
}

function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return `${value} ms`
}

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
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [apiOk, setApiOk] = useState<boolean | null>(null)
  const [dbOk, setDbOk] = useState<boolean | null>(null)
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({})
  const returnFocusId = useRef<string | null>(null)

  async function refreshList() {
    const params = new URLSearchParams()
    if (query.trim()) params.set('q', query.trim())
    if (status) params.set('status', status)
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
  }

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

  function closeDrawer() {
    const focusId = returnFocusId.current ?? selectedId
    setSelectedId(null)
    setDetail(null)
    setSelectedSpanId(null)
    if (focusId) {
      requestAnimationFrame(() => {
        rowRefs.current[focusId]?.focus()
      })
    }
  }

  useEffect(() => {
    if (!selectedId) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') closeDrawer()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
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
    return <p className="text-sm text-of-ink-muted">Loading observability…</p>
  }

  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'execution', label: 'Execution' },
    { id: 'usage', label: 'Usage' },
    { id: 'validation', label: 'Validation' },
  ]

  return (
    <div className="space-y-5">
      <PageHeader description="AI execution traces, token usage, estimated CAD cost, and application health." />

      {error ? (
        <p className="text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      <Panel>
        <PanelHeader
          title="Application health"
          description="Runtime connectivity for the OperateFlow API and database."
        />
        <div className="flex flex-wrap gap-2">
          <Badge tone={apiOk ? 'success' : 'danger'}>
            API {apiOk ? 'Healthy' : 'Down'}
          </Badge>
          <Badge tone={dbOk ? 'success' : 'danger'}>
            Database {dbOk ? 'Ready' : 'Down'}
          </Badge>
        </div>
      </Panel>

      {overview ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Traces', String(overview.totalTraces)],
            ['Succeeded / Failed', `${overview.succeeded} / ${overview.failed}`],
            ['LLM calls', String(overview.llmCalls)],
            ['Tokens', String(overview.totalTokens)],
            ['Cached tokens', String(overview.cachedInputTokens)],
            ['Cache utilization', `${overview.cacheUtilization}%`],
            ['Est. CAD cost', formatCad(overview.estimatedCostCad)],
            [
              'Avg / p95 latency',
              `${formatMs(overview.averageLatencyMs)} / ${formatMs(overview.p95LatencyMs)}`,
            ],
          ].map(([label, value]) => (
            <Panel key={label}>
              <p className="text-xs font-semibold tracking-[0.06em] text-of-ink-muted uppercase">
                {label}
              </p>
              <p className="mt-2 text-xl font-semibold text-of-ink">{value}</p>
            </Panel>
          ))}
        </div>
      ) : null}

      {overview ? (
        <p className="text-xs text-of-ink-muted">{overview.pricingNote}</p>
      ) : null}

      <Panel>
        <PanelHeader title="Traces" />
        <div className="mb-4 grid gap-3 md:grid-cols-3">
          <div>
            <FieldLabel htmlFor="obs-q">Search</FieldLabel>
            <TextInput
              id="obs-q"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Correlation ID or request"
            />
          </div>
          <div>
            <FieldLabel htmlFor="obs-status">Status</FieldLabel>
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
          <div className="flex items-end">
            <button
              type="button"
              className="rounded-lg bg-of-primary px-4 py-2.5 text-sm font-semibold text-white"
              onClick={() => {
                void refreshList().catch((err) =>
                  setError(
                    err instanceof ApiError ? err.message : 'Refresh failed',
                  ),
                )
              }}
            >
              Apply filters
            </button>
          </div>
        </div>

        {traces.length === 0 ? (
          <p className="text-sm text-of-ink-muted">
            No AI traces yet. Run an Intelligent Intake conversation to populate
            observability.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="text-xs tracking-wide text-of-ink-muted uppercase">
                <tr>
                  <th className="px-2 py-2">Time</th>
                  <th className="px-2 py-2">Workflow</th>
                  <th className="px-2 py-2">Request</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Duration</th>
                  <th className="px-2 py-2">LLM</th>
                  <th className="px-2 py-2">Tokens</th>
                  <th className="px-2 py-2">CAD</th>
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
                    className={`cursor-pointer border-t border-of-border hover:bg-of-canvas focus:outline-none focus:ring-2 focus:ring-of-primary/30 ${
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
                    <td className="px-2 py-2 whitespace-nowrap">
                      {new Date(trace.startedAt).toLocaleString()}
                    </td>
                    <td className="px-2 py-2">{trace.workflowName}</td>
                    <td className="px-2 py-2">
                      {trace.request?.publicId ?? '—'}
                    </td>
                    <td className="px-2 py-2">
                      <Badge
                        tone={
                          trace.status === 'SUCCEEDED'
                            ? 'success'
                            : trace.status === 'FAILED'
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        {trace.status}
                      </Badge>
                    </td>
                    <td className="px-2 py-2">{formatMs(trace.durationMs)}</td>
                    <td className="px-2 py-2">{trace.llmCallCount}</td>
                    <td className="px-2 py-2">
                      {trace.inputTokens + trace.outputTokens}
                    </td>
                    <td className="px-2 py-2">
                      {formatCad(trace.estimatedCostCad)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {selectedId ? (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30">
          <button
            type="button"
            className="h-full flex-1 cursor-default"
            aria-label="Close trace detail"
            onClick={closeDrawer}
          />
          <aside
            className="flex h-full w-full max-w-[min(100vw,72vw)] flex-col border-l border-of-border bg-of-surface shadow-of-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Trace detail"
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-of-border px-5 py-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-of-ink">Trace detail</p>
                <p className="mt-1 truncate text-xs text-of-ink-muted">
                  {detail
                    ? `${detail.workflowName} · ${detail.correlationId}`
                    : 'Loading…'}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {detail ? (
                  <Link
                    className="inline-flex"
                    to={`/admin/debugger?traceId=${detail.id}`}
                  >
                    <PrimaryButton type="button" className="!px-3 !py-2 text-xs">
                      Open AI Debugger
                    </PrimaryButton>
                  </Link>
                ) : null}
                <SecondaryButton
                  type="button"
                  onClick={closeDrawer}
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </SecondaryButton>
              </div>
            </div>

            <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-of-border px-5 py-2">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                    detailTab === tab.id
                      ? 'bg-of-primary-soft text-of-primary'
                      : 'text-of-ink-muted hover:bg-of-canvas'
                  }`}
                  onClick={() => setDetailTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {!detail ? (
                <p className="text-sm text-of-ink-muted">Loading trace…</p>
              ) : null}

              {detail && detailTab === 'overview' ? (
                <dl className="grid gap-3 sm:grid-cols-2 text-sm">
                  <div>
                    <dt className="text-of-ink-muted">Status</dt>
                    <dd className="font-medium text-of-ink">{detail.status}</dd>
                  </div>
                  <div>
                    <dt className="text-of-ink-muted">Workflow</dt>
                    <dd>{detail.workflowName}</dd>
                  </div>
                  <div>
                    <dt className="text-of-ink-muted">Request</dt>
                    <dd>{detail.request?.publicId ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-of-ink-muted">Trace ID</dt>
                    <dd className="break-all">{detail.id}</dd>
                  </div>
                  <div>
                    <dt className="text-of-ink-muted">Prompt version</dt>
                    <dd>{detail.promptVersion ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-of-ink-muted">Model configuration</dt>
                    <dd>{detail.modelConfigVersion ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-of-ink-muted">Duration</dt>
                    <dd>{formatMs(detail.durationMs)}</dd>
                  </div>
                  <div>
                    <dt className="text-of-ink-muted">Time to first response</dt>
                    <dd>{formatMs(detail.timeToFirstVisibleMs)}</dd>
                  </div>
                  <div>
                    <dt className="text-of-ink-muted">Agent</dt>
                    <dd>{detail.agentName ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-of-ink-muted">Execution type</dt>
                    <dd>{detail.executionType ?? '—'}</dd>
                  </div>
                </dl>
              ) : null}

              {detail && detailTab === 'execution' ? (
                <div className="grid gap-4 xl:grid-cols-5">
                  <div className="xl:col-span-3 space-y-2">
                    <p className="text-sm font-semibold text-of-ink">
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
                            {formatMs(span.durationMs)}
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
                    <p className="mb-2 text-sm font-semibold text-of-ink">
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
                          <dd>{formatMs(selectedSpan.durationMs)}</dd>
                        </div>
                        <div>
                          <dt className="text-of-ink-muted">Status</dt>
                          <dd>
                            {selectedSpan.status}
                            {selectedSpan.retryAttempt > 0
                              ? ` · retry ${selectedSpan.retryAttempt}`
                              : ''}
                          </dd>
                        </div>
                        {selectedSpan.errorSanitized ? (
                          <div>
                            <dt className="text-of-ink-muted">Error</dt>
                            <dd className="text-rose-700">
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
              ) : null}

              {detail && detailTab === 'usage' ? (
                <dl className="grid gap-3 sm:grid-cols-2 text-sm">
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
              ) : null}

              {detail && detailTab === 'validation' ? (
                <div className="space-y-3 text-sm">
                  <div>
                    <p className="text-of-ink-muted">Error category</p>
                    <p className="font-medium text-of-ink">
                      {detail.errorCategory ?? 'None'}
                    </p>
                  </div>
                  {detail.spans.some((span) => span.errorSanitized) ? (
                    <div className="space-y-2">
                      <p className="font-semibold text-of-ink">
                        Span validation / errors
                      </p>
                      {detail.spans
                        .filter((span) => span.errorSanitized)
                        .map((span) => (
                          <div
                            key={span.id}
                            className="rounded-lg border border-of-border bg-of-canvas px-3 py-2"
                          >
                            <p className="font-medium text-of-ink">{span.name}</p>
                            <p className="mt-1 text-rose-700">
                              {span.errorSanitized}
                            </p>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <p className="text-of-ink-muted">
                      No validation diagnostics recorded for this trace.
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  )
}
