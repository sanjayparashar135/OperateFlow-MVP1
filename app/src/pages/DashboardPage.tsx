import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Inbox, Plus } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { PrimaryButton } from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'
import { getHomePath } from '../lib/home-path'
import {
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'

interface Summary {
  draftCount: number
  submittedCount: number
  pendingAssessmentCount: number
  partiallyEstimatedCount: number
  estimationCompleteCount: number
  totalEstimatedHours: number
  roleView: string
  recentRequests: Array<{
    id: string
    publicId: string
    status: string
    completenessPercent: number
    totalEstimatedHours?: number | null
    projectName?: string | null
    serviceNowNumber?: string | null
    jiraIssueKeys: string[]
    updatedAt: string
    submittedAt?: string | null
  }>
}

export function DashboardPage() {
  const { permissions } = useAuth()
  const navigate = useNavigate()
  const [summary, setSummary] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (permissions?.canAccessAdminWorkspace) return
    let cancelled = false
    async function load() {
      try {
        const summaryData = await apiRequest<{ summary: Summary }>(
          '/api/v1/dashboard/summary',
        )
        if (!cancelled) setSummary(summaryData.summary)
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Unable to load dashboard',
          )
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [permissions?.canAccessAdminWorkspace])

  if (permissions?.canAccessAdminWorkspace) {
    return <Navigate to={getHomePath(permissions)} replace />
  }

  const isRequester = Boolean(permissions?.canCreateDraft)
  const recent = summary?.recentRequests ?? []

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Dashboard"
          description={
            isRequester
              ? 'Track your integration requests and their progress.'
              : 'Monitor submitted integration requests and estimation progress.'
          }
        />
        {isRequester ? (
          <PrimaryButton type="button" onClick={() => navigate('/intake')}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            New Request
          </PrimaryButton>
        ) : null}
      </div>

      {error ? (
        <p className="text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {isRequester ? (
          <>
            <MetricCard
              label="Draft Requests"
              value={summary?.draftCount}
              hint="Saved drafts not yet submitted"
            />
            <MetricCard
              label="Submitted Requests"
              value={summary?.submittedCount}
              hint="All requests past draft"
            />
            <MetricCard
              label="Pending Assessment"
              value={summary?.pendingAssessmentCount}
              hint="Submitted and awaiting or in assessment"
            />
            <MetricCard
              label="Estimation Complete"
              value={summary?.estimationCompleteCount}
              hint="All flows fully estimated"
            />
          </>
        ) : (
          <>
            <MetricCard
              label="Submitted Requests"
              value={summary?.submittedCount}
              hint="All submitted project requests"
            />
            <MetricCard
              label="Pending Assessment"
              value={summary?.pendingAssessmentCount}
              hint="Awaiting or in architect assessment"
            />
            <MetricCard
              label="Partially Estimated"
              value={summary?.partiallyEstimatedCount}
              hint="Some flows estimated"
            />
            <MetricCard
              label="Estimation Complete"
              value={summary?.estimationCompleteCount}
              hint="All flows fully estimated"
            />
          </>
        )}
      </div>

      <Panel>
        <PanelHeader title="Recent Requests" />
        {recent.length > 0 ? (
          <ul className="divide-y divide-of-border">
            {recent.map((item) => {
              const isDraft = item.status === 'DRAFT'
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-of-ink">
                      {item.projectName ?? 'Untitled project'}
                    </p>
                    <p className="mt-0.5 text-xs text-of-ink-muted">
                      {item.publicId}
                      {' · '}
                      {isDraft
                        ? `Updated ${new Date(item.updatedAt).toLocaleString()}`
                        : item.submittedAt
                          ? `Submitted ${new Date(item.submittedAt).toLocaleString()}`
                          : `Updated ${new Date(item.updatedAt).toLocaleString()}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={projectStatusTone(item.status)}>
                      {projectStatusLabel(item.status)}
                    </Badge>
                    {isDraft ? (
                      <Link
                        to={`/intake/${item.id}`}
                        className="text-sm font-medium text-of-primary hover:underline"
                      >
                        Resume
                      </Link>
                    ) : (
                      <Link
                        to={`/requests/${item.id}`}
                        className="text-sm font-medium text-of-primary hover:underline"
                      >
                        View
                      </Link>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <EmptyState
            icon={Inbox}
            title="No requests yet"
            description={
              isRequester
                ? 'Start a new integration request when you are ready. Your drafts and submitted work will appear here.'
                : 'Submitted integration requests will appear here as they become available.'
            }
            action={
              isRequester ? (
                <PrimaryButton type="button" onClick={() => navigate('/intake')}>
                  New Request
                </PrimaryButton>
              ) : undefined
            }
          />
        )}
      </Panel>
    </div>
  )
}

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string
  value: number | undefined
  hint: string
}) {
  return (
    <Panel>
      <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
        {label}
      </p>
      <p className="mt-2 text-3xl font-semibold text-of-ink">
        {value ?? '—'}
      </p>
      <p className="mt-2 text-xs text-of-ink-muted">{hint}</p>
    </Panel>
  )
}
