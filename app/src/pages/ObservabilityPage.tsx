import { useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../components/layout/PageHeader'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { Badge } from '../components/ui/Badge'
import { FieldLabel, TextInput, TextSelect } from '../components/ui/Field'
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
}

interface TraceDetail {
  id: string
  correlationId: string
  workflowName: string
  status: string
  startedAt: string
  endedAt: string | null
  durationMs: number | null
  llmCallCount: number
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  estimatedCostCad: number | null
  request: { id: string; publicId: string } | null
  spans: TraceSpan[]
}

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
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [apiOk, setApiOk] = useState<boolean | null>(null)
  const [dbOk, setDbOk] = useState<boolean | null>(null)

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
      })
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Failed to load trace'),
      )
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

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <PageHeader
        title="Observability"
        description="AI execution traces, token usage, estimated CAD cost, and application health."
      />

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
                    className={`cursor-pointer border-t border-of-border hover:bg-of-canvas ${
                      selectedId === trace.id ? 'bg-of-primary-soft/40' : ''
                    }`}
                    onClick={() => setSelectedId(trace.id)}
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

      {detail ? (
        <div className="grid gap-4 xl:grid-cols-5">
          <Panel className="xl:col-span-3">
            <PanelHeader
              title="Trace detail"
              description={`${detail.workflowName} · ${detail.correlationId}`}
            />
            <div className="mb-4 flex flex-wrap gap-3 text-sm text-of-ink-muted">
              <span>Status: {detail.status}</span>
              <span>Duration: {formatMs(detail.durationMs)}</span>
              <span>
                Tokens: {detail.inputTokens + detail.outputTokens} (cached{' '}
                {detail.cachedInputTokens})
              </span>
              <span>Est. CAD: {formatCad(detail.estimatedCostCad)}</span>
              <span>Request: {detail.request?.publicId ?? '—'}</span>
            </div>

            <div className="space-y-2">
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
          </Panel>

          <Panel className="xl:col-span-2">
            <PanelHeader title="Span detail" />
            {selectedSpan ? (
              <dl className="space-y-2 text-sm">
                <div>
                  <dt className="text-of-ink-muted">Name</dt>
                  <dd className="font-medium text-of-ink">{selectedSpan.name}</dd>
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
                  <dt className="text-of-ink-muted">Tokens</dt>
                  <dd>
                    in {selectedSpan.inputTokens} / out {selectedSpan.outputTokens}{' '}
                    / cached {selectedSpan.cachedInputTokens}
                    {selectedSpan.reasoningTokens
                      ? ` / reasoning ${selectedSpan.reasoningTokens}`
                      : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Est. CAD</dt>
                  <dd>{formatCad(selectedSpan.estimatedCostCad)}</dd>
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
          </Panel>
        </div>
      ) : null}
    </div>
  )
}
