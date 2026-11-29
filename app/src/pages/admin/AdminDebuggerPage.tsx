import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
} from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'

interface DebugSpan {
  id: string
  name: string
  operationType: string
  model: string | null
  promptVersion: string | null
  modelConfigVersion: string | null
  durationMs: number | null
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  reasoningTokens: number
  metadata: unknown
  debugCapture: {
    requestPayload: unknown
    responsePayload: unknown
    validationSummary: unknown
    persistenceSummary: unknown
    captureUnavailable: boolean
    unavailableReason: string | null
    redactionApplied: boolean
  } | null
}

interface DebugBundle {
  trace: {
    id: string
    workflowName: string
    executionType: string
    status: string
    promptVersion: string | null
    modelConfigVersion: string | null
    timeToFirstVisibleMs: number | null
    estimatedCostCad: number | null
    durationMs: number | null
  }
  spans: DebugSpan[]
}

interface RecentTrace {
  id: string
  startedAt: string
  workflowName: string
  executionType: string
  agentName: string | null
  status: string
  request: { id: string; publicId: string } | null
  promptVersion: string | null
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.left = '-9999px'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

function formatCompactJson(value: unknown): string {
  if (value == null) return 'Unavailable'
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function JsonBlock({
  value,
  label,
  wrap,
}: {
  value: unknown
  label: string
  wrap: boolean
}) {
  const text = formatCompactJson(value)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [expanded, setExpanded] = useState(false)

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-xs font-semibold text-of-ink-muted uppercase">
          {label}
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="text-xs text-of-ink-secondary underline"
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? 'Collapse' : 'Expand'}
          </button>
          {value != null ? (
            <button
              type="button"
              className="text-xs text-of-primary underline"
              onClick={() => {
                void copyTextToClipboard(text).then((ok) => {
                  setCopyState(ok ? 'copied' : 'failed')
                  window.setTimeout(() => setCopyState('idle'), 1600)
                })
              }}
            >
              {copyState === 'copied'
                ? 'Copied'
                : copyState === 'failed'
                  ? 'Copy failed'
                  : 'Copy'}
            </button>
          ) : null}
        </div>
      </div>
      <pre
        className={`overflow-auto rounded-lg bg-of-canvas p-3 text-xs text-of-ink ${
          expanded ? 'max-h-[36rem]' : 'max-h-72'
        } ${wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}
      >
        {text}
      </pre>
    </div>
  )
}

function statusTone(status: string): 'success' | 'danger' | 'warning' | 'neutral' {
  if (status === 'SUCCEEDED') return 'success'
  if (status === 'FAILED') return 'danger'
  if (status === 'PARTIAL' || status === 'RUNNING') return 'warning'
  return 'neutral'
}

export function AdminDebuggerPage() {
  const [params, setParams] = useSearchParams()
  const [traceId, setTraceId] = useState(params.get('traceId') ?? '')
  const [bundle, setBundle] = useState<DebugBundle | null>(null)
  const [spanId, setSpanId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [replayBusy, setReplayBusy] = useState(false)
  const [replayResult, setReplayResult] = useState<unknown>(null)
  const [recent, setRecent] = useState<RecentTrace[]>([])
  const [recentError, setRecentError] = useState<string | null>(null)
  const [wrapJson, setWrapJson] = useState(true)

  async function load(id: string) {
    if (!id.trim()) return
    setError(null)
    setReplayResult(null)
    try {
      const data = await apiRequest<{ debugger: DebugBundle }>(
        `/api/v1/admin/ai/debug/traces/${id}`,
      )
      setBundle(data.debugger)
      const firstLlm =
        data.debugger.spans.find((s) => s.operationType === 'llm')?.id ??
        data.debugger.spans[0]?.id ??
        ''
      setSpanId(firstLlm)
      setTraceId(id)
      setParams({ traceId: id })
    } catch (err) {
      setBundle(null)
      setError(err instanceof ApiError ? err.message : 'Unable to load debugger')
    }
  }

  useEffect(() => {
    const initial = params.get('traceId')
    if (initial) void load(initial)
    void (async () => {
      try {
        const data = await apiRequest<{ traces: RecentTrace[] }>(
          '/api/v1/observability/traces?limit=20',
        )
        setRecent(data.traces)
      } catch (err) {
        setRecentError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load recent interactions',
        )
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const selected = useMemo(
    () => bundle?.spans.find((span) => span.id === spanId) ?? null,
    [bundle, spanId],
  )

  const persistenceRows = useMemo(() => {
    const summary = selected?.debugCapture?.persistenceSummary as
      | {
          before?: {
            projectValues?: Record<string, unknown>
            flows?: Array<Record<string, unknown>>
            fieldResolution?: Record<string, unknown>
            unresolvedFields?: string[]
            intakeReady?: boolean
          }
          after?: {
            projectValues?: Record<string, unknown>
            flows?: Array<Record<string, unknown>>
            fieldResolution?: Record<string, unknown>
            unresolvedFields?: string[]
            intakeReady?: boolean
          }
          aiProposed?: {
            projectUpdates?: Array<{ fieldKey: string; value: unknown }>
            flowOperations?: Array<Record<string, unknown>>
            pendingFlowDiscoveries?: Array<Record<string, unknown>>
            unknownFields?: unknown
            intakeReady?: boolean
          }
          applySummary?: {
            appliedProjectKeys?: string[]
            appliedFlowKeys?: string[]
            rejected?: string[]
            skipped?: string[]
            errors?: string[]
          }
          serverReadiness?: Record<string, unknown>
        }
      | undefined
    if (!summary) return []

    const rows: Array<{
      field: string
      before: unknown
      aiProposed: unknown
      saved: unknown
      status: string
      reason: string
    }> = []

    const beforeProject = summary.before?.projectValues ?? {}
    const afterProject = summary.after?.projectValues ?? beforeProject
    const proposed = new Map(
      (summary.aiProposed?.projectUpdates ?? []).map((item) => [
        item.fieldKey,
        item.value,
      ]),
    )
    const projectKeys = new Set([
      ...Object.keys(beforeProject),
      ...Object.keys(afterProject),
      ...proposed.keys(),
      ...(summary.applySummary?.appliedProjectKeys ?? []),
    ])
    for (const field of projectKeys) {
      const aiProposed = proposed.get(field)
      const applied = summary.applySummary?.appliedProjectKeys?.includes(field)
      const rejected = summary.applySummary?.rejected?.some((r) => r.includes(field))
      const skipped = summary.applySummary?.skipped?.some((r) => r.includes(field))
      let status = 'unchanged'
      let reason = ''
      if (applied) status = 'saved'
      else if (rejected) {
        status = 'rejected'
        reason =
          summary.applySummary?.errors?.find((e) => e.includes(field)) ??
          'Validation rejected'
      } else if (skipped) {
        status = 'skipped'
        reason =
          summary.applySummary?.skipped?.find((e) => e.includes(field)) ?? ''
      } else if (aiProposed !== undefined) status = 'proposed'
      rows.push({
        field: `project.${field}`,
        before: beforeProject[field] ?? '',
        aiProposed: aiProposed ?? '',
        saved: afterProject[field] ?? '',
        status,
        reason,
      })
    }

    const beforeFlows = summary.before?.flows ?? []
    const afterFlows = summary.after?.flows ?? beforeFlows
    const maxFlows = Math.max(beforeFlows.length, afterFlows.length)
    for (let i = 0; i < maxFlows; i += 1) {
      const beforeFlow = beforeFlows[i]
      const afterFlow = afterFlows[i]
      const label = String(afterFlow?.flowKey ?? beforeFlow?.flowKey ?? `flow-${i}`)
      rows.push({
        field: `flow.${label}`,
        before: beforeFlow
          ? `${beforeFlow.platform ?? '—'} / ${beforeFlow.requestType ?? '—'}`
          : '',
        aiProposed:
          summary.aiProposed?.flowOperations?.find(
            (op) => op.flowKey === label || (!op.flowKey && i === 0),
          ) ?? '',
        saved: afterFlow
          ? `${afterFlow.platform ?? '—'} / ${afterFlow.requestType ?? '—'}`
          : '',
        status: afterFlow ? 'saved' : beforeFlow ? 'unchanged' : 'proposed',
        reason: '',
      })
    }

    if (summary.before?.fieldResolution || summary.after?.fieldResolution) {
      rows.push({
        field: 'fieldResolution',
        before: summary.before?.fieldResolution ?? '',
        aiProposed: summary.aiProposed?.unknownFields ?? '',
        saved: summary.after?.fieldResolution ?? '',
        status: 'info',
        reason: `Unresolved after: ${(summary.after?.unresolvedFields ?? []).join(', ') || 'none'}`,
      })
    }

    if (summary.serverReadiness) {
      rows.push({
        field: 'serverReadiness',
        before: summary.before?.intakeReady ?? '',
        aiProposed: summary.aiProposed?.intakeReady ?? '',
        saved: summary.after?.intakeReady ?? summary.serverReadiness.intakeReady,
        status: 'info',
        reason: 'Server-computed five-field readiness',
      })
    }

    if ((summary.aiProposed?.pendingFlowDiscoveries ?? []).length > 0) {
      rows.push({
        field: 'pendingFlowDiscoveries',
        before: '',
        aiProposed: summary.aiProposed?.pendingFlowDiscoveries,
        saved: '',
        status: 'proposed',
        reason: 'Structural pending discoveries',
      })
    }

    return rows
  }, [selected])

  async function onReplay() {
    if (!bundle) return
    setReplayBusy(true)
    setError(null)
    try {
      const data = await apiRequest<{ replay: unknown }>(
        '/api/v1/admin/ai/debug/replay',
        {
          method: 'POST',
          body: JSON.stringify({
            traceId: bundle.trace.id,
            spanId: selected?.id,
            confirmPaidCall: true,
          }),
        },
      )
      setReplayResult(data.replay)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Replay failed')
    } finally {
      setReplayBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader description="Inspect captured model requests, responses, validation, and persistence outcomes." />

      <div className="grid gap-4 xl:grid-cols-5">
        <Panel className="xl:col-span-2">
          <PanelHeader
            title="Recent interactions"
            description="Select a captured trace or paste a Trace ID."
          />
          {recentError ? (
            <p className="text-sm text-rose-700">{recentError}</p>
          ) : null}
          <div className="mb-4 flex flex-wrap items-end gap-2">
            <div className="min-w-[12rem] flex-1">
              <FieldLabel htmlFor="traceId">Trace ID</FieldLabel>
              <TextInput
                id="traceId"
                value={traceId}
                onChange={(e) => setTraceId(e.target.value)}
                placeholder="Paste an observability trace id"
              />
            </div>
            <PrimaryButton type="button" onClick={() => void load(traceId.trim())}>
              Inspect
            </PrimaryButton>
          </div>
          {error ? <p className="mb-3 text-sm text-red-700">{error}</p> : null}
          <div className="max-h-[28rem] space-y-2 overflow-y-auto">
            {recent.length === 0 && !recentError ? (
              <p className="text-sm text-of-ink-muted">No recent traces yet.</p>
            ) : null}
            {recent.map((trace) => {
              const active = bundle?.trace.id === trace.id
              return (
                <button
                  key={trace.id}
                  type="button"
                  onClick={() => void load(trace.id)}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition ${
                    active
                      ? 'border-of-primary bg-of-primary-soft'
                      : 'border-of-border bg-of-canvas hover:border-of-primary/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="m-0 truncate text-sm font-medium text-of-ink">
                        {trace.workflowName}
                      </p>
                      <p className="m-0 truncate text-xs text-of-ink-muted">
                        {trace.agentName ?? '—'} ·{' '}
                        {trace.request?.publicId ?? 'No request'}
                      </p>
                    </div>
                    <Badge tone={statusTone(trace.status)}>{trace.status}</Badge>
                  </div>
                  <p className="mt-1 m-0 text-[11px] text-of-ink-muted">
                    {new Date(trace.startedAt).toLocaleString()}
                  </p>
                </button>
              )
            })}
          </div>
        </Panel>

        <div className="min-w-0 space-y-4 xl:col-span-3">
          {!bundle ? (
            <Panel>
              <p className="text-sm text-of-ink-muted">
                Select a recent interaction or inspect a Trace ID to open debugger
                details.
              </p>
            </Panel>
          ) : (
            <>
              <Panel>
                <PanelHeader
                  title={bundle.trace.workflowName}
                  description={`${bundle.trace.executionType} · ${bundle.trace.id}`}
                  action={
                    <PrimaryButton
                      type="button"
                      disabled={replayBusy || !selected?.debugCapture}
                      onClick={() => void onReplay()}
                    >
                      {replayBusy ? 'Replaying…' : 'Replay (paid)'}
                    </PrimaryButton>
                  }
                />
                <div className="grid gap-2 text-sm sm:grid-cols-2">
                  <p className="m-0">
                    Status:{' '}
                    <Badge tone={statusTone(bundle.trace.status)}>
                      {bundle.trace.status}
                    </Badge>
                  </p>
                  <p className="m-0">
                    Prompt: {bundle.trace.promptVersion ?? '—'}
                  </p>
                  <p className="m-0">
                    Config: {bundle.trace.modelConfigVersion ?? '—'}
                  </p>
                  <p className="m-0">
                    Model: {selected?.model ?? '—'}
                  </p>
                  <p className="m-0">
                    TTFT:{' '}
                    {bundle.trace.timeToFirstVisibleMs == null
                      ? '—'
                      : `${(bundle.trace.timeToFirstVisibleMs / 1000).toFixed(2)} s`}
                  </p>
                  <p className="m-0">
                    Est. CAD:{' '}
                    {bundle.trace.estimatedCostCad == null
                      ? '—'
                      : `CA$${bundle.trace.estimatedCostCad.toFixed(4)}`}
                  </p>
                </div>
                <div className="mt-3 max-w-md">
                  <FieldLabel htmlFor="span">LLM / span</FieldLabel>
                  <TextSelect
                    id="span"
                    value={spanId}
                    onChange={(e) => setSpanId(e.target.value)}
                  >
                    {bundle.spans.map((span) => (
                      <option key={span.id} value={span.id}>
                        {span.name} ({span.operationType})
                      </option>
                    ))}
                  </TextSelect>
                </div>
              </Panel>

              {selected ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="m-0 text-sm font-medium text-of-ink">
                      Capture panels
                    </p>
                    <SecondaryButton
                      type="button"
                      className="!px-3 !py-1.5 text-xs"
                      onClick={() => setWrapJson((current) => !current)}
                    >
                      {wrapJson ? 'Disable wrap' : 'Enable wrap'}
                    </SecondaryButton>
                  </div>
                  <div className="grid gap-4 lg:grid-cols-2">
                    <Panel>
                      <PanelHeader title="Request" />
                      {!selected.debugCapture ? (
                        <p className="text-sm text-of-ink-muted">
                          Debug data is unavailable. Enable debug capture and re-run
                          the interaction.
                        </p>
                      ) : selected.debugCapture.captureUnavailable ? (
                        <p className="text-sm text-of-ink-muted">
                          {selected.debugCapture.unavailableReason ??
                            'Debug capture unavailable for this span.'}
                        </p>
                      ) : (
                        <JsonBlock
                          wrap={wrapJson}
                          label={
                            selected.debugCapture.redactionApplied
                              ? 'Captured request (redacted)'
                              : 'Captured request'
                          }
                          value={selected.debugCapture.requestPayload}
                        />
                      )}
                    </Panel>
                    <Panel>
                      <PanelHeader title="Response" />
                      <JsonBlock
                        wrap={wrapJson}
                        label="Captured response"
                        value={selected.debugCapture?.responsePayload}
                      />
                    </Panel>
                    <Panel>
                      <PanelHeader title="Validation" />
                      <JsonBlock
                        wrap={wrapJson}
                        label="Validation summary"
                        value={selected.debugCapture?.validationSummary}
                      />
                    </Panel>
                    <Panel>
                      <PanelHeader title="Persistence comparison" />
                      {persistenceRows.length === 0 ? (
                        <JsonBlock
                          wrap={wrapJson}
                          label="Persistence summary"
                          value={selected.debugCapture?.persistenceSummary}
                        />
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="min-w-full table-fixed text-left text-xs">
                            <thead>
                              <tr className="border-b border-of-border text-of-ink-muted">
                                <th className="w-[18%] py-2 pr-2 font-medium">Field</th>
                                <th className="w-[18%] py-2 pr-2 font-medium">Before</th>
                                <th className="w-[22%] py-2 pr-2 font-medium">
                                  AI proposed
                                </th>
                                <th className="w-[18%] py-2 pr-2 font-medium">Saved</th>
                                <th className="w-[12%] py-2 pr-2 font-medium">Status</th>
                                <th className="w-[12%] py-2 font-medium">Reason</th>
                              </tr>
                            </thead>
                            <tbody>
                              {persistenceRows.map((row) => (
                                <tr
                                  key={row.field}
                                  className="border-b border-of-border/70 align-top"
                                >
                                  <td className="py-2 pr-2 font-medium break-words">
                                    {row.field}
                                  </td>
                                  <td className="py-2 pr-2 break-words">
                                    {typeof row.before === 'object'
                                      ? formatCompactJson(row.before)
                                      : String(row.before)}
                                  </td>
                                  <td className="py-2 pr-2 break-words">
                                    {typeof row.aiProposed === 'object'
                                      ? formatCompactJson(row.aiProposed)
                                      : String(row.aiProposed)}
                                  </td>
                                  <td className="py-2 pr-2 break-words">
                                    {typeof row.saved === 'object'
                                      ? formatCompactJson(row.saved)
                                      : String(row.saved)}
                                  </td>
                                  <td className="py-2 pr-2">{row.status}</td>
                                  <td className="py-2 break-words">{row.reason}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </Panel>
                  </div>
                </>
              ) : null}

              {replayResult ? (
                <Panel>
                  <PanelHeader title="Replay comparison" />
                  <JsonBlock
                    wrap={wrapJson}
                    label="Replay result"
                    value={replayResult}
                  />
                </Panel>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
