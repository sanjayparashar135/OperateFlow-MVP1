import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ClipboardCheck, Inbox, Plus, Ruler } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { PrimaryButton, SecondaryButton } from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'
import { getHomePath } from '../lib/home-path'
import {
  formatDateTime,
  formatGoLiveDisplay,
  formatHoursLabel,
} from '../lib/format'
import {
  formatRequestType,
  formatTechnology,
} from '../lib/intake-display'
import {
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'

interface DashboardRequestCard {
  id: string
  publicId: string
  status: string
  addressedCount?: number
  totalFieldCount?: number
  intakeReady?: boolean
  totalEstimatedHours?: number | null
  suggestedEffortHours?: number | null
  approvedTotalHours?: number | null
  approvedAt?: string | null
  projectName?: string | null
  expectedGoLiveDate?: string | null
  platforms?: string[]
  requestTypes?: string[]
  serviceNowNumber?: string | null
  jiraIssueKeys: string[]
  updatedAt: string
  submittedAt?: string | null
}

interface Summary {
  draftCount: number
  notStartedDraftCount?: number
  inProgressDraftCount?: number
  submittedCount: number
  pendingAssessmentCount: number
  needsAssessmentCount?: number
  inProgressAssessmentCount?: number
  partiallyEstimatedCount: number
  awaitingRequesterApprovalCount?: number
  revisionRequestedCount?: number
  readyForDeliveryPlanningCount?: number
  estimationCompleteCount: number
  totalEstimatedHours: number
  roleView: string
  awaitingRequesterInput?: DashboardRequestCard[]
  notStartedDrafts?: DashboardRequestCard[]
  undergoingAssessment?: DashboardRequestCard[]
  awaitingYourApproval?: DashboardRequestCard[]
  revisionRequested?: DashboardRequestCard[]
  readyForDeliveryPlanning?: DashboardRequestCard[]
  recentlyApproved?: DashboardRequestCard[]
  needsAssessment?: DashboardRequestCard[]
  assessmentsInProgress?: DashboardRequestCard[]
  recentRequests: DashboardRequestCard[]
}

function effortLabelFor(item: DashboardRequestCard): string | null {
  const hours =
    item.approvedTotalHours ?? item.totalEstimatedHours ?? null
  if (hours == null) {
    return item.suggestedEffortHours != null
      ? `Suggested ${formatHoursLabel(item.suggestedEffortHours)}`
      : null
  }
  if (item.status === 'READY_FOR_DELIVERY_PLANNING') {
    return `Approved ${formatHoursLabel(hours)}`
  }
  return `Estimate ${formatHoursLabel(hours)}`
}

function nextStepFor(item: DashboardRequestCard, role: string): string {
  if (item.status === 'DRAFT') {
    if ((item.addressedCount ?? 0) === 0) return 'Not started'
    if (item.intakeReady) return 'Ready to review'
    return 'Continue intake'
  }
  if (item.status === 'SUBMITTED') {
    return role === 'architect'
      ? 'Begin assessment'
      : 'Awaiting assessment'
  }
  if (item.status === 'ASSESSMENT_IN_PROGRESS') {
    return role === 'architect' ? 'Continue assessment' : 'Assessment in progress'
  }
  if (item.status === 'PARTIALLY_ESTIMATED') {
    return role === 'architect'
      ? 'Finish remaining estimates'
      : 'Partial architect estimate'
  }
  if (
    item.status === 'AWAITING_REQUESTER_APPROVAL' ||
    item.status === 'ESTIMATION_COMPLETE'
  ) {
    return role === 'requester' ? 'Review estimate' : 'Awaiting requester approval'
  }
  if (item.status === 'REVISION_REQUESTED') {
    return role === 'architect' ? 'Address revision feedback' : 'Revision requested'
  }
  if (item.status === 'REASSESSMENT_IN_PROGRESS') {
    return role === 'architect' ? 'Continue reassessment' : 'Reassessment in progress'
  }
  if (item.status === 'READY_FOR_DELIVERY_PLANNING') {
    return role === 'delivery'
      ? 'Plan delivery'
      : 'Ready for delivery planning'
  }
  if (item.status === 'WITHDRAWN') {
    return 'Withdrawn'
  }
  return projectStatusLabel(item.status)
}

function RequestRow({
  item,
  role,
  primaryHref,
  primaryLabel,
  showStatusBadge = true,
  showApprovalDate = false,
}: {
  item: DashboardRequestCard
  role: string
  primaryHref: string
  primaryLabel: string
  showStatusBadge?: boolean
  showApprovalDate?: boolean
}) {
  const tech =
    item.platforms
      ?.map((value) => formatTechnology(value))
      .filter((value) => value !== 'TBD')
      .join(', ') || null
  const type =
    item.requestTypes
      ?.map((value) => formatRequestType(value))
      .filter((value) => value !== 'TBD')
      .join(', ') || null
  const step = nextStepFor(item, role)
  const statusLabel =
    item.status === 'DRAFT' && (item.addressedCount ?? 0) === 0
      ? 'Not started'
      : projectStatusLabel(item.status)
  // Avoid repeating the same status in both badge and supporting text.
  const showStep = showStatusBadge
    ? step.toLowerCase() !== statusLabel.toLowerCase()
    : true
  const effort = effortLabelFor(item)

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 border-b border-of-border/70 py-2.5 last:border-b-0 last:pb-0 first:pt-0">
      <div className="min-w-0 flex-1">
        <p className="of-record-title m-0 truncate">
          {item.projectName?.trim() || 'Untitled project'}
        </p>
        <p className="of-meta mt-0.5 m-0">
          <span className="of-mono-id">{item.publicId}</span>
          {tech ? ` · ${tech}` : ''}
          {type ? ` · ${type}` : ''}
        </p>
        <p className="of-meta mt-1 m-0">
          {showStep ? step : null}
          {item.expectedGoLiveDate
            ? `${showStep ? ' · ' : ''}Go-live ${formatGoLiveDisplay(item.expectedGoLiveDate)}`
            : ''}
          {effort ? `${showStep || item.expectedGoLiveDate ? ' · ' : ''}${effort}` : ''}
          {showApprovalDate && item.approvedAt
            ? ` · Approved ${formatDateTime(item.approvedAt)}`
            : ''}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {showStatusBadge ? (
          <Badge tone={projectStatusTone(item.status)}>{statusLabel}</Badge>
        ) : null}
        <Link
          to={primaryHref}
          className="text-sm font-medium text-of-primary hover:underline"
        >
          {primaryLabel}
        </Link>
      </div>
    </li>
  )
}

function WorkspaceSection({
  title,
  count,
  items,
  emptyTitle,
  role,
  hrefFor,
  labelFor,
  showStatusBadge = true,
  showApprovalDate = false,
  children,
}: {
  title: string
  count?: number
  items: DashboardRequestCard[]
  emptyTitle: string
  role: string
  hrefFor: (item: DashboardRequestCard) => string
  labelFor: (item: DashboardRequestCard) => string
  showStatusBadge?: boolean
  showApprovalDate?: boolean
  children?: ReactNode
}) {
  const displayCount = count ?? items.length

  return (
    <Panel>
      <PanelHeader title={title} count={displayCount} />
      {items.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {items.map((item) => (
            <RequestRow
              key={item.id}
              item={item}
              role={role}
              primaryHref={hrefFor(item)}
              primaryLabel={labelFor(item)}
              showStatusBadge={showStatusBadge}
              showApprovalDate={showApprovalDate}
            />
          ))}
        </ul>
      ) : (
        <EmptyState title={emptyTitle} compact icon={Inbox} />
      )}
      {children}
    </Panel>
  )
}

export function DashboardPage() {
  const { permissions, user } = useAuth()
  const navigate = useNavigate()
  const [summary, setSummary] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [myAssignmentCount, setMyAssignmentCount] = useState<number | null>(null)
  const [escalationCount, setEscalationCount] = useState<number | null>(null)
  const [opsWorkCount, setOpsWorkCount] = useState<number | null>(null)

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

  useEffect(() => {
    let cancelled = false
    async function loadRoleQueues() {
      try {
        if (user?.role === 'DEVELOPER' && permissions?.canExecuteDelivery) {
          const data = await apiRequest<{ items: unknown[] }>(
            '/api/v1/delivery/my-assignments',
          )
          if (!cancelled) setMyAssignmentCount(data.items.length)
        }
        if (
          user?.role === 'DEVELOPMENT_LEAD' &&
          permissions?.canHandleEscalations
        ) {
          const data = await apiRequest<{ items: unknown[] }>(
            '/api/v1/delivery/lead-escalations',
          )
          if (!cancelled) {
            setEscalationCount(
              data.items.filter(
                (item) =>
                  item &&
                  typeof item === 'object' &&
                  'status' in item &&
                  (item as { status: string }).status !== 'RESOLVED',
              ).length,
            )
          }
        }
        if (
          user?.role === 'OPERATIONS_LEAD' &&
          permissions?.canExecuteOperations
        ) {
          const data = await apiRequest<{ items: unknown[] }>(
            '/api/v1/delivery/ops-work',
          )
          if (!cancelled) setOpsWorkCount(data.items.length)
        }
      } catch {
        // Role queues are supplemental; dashboard summary remains primary.
      }
    }
    void loadRoleQueues()
    return () => {
      cancelled = true
    }
  }, [permissions, user?.role])

  if (permissions?.canAccessAdminWorkspace) {
    return <Navigate to={getHomePath(permissions, user?.role)} replace />
  }

  const isRequester = Boolean(permissions?.canCreateDraft)
  const isArchitect = Boolean(permissions?.canAssessRequests)
  const isDeveloper = user?.role === 'DEVELOPER'
  const isOpsLead = user?.role === 'OPERATIONS_LEAD'
  const isDevLead = user?.role === 'DEVELOPMENT_LEAD'
  const isDelivery =
    !isRequester &&
    !isArchitect &&
    !isDeveloper &&
    !isOpsLead &&
    Boolean(permissions?.canPlanDelivery || permissions?.canReadSubmitted)
  const role = isArchitect
    ? 'architect'
    : isRequester
      ? 'requester'
      : 'delivery'

  const draftItems = summary?.awaitingRequesterInput ?? []
  const notStartedItems = summary?.notStartedDrafts ?? []
  const draftCount = draftItems.length + notStartedItems.length
  const awaitingApprovalItems = summary?.awaitingYourApproval ?? []
  const revisionItems = summary?.revisionRequested ?? []
  const readyForDeliveryItems =
    summary?.readyForDeliveryPlanning ?? summary?.recentlyApproved ?? []
  const architectInProgress = (summary?.assessmentsInProgress ?? []).filter(
    (item) =>
      item.status !== 'REVISION_REQUESTED' &&
      item.status !== 'REASSESSMENT_IN_PROGRESS',
  )

  return (
    <div className="of-page space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          description={
            isRequester
              ? 'Continue intake, track assessment, and approve finalized estimates.'
              : isArchitect
                ? 'Prioritize assessments, revisions, and estimate finalization.'
                : 'Review requests ready for delivery planning.'
          }
        />
        {isRequester ? (
          <PrimaryButton type="button" onClick={() => navigate('/intake')}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            New Request
          </PrimaryButton>
        ) : isArchitect ? (
          <PrimaryButton type="button" onClick={() => navigate('/architect')}>
            <Ruler className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Open Architect Workbench
          </PrimaryButton>
        ) : (
          <SecondaryButton type="button" onClick={() => navigate('/requests')}>
            <ClipboardCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Browse requests
          </SecondaryButton>
        )}
      </div>

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      {isRequester ? (
        <div className="space-y-5">
          <Panel>
            <PanelHeader title="Draft Requests" count={draftCount} />
            {draftItems.length > 0 ? (
              <ul className="m-0 list-none p-0">
                {draftItems.map((item) => (
                  <RequestRow
                    key={item.id}
                    item={item}
                    role={role}
                    primaryHref={`/intake/${item.id}`}
                    primaryLabel="Continue"
                    showStatusBadge={false}
                  />
                ))}
              </ul>
            ) : null}
            {notStartedItems.length > 0 ? (
              <div
                className={
                  draftItems.length > 0
                    ? 'mt-3 border-t border-of-border pt-3'
                    : undefined
                }
              >
                <p className="of-meta m-0 mb-2 font-medium text-of-ink-secondary">
                  Not started ({notStartedItems.length})
                </p>
                <ul className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-1 p-0 sm:grid-cols-2 xl:grid-cols-3">
                  {notStartedItems.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 py-1"
                    >
                      <span className="of-meta of-mono-id m-0">
                        {item.publicId}
                      </span>
                      <Link
                        to={`/intake/${item.id}`}
                        className="text-xs font-medium text-of-primary hover:underline"
                      >
                        Resume
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {draftItems.length === 0 && notStartedItems.length === 0 ? (
              <EmptyState title="No draft requests" compact icon={Inbox} />
            ) : null}
          </Panel>

          <WorkspaceSection
            title="Awaiting Your Approval"
            items={awaitingApprovalItems}
            emptyTitle="No estimates awaiting your approval"
            role={role}
            hrefFor={(item) => `/requests/${item.id}`}
            labelFor={() => 'Review Estimate'}
          />

          <div className="grid items-start gap-5 xl:grid-cols-2">
            <WorkspaceSection
              title="Pending Assessment"
              items={summary?.undergoingAssessment ?? []}
              emptyTitle="Nothing pending assessment"
              role={role}
              hrefFor={(item) => `/requests/${item.id}`}
              labelFor={() => 'View'}
            />
            <WorkspaceSection
              title="Ready for Delivery Planning"
              items={readyForDeliveryItems}
              emptyTitle="No approved estimates yet"
              role={role}
              hrefFor={(item) => `/requests/${item.id}`}
              labelFor={() => 'View'}
            />
          </div>
        </div>
      ) : null}

      {isArchitect ? (
        <div className="space-y-5">
          <div className="grid items-start gap-5 xl:grid-cols-2">
            <WorkspaceSection
              title="Pending Assessment"
              items={summary?.needsAssessment ?? []}
              emptyTitle="Queue clear"
              role={role}
              hrefFor={(item) => `/architect/${item.id}`}
              labelFor={() => 'Assess'}
              showStatusBadge={false}
            />
            <WorkspaceSection
              title="Assessments in Progress"
              items={architectInProgress}
              emptyTitle="No assessments in progress"
              role={role}
              hrefFor={(item) => `/architect/${item.id}`}
              labelFor={() => 'Continue'}
              showStatusBadge={false}
            />
          </div>
          <WorkspaceSection
            title="Revision Requested"
            items={revisionItems}
            emptyTitle="No revision requests"
            role={role}
            hrefFor={(item) => `/architect/${item.id}`}
            labelFor={() => 'Revise'}
          />
          <WorkspaceSection
            title="Ready for Delivery Planning"
            items={readyForDeliveryItems}
            emptyTitle="No recent requester approvals"
            role={role}
            hrefFor={(item) => `/architect/${item.id}`}
            labelFor={() => 'Open'}
          />
        </div>
      ) : null}

      {isDeveloper ? (
        <Panel>
          <PanelHeader
            title="My assignments"
            description="Open your assigned delivery work to update progress."
            action={
              <SecondaryButton type="button" onClick={() => navigate('/my-assignments')}>
                Open My Assignments
              </SecondaryButton>
            }
          />
          <p className="m-0 text-sm text-of-ink-secondary">
            {myAssignmentCount == null
              ? 'Loading assignments…'
              : myAssignmentCount === 0
                ? 'No active assignments.'
                : `${myAssignmentCount} active assignment${myAssignmentCount === 1 ? '' : 's'}.`}
          </p>
        </Panel>
      ) : null}

      {isDevLead ? (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <Panel>
            <PanelHeader
              title="Escalations"
              action={
                <SecondaryButton type="button" onClick={() => navigate('/escalations')}>
                  Open Escalations
                </SecondaryButton>
              }
            />
            <p className="m-0 text-sm text-of-ink-secondary">
              {escalationCount == null
                ? 'Loading…'
                : `${escalationCount} open escalation${escalationCount === 1 ? '' : 's'}.`}
            </p>
          </Panel>
          <Panel>
            <PanelHeader
              title="Delivery work"
              action={
                <SecondaryButton type="button" onClick={() => navigate('/delivery-work')}>
                  Open Delivery Work
                </SecondaryButton>
              }
            />
            <p className="m-0 text-sm text-of-ink-secondary">
              Review assigned delivery work across the team.
            </p>
          </Panel>
        </div>
      ) : null}

      {isOpsLead ? (
        <Panel>
          <PanelHeader
            title="Operations work"
            description="Flows ready for SIT, UAT, production confirmation, or closure."
            action={
              <SecondaryButton type="button" onClick={() => navigate('/operations-work')}>
                Open Operations Work
              </SecondaryButton>
            }
          />
          <p className="m-0 text-sm text-of-ink-secondary">
            {opsWorkCount == null
              ? 'Loading…'
              : opsWorkCount === 0
                ? 'No operations work queued.'
                : `${opsWorkCount} flow${opsWorkCount === 1 ? '' : 's'} in operations.`}
          </p>
        </Panel>
      ) : null}

      {isDelivery ? (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <WorkspaceSection
            title="Ready for Delivery Planning"
            items={readyForDeliveryItems}
            emptyTitle="No requests ready for delivery planning"
            role={role}
            hrefFor={(item) => `/requests/${item.id}`}
            labelFor={() => 'View'}
            showApprovalDate
          />
          <WorkspaceSection
            title="Pending Assessment"
            items={summary?.undergoingAssessment ?? []}
            emptyTitle="Nothing pending assessment"
            role={role}
            hrefFor={(item) => `/requests/${item.id}`}
            labelFor={() => 'View'}
          />
        </div>
      ) : null}

      {!summary && !error ? (
        <p className="text-sm text-of-ink-muted">Loading workspace…</p>
      ) : null}

      {summary &&
      isRequester === false &&
      isArchitect === false &&
      readyForDeliveryItems.length === 0 &&
      (summary.undergoingAssessment?.length ?? 0) === 0 &&
      (summary.recentRequests?.length ?? 0) === 0 ? (
        <EmptyState
          icon={Inbox}
          title="No requests yet"
          description="Submitted integration requests will appear here as they become available."
          compact
        />
      ) : null}
    </div>
  )
}
