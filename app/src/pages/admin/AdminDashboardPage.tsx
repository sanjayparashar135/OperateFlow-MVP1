import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ClipboardCheck,
  MessageSquareWarning,
} from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { MetricCard, MetricStrip } from '../../components/admin/MetricCard'
import { EmptyState } from '../../components/ui/EmptyState'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { SecondaryButton } from '../../components/ui/Field'
import {
  agentLabel,
  aiStatusLabel,
  aiStatusTone,
  debugCaptureLabel,
  formatCad,
  formatCompactNumber,
  formatDurationMs,
  isLegacyAgent,
  versionStatusTone,
} from '../../lib/admin-display'
import { formatDateTime } from '../../lib/format'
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
    return [...ids]
      .sort((a, b) => {
        const legacyDelta = Number(isLegacyAgent(a)) - Number(isLegacyAgent(b))
        if (legacyDelta !== 0) return legacyDelta
        return agentLabel(a).localeCompare(agentLabel(b))
      })
      .map((agentId) => {
        const config = dashboard.activeModelConfigs.find(
          (item) => item.agentId === agentId,
        )
        const prompt = dashboard.activePromptVersions.find(
          (item) => item.agentId === agentId,
        )
        return {
          agentId,
          name: agentLabel(agentId),
          legacy: isLegacyAgent(agentId),
          model: config?.model ?? '—',
          reasoningEffort: config?.reasoningEffort ?? '—',
          configVersion: config?.version ?? '—',
          promptVersion: prompt?.version ?? '—',
        }
      })
  }, [dashboard])

  const successRate = useMemo(() => {
    if (!dashboard || dashboard.traces.total === 0) return null
    return (dashboard.traces.succeeded / dashboard.traces.total) * 100
  }, [dashboard])

  return (
    <div className="of-page space-y-5">
      <PageHeader
        description="Execution health, active configuration, and improvement signals for the last 14 days."
        actions={
          <>
            <Link to="/admin/observability">
              <SecondaryButton type="button" className="!px-3 !py-2 text-xs">
                Inspect traces
              </SecondaryButton>
            </Link>
            <Link to="/admin/evaluations">
              <SecondaryButton type="button" className="!px-3 !py-2 text-xs">
                Run evaluation
              </SecondaryButton>
            </Link>
            <Link to="/admin/prompts">
              <SecondaryButton type="button" className="!px-3 !py-2 text-xs">
                Manage prompts
              </SecondaryButton>
            </Link>
          </>
        }
      />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      {!dashboard ? (
        <p className="text-sm text-of-ink-muted">Loading administrator metrics…</p>
      ) : dashboard.traces.total === 0 ? (
        <Panel>
          <EmptyState
            icon={Activity}
            title="No AI executions in the current window"
            description="Operational metrics appear after Intelligent Intake or evaluation runs produce traces."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link to="/admin/evaluations">
                  <SecondaryButton type="button">Open evaluations</SecondaryButton>
                </Link>
                <Link to="/admin/observability">
                  <SecondaryButton type="button">Open observability</SecondaryButton>
                </Link>
              </div>
            }
          />
        </Panel>
      ) : (
        <>
          <MetricStrip>
            <MetricCard
              emphasize
              label="AI executions"
              value={formatCompactNumber(dashboard.traces.total)}
              hint={`${dashboard.windowDays}-day window · ${dashboard.traces.business} business / ${dashboard.traces.evaluation} evaluation`}
            />
            <MetricCard
              emphasize
              label="Success rate"
              value={
                successRate == null ? '—' : `${successRate.toFixed(1)}%`
              }
              hint={`${dashboard.traces.succeeded} succeeded · ${dashboard.traces.failed} failed · ${dashboard.traces.partial} partial`}
            />
            <MetricCard
              emphasize
              label="P95 latency"
              value={formatDurationMs(dashboard.traces.p95LatencyMs)}
              hint={`Average ${formatDurationMs(dashboard.traces.averageLatencyMs)}`}
            />
            <MetricCard
              emphasize
              label="Estimated AI cost"
              value={formatCad(dashboard.traces.estimatedCostCad)}
              hint="CAD estimate from persisted usage"
            />
          </MetricStrip>

          <div className="grid gap-4 xl:grid-cols-5">
            <Panel className="xl:col-span-3">
              <PanelHeader title="Execution detail" />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <MetricCard
                  label="Input tokens"
                  value={formatCompactNumber(dashboard.traces.inputTokens)}
                />
                <MetricCard
                  label="Output tokens"
                  value={formatCompactNumber(dashboard.traces.outputTokens)}
                />
                <MetricCard
                  label="Cached tokens"
                  value={formatCompactNumber(dashboard.traces.cachedInputTokens)}
                />
                <MetricCard
                  label="Running"
                  value={formatCompactNumber(dashboard.traces.running ?? 0)}
                />
                <MetricCard
                  label="Time to first response"
                  value={formatDurationMs(
                    dashboard.traces.averageTimeToFirstVisibleMs,
                  )}
                />
                <MetricCard
                  label="Status mix"
                  value={`${dashboard.traces.succeeded} / ${dashboard.traces.partial} / ${dashboard.traces.failed}`}
                  hint="Succeeded / Partial / Failed"
                />
              </div>
              <p className="mt-3 m-0 text-xs text-of-ink-muted">
                Succeeded + Partial + Failed + Running = AI executions. Partial
                means recoverable validation or persistence issues, not hard
                failures. {dashboard.pricingNote}
              </p>
            </Panel>

            <Panel className="xl:col-span-2">
              <PanelHeader title="System readiness" />
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-of-ink-secondary">OpenAI credentials</span>
                  <Badge tone={dashboard.openaiConfigured ? 'success' : 'danger'}>
                    {dashboard.openaiConfigured ? 'Configured' : 'Not configured'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-of-ink-secondary">Debug capture</span>
                  <span className="font-medium text-of-ink">
                    {debugCaptureLabel(dashboard.debugCapture.mode)} ·{' '}
                    {dashboard.debugCapture.retentionDays}d
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-of-ink-secondary">
                    <MessageSquareWarning className="h-3.5 w-3.5" aria-hidden />
                    Open feedback
                  </span>
                  <Link
                    to="/admin/feedback"
                    className="font-medium text-of-primary hover:underline"
                  >
                    {dashboard.openFeedbackCount}
                  </Link>
                </div>
                <div className="border-t border-of-border pt-3">
                  <p className="m-0 text-xs font-medium uppercase tracking-wide text-of-ink-muted">
                    Latest evaluation
                  </p>
                  {dashboard.recentEvaluation ? (
                    <div className="mt-2 space-y-1">
                      <Link
                        className="font-medium text-of-primary hover:underline"
                        to={`/admin/evaluations/${dashboard.recentEvaluation.id}`}
                      >
                        {dashboard.recentEvaluation.name}
                      </Link>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={aiStatusTone(dashboard.recentEvaluation.status)}
                        >
                          {aiStatusLabel(dashboard.recentEvaluation.status)}
                        </Badge>
                        <span className="text-xs text-of-ink-muted">
                          {formatDateTime(dashboard.recentEvaluation.createdAt)}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 m-0 text-of-ink-muted">
                      No evaluation runs yet.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 border-t border-of-border pt-3">
                  <Link to="/admin/health">
                    <SecondaryButton type="button" className="!px-3 !py-1.5 text-xs">
                      System health
                    </SecondaryButton>
                  </Link>
                  <Link to="/admin/debugger">
                    <SecondaryButton type="button" className="!px-3 !py-1.5 text-xs">
                      AI debugger
                    </SecondaryButton>
                  </Link>
                  <Link to="/admin/config">
                    <SecondaryButton type="button" className="!px-3 !py-1.5 text-xs">
                      AI configuration
                    </SecondaryButton>
                  </Link>
                </div>
              </div>
            </Panel>
          </div>

          <Panel>
            <PanelHeader
              title="Active agents, models & prompts"
              description="Published runtime configuration. Legacy agents remain visible but are visually secondary."
              action={
                <Link to="/admin/config">
                  <SecondaryButton type="button" className="!px-3 !py-1.5 text-xs">
                    Manage configuration
                  </SecondaryButton>
                </Link>
              }
            />
            {agentRows.length === 0 ? (
              <EmptyState
                icon={AlertTriangle}
                title="No active agent configuration"
                description="Publish a prompt and model configuration to populate this inventory."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="of-table min-w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-of-border text-xs text-of-ink-muted">
                      <th className="py-2 pr-3 font-medium">Agent</th>
                      <th className="py-2 pr-3 font-medium">Model</th>
                      <th className="py-2 pr-3 font-medium">Reasoning</th>
                      <th className="py-2 pr-3 font-medium">Config version</th>
                      <th className="py-2 font-medium">Prompt version</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agentRows.map((row) => (
                      <tr
                        key={row.agentId}
                        className={`border-b border-of-border/70 ${
                          row.legacy ? 'opacity-70' : ''
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-of-ink">
                              {row.name}
                            </span>
                            {row.legacy ? (
                              <Badge tone="neutral">Legacy</Badge>
                            ) : (
                              <Badge tone="ai">Active</Badge>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 text-of-ink-secondary">
                          {row.model}
                        </td>
                        <td className="py-2.5 pr-3 text-of-ink-secondary">
                          {row.reasoningEffort}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge tone={versionStatusTone('PUBLISHED')}>
                            {row.configVersion}
                          </Badge>
                        </td>
                        <td className="py-2.5">
                          <Badge tone="primary">{row.promptVersion}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel>
            <PanelHeader
              title="Operational workspaces"
              description="Navigate into monitoring and continuous-improvement tools."
            />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                {
                  to: '/admin/observability',
                  title: 'Observability',
                  description: 'Trace executions, latency, and cost.',
                  icon: Activity,
                },
                {
                  to: '/admin/evaluations',
                  title: 'Evaluations',
                  description: 'Quality scenarios and run history.',
                  icon: ClipboardCheck,
                },
                {
                  to: '/admin/feedback',
                  title: 'Feedback',
                  description: 'Issues, proposed fixes, and resolution.',
                  icon: MessageSquareWarning,
                },
                {
                  to: '/admin/health',
                  title: 'System health',
                  description: 'API, database, and AI connectivity.',
                  icon: AlertTriangle,
                },
              ].map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="rounded-xl border border-of-border px-4 py-3 transition hover:border-of-primary/40 hover:bg-of-primary-soft/20"
                >
                  <item.icon
                    className="mb-2 h-4 w-4 text-of-primary"
                    aria-hidden
                  />
                  <p className="m-0 text-sm font-semibold text-of-ink">
                    {item.title}
                  </p>
                  <p className="mt-1 m-0 text-xs text-of-ink-muted">
                    {item.description}
                  </p>
                </Link>
              ))}
            </div>
          </Panel>
        </>
      )}
    </div>
  )
}
