import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { SecondaryButton } from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'

interface Dashboard {
  windowDays: number
  traces: {
    total: number
    succeeded: number
    failed: number
    partial: number
    running?: number
    business: number
    evaluation: number
    averageLatencyMs: number | null
    p95LatencyMs: number | null
    averageTimeToFirstVisibleMs: number | null
    inputTokens: number
    outputTokens: number
    cachedInputTokens: number
    estimatedCostCad: number | null
  }
  activePromptVersions: Array<{ agentId: string; version: string }>
  activeModelConfigs: Array<{
    agentId: string
    version: string
    model: string
    reasoningEffort: string
  }>
  recentEvaluation: {
    id: string
    name: string
    status: string
    summaryMetrics: unknown
    createdAt: string
  } | null
  openFeedbackCount: number
  debugCapture: { mode: string; retentionDays: number }
  pricingNote: string
  openaiConfigured: boolean
}

function formatSeconds(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return '—'
  return `${(ms / 1000).toFixed(2)} s`
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string
  value: string | number | null | undefined
  hint?: string
}) {
  return (
    <div className="rounded-xl border border-of-border bg-of-surface px-3.5 py-3 shadow-sm">
      <p className="m-0 text-xs font-medium text-of-ink-muted">{label}</p>
      <p className="mt-1 m-0 text-xl font-semibold tracking-tight text-of-ink">
        {value === null || value === undefined || value === '' ? '—' : value}
      </p>
      {hint ? <p className="mt-1 m-0 text-[11px] text-of-ink-muted">{hint}</p> : null}
    </div>
  )
}

function agentLabel(agentId: string): string {
  switch (agentId) {
    case 'intent_classification':
      return 'Intent Classification'
    case 'intelligent_intake':
      return 'Intelligent Intake'
    case 'estimation_analysis':
      return 'Estimation Analysis (legacy)'
    case 'request_assessment':
      return 'Request Assessment'
    default:
      return agentId
  }
}

export function AdminDashboardPage() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const data = await apiRequest<{ dashboard: Dashboard }>(
          '/api/v1/admin/ai/dashboard',
        )
        setDashboard(data.dashboard)
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to load dashboard')
      }
    })()
  }, [])

  const agentRows = useMemo(() => {
    if (!dashboard) return []
    const ids = new Set([
      ...dashboard.activeModelConfigs.map((item) => item.agentId),
      ...dashboard.activePromptVersions.map((item) => item.agentId),
    ])
    return [...ids].sort().map((agentId) => {
      const config = dashboard.activeModelConfigs.find(
        (item) => item.agentId === agentId,
      )
      const prompt = dashboard.activePromptVersions.find(
        (item) => item.agentId === agentId,
      )
      return {
        agentId,
        name: agentLabel(agentId),
        model: config?.model ?? '—',
        reasoningEffort: config?.reasoningEffort ?? '—',
        promptVersion: prompt?.version ?? '—',
      }
    })
  }, [dashboard])

  return (
    <div className="space-y-5">
      <PageHeader
        description="AI execution health, active configuration, and improvement signals for the last 14 days."
        actions={
          <>
            <Link to="/admin/evaluations">
              <SecondaryButton type="button" className="!px-3 !py-2 text-xs">
                Run Evaluation
              </SecondaryButton>
            </Link>
            <Link to="/admin/observability">
              <SecondaryButton type="button" className="!px-3 !py-2 text-xs">
                Inspect AI Trace
              </SecondaryButton>
            </Link>
            <Link to="/admin/prompts">
              <SecondaryButton type="button" className="!px-3 !py-2 text-xs">
                Manage Prompts
              </SecondaryButton>
            </Link>
          </>
        }
      />

      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      {!dashboard ? (
        <p className="text-sm text-of-ink-muted">Loading administrator metrics…</p>
      ) : dashboard.traces.total === 0 ? (
        <Panel>
          <PanelHeader
            title="No AI executions in the current window"
            description="Metrics appear after Intelligent Intake or evaluation runs produce traces."
          />
          <div className="flex flex-wrap gap-2">
            <Link className="text-sm text-of-primary underline" to="/admin/evaluations">
              Run evaluations
            </Link>
            <Link className="text-sm text-of-primary underline" to="/admin/observability">
              Open observability
            </Link>
          </div>
        </Panel>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="AI requests"
              value={dashboard.traces.total}
              hint={`${dashboard.windowDays}-day window`}
            />
            <Metric label="Succeeded" value={dashboard.traces.succeeded} />
            <Metric
              label="Partial"
              value={dashboard.traces.partial}
              hint="Non-fatal apply issues — not counted as failures"
            />
            <Metric label="Failed" value={dashboard.traces.failed} />
            <Metric
              label="Running"
              value={dashboard.traces.running ?? 0}
            />
            <Metric
              label="Estimated CAD cost"
              value={
                dashboard.traces.estimatedCostCad == null
                  ? '—'
                  : `CA$${dashboard.traces.estimatedCostCad.toFixed(4)}`
              }
            />
            <Metric
              label="Average latency"
              value={formatSeconds(dashboard.traces.averageLatencyMs)}
            />
            <Metric
              label="p95 latency"
              value={formatSeconds(dashboard.traces.p95LatencyMs)}
            />
            <Metric
              label="Time to first response"
              value={formatSeconds(dashboard.traces.averageTimeToFirstVisibleMs)}
            />
            <Metric
              label="Input tokens"
              value={dashboard.traces.inputTokens.toLocaleString()}
            />
            <Metric
              label="Output tokens"
              value={dashboard.traces.outputTokens.toLocaleString()}
            />
            <Metric
              label="Cached tokens"
              value={dashboard.traces.cachedInputTokens.toLocaleString()}
            />
          </div>

          <p className="m-0 text-xs text-of-ink-muted">
            Status totals reconcile as Succeeded + Partial + Failed + Running = AI
            requests. Partial executions completed with recoverable validation or
            persistence issues and are not treated as failures.
          </p>

          <div className="grid gap-4 xl:grid-cols-5">
            <Panel className="xl:col-span-3">
              <PanelHeader
                title="Active agents & models"
                description="One active prompt and model configuration per agent."
              />
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-of-border text-xs text-of-ink-muted">
                      <th className="py-2 pr-3 font-medium">Agent</th>
                      <th className="py-2 pr-3 font-medium">Model</th>
                      <th className="py-2 pr-3 font-medium">Reasoning</th>
                      <th className="py-2 font-medium">Active prompt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agentRows.map((row) => (
                      <tr key={row.agentId} className="border-b border-of-border/70">
                        <td className="py-2.5 pr-3 font-medium text-of-ink">
                          {row.name}
                        </td>
                        <td className="py-2.5 pr-3 text-of-ink-secondary">{row.model}</td>
                        <td className="py-2.5 pr-3 text-of-ink-secondary">
                          {row.reasoningEffort}
                        </td>
                        <td className="py-2.5">
                          <Badge tone="primary">{row.promptVersion}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-of-ink-muted">{dashboard.pricingNote}</p>
            </Panel>

            <Panel className="xl:col-span-2">
              <PanelHeader title="Improvement workspace" />
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-of-ink-secondary">Open feedback</span>
                  <Badge tone="neutral">{dashboard.openFeedbackCount}</Badge>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-of-ink-secondary">Debug capture</span>
                  <span className="font-medium text-of-ink">
                    {dashboard.debugCapture.mode}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-of-ink-secondary">Debug retention</span>
                  <span className="font-medium text-of-ink">
                    {dashboard.debugCapture.retentionDays} days
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-of-ink-secondary">OpenAI</span>
                  <Badge tone={dashboard.openaiConfigured ? 'success' : 'danger'}>
                    {dashboard.openaiConfigured ? 'Configured' : 'Not configured'}
                  </Badge>
                </div>
                <div className="border-t border-of-border pt-3">
                  <p className="m-0 text-xs font-medium text-of-ink-muted uppercase">
                    Latest evaluation
                  </p>
                  {dashboard.recentEvaluation ? (
                    <p className="mt-1 m-0">
                      <Link
                        className="text-of-primary underline"
                        to={`/admin/evaluations/${dashboard.recentEvaluation.id}`}
                      >
                        {dashboard.recentEvaluation.name}
                      </Link>
                      <span className="text-of-ink-muted">
                        {' '}
                        · {dashboard.recentEvaluation.status}
                      </span>
                    </p>
                  ) : (
                    <p className="mt-1 m-0 text-of-ink-muted">No evaluation runs yet.</p>
                  )}
                </div>
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  )
}
