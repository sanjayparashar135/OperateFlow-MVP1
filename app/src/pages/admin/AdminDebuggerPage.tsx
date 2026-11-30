import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Bug } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { JsonBlock, formatCompactJson } from '../../components/admin/JsonBlock'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
} from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import {
  agentLabel,
  aiStatusLabel,
  aiStatusTone,
  executionTypeLabel,
  executionTypeTone,
  formatCad,
  formatDurationMs,
  workflowLabel,
} from '../../lib/admin-display'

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
  const [listQuery, setListQuery] = useState('')
  const [listStatus, setListStatus] = useState('')
  const [listExecutionType, setListExecutionType] = useState('')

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

  const filteredRecent = useMemo(() => {
    const q = listQuery.trim().toLowerCase()
    return recent.filter((trace) => {
      if (listStatus && trace.status !== listStatus) return false
      if (listExecutionType && trace.executionType !== listExecutionType) {
        return false
      }
      if (!q) return true
      return (
        trace.id.toLowerCase().includes(q) ||
        workflowLabel(trace.workflowName).toLowerCase().includes(q) ||
        (trace.agentName ?? '').toLowerCase().includes(q) ||
        (trace.request?.publicId ?? '').toLowerCase().includes(q) ||
        (trace.promptVersion ?? '').toLowerCase().includes(q)
      )
    })
  }, [recent, listQuery, listStatus, listExecutionType])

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
      const rejected = summary.applySummary?.rejected?.some((r) =>
        r.includes(field),
      )
      const skipped = summary.applySummary?.skipped?.some((r) =>
        r.includes(field),
      )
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
      const label = String(
        afterFlow?.flowKey ?? beforeFlow?.flowKey ?? `flow-${i}`,
      )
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
    <div className="of-page space-y-5">
      <PageHeader description="Inspect captured model requests, responses, validation, and persistence outcomes. Replay is explicit and incurs model cost." />

      <div className="grid gap-4 xl:grid-cols-5">
        <Panel className="xl:col-span-2">
          <PanelHeader
            title="Recent interactions"
            description="Filter recent traces client-side, or paste a Trace ID."
          />
          {recentError ? (
            <p className="mb-3 text-sm text-of-danger" role="alert">
              {recentError}
            </p>
          ) : null}
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <div className="min-w-[10rem] flex-1">
              <FieldLabel htmlFor="traceId" showOptionalHint={false}>
                Trace ID
              </FieldLabel>
              <TextInput
                id="traceId"
                value={traceId}
                onChange={(e) => setTraceId(e.target.value)}
                placeholder="Paste observability trace id"
              />
            </div>
            <PrimaryButton
              type="button"
              onClick={() => void load(traceId.trim())}
            >
              Inspect
            </PrimaryButton>
          </div>
          <div className="mb-3 grid gap-2 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <FieldLabel htmlFor="dbg-q" showOptionalHint={false}>
                Filter list
              </FieldLabel>
              <TextInput
                id="dbg-q"
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
                placeholder="Agent, request, workflow…"
              />
            </div>
            <div>
              <FieldLabel htmlFor="dbg-status" showOptionalHint={false}>
                Status
              </FieldLabel>
              <TextSelect
                id="dbg-status"
                value={listStatus}
                onChange={(e) => setListStatus(e.target.value)}
              >
                <option value="">All</option>
                <option value="SUCCEEDED">Succeeded</option>
                <option value="FAILED">Failed</option>
                <option value="PARTIAL">Partial</option>
                <option value="RUNNING">Running</option>
              </TextSelect>
            </div>
            <div className="sm:col-span-2">
              <FieldLabel htmlFor="dbg-type" showOptionalHint={false}>
                Execution type
              </FieldLabel>
              <TextSelect
                id="dbg-type"
                value={listExecutionType}
                onChange={(e) => setListExecutionType(e.target.value)}
              >
                <option value="">All types</option>
                <option value="BUSINESS">Business</option>
                <option value="EVALUATION">Evaluation</option>
                <option value="CANDIDATE_TEST">Candidate test</option>
                <option value="DEBUG_REPLAY">Debug replay</option>
              </TextSelect>
            </div>
          </div>
          {error ? (
            <p className="mb-3 text-sm text-of-danger" role="alert">
              {error}
            </p>
          ) : null}
          <div className="max-h-[32rem] space-y-2 overflow-y-auto">
            {filteredRecent.length === 0 && !recentError ? (
              <EmptyState
                icon={Bug}
                title="No matching interactions"
                description="Adjust filters or run an AI workflow to capture traces."
              />
            ) : null}
            {filteredRecent.map((trace) => {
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
                        {workflowLabel(trace.workflowName)}
                      </p>
                      <p className="m-0 truncate text-xs text-of-ink-muted">
                        {agentLabel(trace.agentName)} ·{' '}
                        {trace.request?.publicId ?? 'No request'}
                      </p>
                    </div>
                    <Badge tone={aiStatusTone(trace.status)}>
                      {aiStatusLabel(trace.status)}
                    </Badge>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Badge tone={executionTypeTone(trace.executionType)}>
                      {executionTypeLabel(trace.executionType)}
                    </Badge>
                    <span className="text-[11px] text-of-ink-muted">
                      {formatDateTime(trace.startedAt)}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </Panel>

        <div className="min-w-0 space-y-4 xl:col-span-3">
          {!bundle ? (
            <Panel>
              <EmptyState
                icon={Bug}
                title="Select an interaction"
                description="Choose a recent trace or inspect a Trace ID to open debugger detail."
              />
            </Panel>
          ) : (
            <>
              <Panel>
                <PanelHeader
                  title={workflowLabel(bundle.trace.workflowName)}
                  description={`${executionTypeLabel(bundle.trace.executionType)} · ${bundle.trace.id}`}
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
                <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <p className="m-0 text-xs text-of-ink-muted">Status</p>
                    <div className="mt-1">
                      <Badge tone={aiStatusTone(bundle.trace.status)}>
                        {aiStatusLabel(bundle.trace.status)}
                      </Badge>
                    </div>
                  </div>
                  <div>
                    <p className="m-0 text-xs text-of-ink-muted">Prompt version</p>
                    <p className="mt-1 m-0 font-medium text-of-ink">
                      {bundle.trace.promptVersion ?? '—'}
                    </p>
                  </div>
                  <div>
                    <p className="m-0 text-xs text-of-ink-muted">
                      Model configuration
                    </p>
                    <p className="mt-1 m-0 font-medium text-of-ink">
                      {bundle.trace.modelConfigVersion ?? '—'}
                    </p>
                  </div>
                  <div>
                    <p className="m-0 text-xs text-of-ink-muted">Model</p>
                    <p className="mt-1 m-0 font-medium text-of-ink">
                      {selected?.model ?? '—'}
                    </p>
                  </div>
                  <div>
                    <p className="m-0 text-xs text-of-ink-muted">
                      Time to first response
                    </p>
                    <p className="mt-1 m-0 font-medium text-of-ink">
                      {formatDurationMs(bundle.trace.timeToFirstVisibleMs)}
                    </p>
                  </div>
                  <div>
                    <p className="m-0 text-xs text-of-ink-muted">Est. CAD</p>
                    <p className="mt-1 m-0 font-medium text-of-ink">
                      {formatCad(bundle.trace.estimatedCostCad)}
                    </p>
                  </div>
                </div>
                <p className="mt-3 m-0 text-xs text-of-ink-muted">
                  Replay re-invokes the model with the captured request and is never
                  automatic. Sensitive values may be redacted in captures.
                </p>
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
                          Debug data is unavailable. Enable debug capture and
                          re-run the interaction.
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
                          <table className="of-table table-fixed text-xs">
                            <thead>
                              <tr>
                                <th className="w-[18%]">Field</th>
                                <th className="w-[18%]">Before</th>
                                <th className="w-[22%]">AI proposed</th>
                                <th className="w-[18%]">Saved</th>
                                <th className="w-[12%]">Status</th>
                                <th className="w-[12%]">Reason</th>
                              </tr>
                            </thead>
                            <tbody>
                              {persistenceRows.map((row) => (
                                <tr key={row.field}>
                                  <td className="break-words font-medium">
                                    {row.field}
                                  </td>
                                  <td className="break-words">
                                    {typeof row.before === 'object'
                                      ? formatCompactJson(row.before)
                                      : String(row.before)}
                                  </td>
                                  <td className="break-words">
                                    {typeof row.aiProposed === 'object'
                                      ? formatCompactJson(row.aiProposed)
                                      : String(row.aiProposed)}
                                  </td>
                                  <td className="break-words">
                                    {typeof row.saved === 'object'
                                      ? formatCompactJson(row.saved)
                                      : String(row.saved)}
                                  </td>
                                  <td>{row.status}</td>
                                  <td className="break-words">{row.reason}</td>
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
