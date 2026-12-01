import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Panel, PanelHeader } from '../components/ui/Panel'
import {
  DangerButton,
  PrimaryButton,
  SecondaryButton,
  TextTextarea,
} from '../components/ui/Field'
import { Tabs, TabPanel } from '../components/ui/Tabs'
import { IntegrationRecordDrawer } from '../components/integrations/IntegrationRecordDrawer'
import { IntakeConversationViewer } from '../components/intake/IntakeConversationViewer'
import { useIntegrationDrawer } from '../hooks/useIntegrationDrawer'
import { apiRequest, ApiError } from '../lib/api'
import { buildRequesterActivityEvents } from '../lib/request-activity'
import { describeSuggestedEffort } from '../lib/estimation-copy'
import { ReferenceRequestsTable } from '../components/estimation/ReferenceRequestsTable'
import {
  formatDateTime,
  formatDisplayDate,
  formatGoLiveDisplay,
  formatHours,
  formatHoursLabel,
} from '../lib/format'
import {
  isRequesterApprovedStatus,
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'
import {
  formatIntakeValue,
  formatRequestType,
  formatTechnology,
} from '../lib/intake-display'
import { useAuth } from '../context/AuthContext'

interface TemplateField {
  fieldKey: string
  scope: 'PROJECT' | 'FLOW'
  platform: string | null
  requestType: string | null
  groupKey: string
  label: string
  requiredMode: string
  displayOrder: number
}

interface FlowEstimationIndicative {
  available: boolean
  categoryLabel: string | null
  platform: string | null
  requestType: string | null
  referenceCount: number
  averageTotal: number | null
  minTotal: number | null
  maxTotal: number | null
  referenceIssueKeys: string[]
  references: Array<{
    issueKey: string
    title: string | null
    totalHours: number
  }>
  calculatedAt: string | null
}

interface FlowEstimationFinalized {
  totalHours: number | null
  phaseHours: {
    discovery: number | null
    development: number | null
    sit: number | null
    uat: number | null
    production: number | null
  } | null
  adjustmentReason: string | null
  historicalBaselineTotal: number | null
  submissionIndicativeTotal: number | null
  differenceFromHistorical: number | null
  finalizedAt: string | null
  estimationVersion?: number | null
  architectRevisionResponse?: string | null
  solutionApproach?: string | null
}

interface FlowEstimation {
  flowId: string
  flowKey: string
  name: string
  platform: string
  requestType: string
  assessmentStatus: string
  jiraIssueKey: string | null
  indicative: FlowEstimationIndicative | null
  estimationVersion?: number
  architectRevisionResponse?: string | null
  finalized: FlowEstimationFinalized | null
}

interface EstimationPackageSummary {
  id: string
  version: number
  status: string
  totalHours: number
  revisionReason?: string | null
  finalizedAt?: string | null
  approvedAt?: string | null
  finalizedBy?: { name?: string | null } | null
  approvedBy?: { name?: string | null } | null
  createdAt?: string
}

interface RequestApproval {
  canApprove: boolean
  canRequestRevision: boolean
  canWithdraw: boolean
  currentEstimationVersion: number | null
  approvedEstimationVersion: number | null
  approvedTotalHours: number | null
  approvedAt: string | null
  latestRevisionReason: string | null
  latestRevisionAt: string | null
  withdrawnAt: string | null
  withdrawalReason: string | null
}

interface RequestHistoryEvent {
  id: string
  eventType: string
  detail?: string | null
  effortHours?: number | null
  estimationVersion?: number | null
  createdAt: string
  actor?: { name?: string | null } | null
  actorRole?: string | null
}

interface RequestDetail {
  request: {
    id: string
    publicId: string
    status: string
    completenessPercent: number
    projectValues: Record<string, unknown>
    submittedAt?: string | null
    totalEstimatedHours?: number | null
    estimationCategoryTotals?: Record<string, number> | null
    currentEstimationVersion?: number | null
    approvedEstimationVersion?: number | null
    approvedTotalHours?: number | null
    approvedAt?: string | null
    latestRevisionReason?: string | null
    latestRevisionAt?: string | null
    withdrawnAt?: string | null
    withdrawalReason?: string | null
    flows: Array<{
      id: string
      flowKey: string
      name: string
      platform: string
      requestType: string
      values: Record<string, unknown>
      assessmentStatus?: string
      jiraRecord?: {
        issueKey: string
        estimatedEffortHours?: number | null
        status: string
        createdAt?: string | null
      } | null
      assessment?: {
        status: string
        totalHours?: number | null
        solutionApproach?: string
        assessmentNotes?: string
        discoveryHours?: number | null
        developmentHours?: number | null
        sitHours?: number | null
        uatHours?: number | null
        productionHours?: number | null
        createdAt?: string | null
        finalizedAt?: string | null
        architectRevisionResponse?: string | null
      } | null
    }>
    template: { fields: TemplateField[]; version: number }
    templateVersion: number
    serviceNowRecord?: {
      id: string
      snowNumber: string
      status: string
      createdAt?: string | null
    } | null
    jiraRecords?: Array<{
      issueKey: string
      estimatedEffortHours?: number | null
      createdAt?: string | null
    }>
    requester?: { name: string; email: string }
  }
  completeness: {
    percent: number
    missing: Array<{ fieldKey: string; scope: string; flowKey?: string }>
  }
  readOnly: boolean
  estimationCategories?: Array<{ key: string; label: string }>
  flowEstimations?: FlowEstimation[]
  estimationPackages?: EstimationPackageSummary[]
  history?: RequestHistoryEvent[]
  approval?: RequestApproval
}

type DetailTab = 'overview' | 'estimation' | 'delivery' | 'activity'
type DecisionDialog = 'approve' | 'revision' | 'withdraw' | null

const LIFECYCLE_STEPS = [
  { id: 'submitted', label: 'Submission' },
  { id: 'assessment', label: 'Assessment' },
  { id: 'approval', label: 'Requester approval' },
  { id: 'planning', label: 'Delivery planning' },
  { id: 'development', label: 'Development' },
  { id: 'testing', label: 'Testing' },
  { id: 'deployment', label: 'Deployment' },
  { id: 'complete', label: 'Complete' },
] as const

function lifecycleActiveIndex(status: string): number {
  switch (status) {
    case 'SUBMITTED':
      return 0
    case 'ASSESSMENT_IN_PROGRESS':
    case 'PARTIALLY_ESTIMATED':
    case 'REVISION_REQUESTED':
    case 'REASSESSMENT_IN_PROGRESS':
      return 1
    case 'AWAITING_REQUESTER_APPROVAL':
    case 'ESTIMATION_COMPLETE':
      return 2
    case 'READY_FOR_DELIVERY_PLANNING':
    case 'ASSIGNED_FOR_DELIVERY':
      return 3
    case 'DEVELOPMENT_IN_PROGRESS':
    case 'UNIT_TESTING_IN_PROGRESS':
      return 4
    case 'READY_FOR_SIT':
    case 'SIT_IN_PROGRESS':
    case 'UAT_IN_PROGRESS':
      return 5
    case 'PRODUCTION_DEPLOYED':
      return 6
    case 'DELIVERY_COMPLETE':
      return 7
    default:
      return -1
  }
}

function packageStatusLabel(status: string): string {
  switch (status) {
    case 'AWAITING_APPROVAL':
      return 'Awaiting approval'
    case 'APPROVED':
      return 'Approved'
    case 'REVISION_REQUESTED':
      return 'Revision requested'
    case 'SUPERSEDED':
      return 'Superseded'
    default:
      return status
  }
}

function isClassificationUnresolved(
  platform: string | null | undefined,
  requestType: string | null | undefined,
): boolean {
  return platform === 'UNKNOWN' || requestType === 'UNKNOWN'
}

function isMaterialDifference(difference: number | null | undefined): boolean {
  return difference != null && Math.abs(difference) > 0.05
}

function formatSignedHours(value: number): string {
  return `${value > 0 ? '+' : ''}${formatHours(value)}h`
}

const NEXT_STEP_GUIDANCE =
  'Your Solution Architect will assess the specific requirements and provide the final effort estimate.'

function SectionHeading({
  title,
  caption,
}: {
  title: string
  caption?: string
}) {
  return (
    <div className="mb-3">
      <h3 className="m-0 text-sm font-semibold text-of-ink">{title}</h3>
      {caption ? (
        <p className="mt-0.5 text-xs text-of-ink-muted">{caption}</p>
      ) : null}
    </div>
  )
}

function FlowEstimationPanel({
  estimation,
  showFlowHeading,
  categories,
  solutionApproach,
  requesterApproved,
}: {
  estimation: FlowEstimation
  showFlowHeading: boolean
  categories: Array<{ key: string; label: string }>
  solutionApproach: string | null
  requesterApproved: boolean
}) {
  const { finalized, indicative } = estimation
  const references = indicative?.references ?? []
  const hasReferences = references.length > 0
  const suggested =
    indicative?.available && indicative.averageTotal != null
      ? indicative.averageTotal
      : (finalized?.submissionIndicativeTotal ?? null)
  const classificationUnresolved = isClassificationUnresolved(
    estimation.platform,
    estimation.requestType,
  )
  const revisionResponse =
    finalized?.architectRevisionResponse?.trim() ||
    estimation.architectRevisionResponse?.trim() ||
    null

  const heading = showFlowHeading ? (
    <PanelHeader title={`${estimation.flowKey} · ${estimation.name}`} />
  ) : null

  const referenceSection = hasReferences ? (
    <div className="min-w-0">
      <SectionHeading
        title="Reference requests"
        caption={
          finalized
            ? 'Previously approved requests that informed the original suggestion.'
            : 'Previously approved requests that inform this suggestion.'
        }
      />
      <ReferenceRequestsTable references={references} />
    </div>
  ) : null

  if (finalized) {
    const architectHours = finalized.totalHours
    const adjustment =
      architectHours != null && suggested != null
        ? Number((architectHours - suggested).toFixed(1))
        : null
    const estimateLabel = requesterApproved
      ? 'Approved Effort'
      : 'Finalized Estimate'

    return (
      <Panel>
        {heading}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-of-border pb-4">
          <div className="grid flex-1 gap-4 sm:grid-cols-3">
            <SummaryMetric
              label={estimateLabel}
              value={formatHoursLabel(architectHours)}
              emphasize
            />
            <SummaryMetric
              label="Original Suggestion"
              value={formatHoursLabel(suggested)}
            />
            <SummaryMetric
              label="Adjustment"
              value={
                adjustment == null
                  ? '—'
                  : isMaterialDifference(adjustment)
                    ? formatSignedHours(adjustment)
                    : 'No change'
              }
            />
          </div>
          <p className="text-sm text-of-ink-muted">
            {requesterApproved
              ? 'Architect estimate approved by the requester.'
              : 'Finalized by the Solution Architect. Awaiting requester approval.'}
          </p>
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-2">
          {finalized.phaseHours && categories.length > 0 ? (
            <div className="min-w-0">
              <SectionHeading title="Effort by phase" />
              <div className="overflow-hidden rounded-lg border border-of-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-of-canvas text-xs tracking-wide text-of-ink-muted uppercase">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Activity
                      </th>
                      <th
                        scope="col"
                        className="px-3 py-2 text-right font-medium whitespace-nowrap"
                      >
                        Hours
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((category) => {
                      const hours =
                        finalized.phaseHours?.[
                          category.key as keyof NonNullable<
                            FlowEstimationFinalized['phaseHours']
                          >
                        ] ?? null
                      return (
                        <tr key={category.key} className="border-t border-of-border">
                          <td className="px-3 py-2.5 text-of-ink">{category.label}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {formatHours(hours)}
                          </td>
                        </tr>
                      )
                    })}
                    <tr className="border-t border-of-border bg-of-canvas/60">
                      <td className="px-3 py-2.5 font-semibold">Total</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                        {formatHours(architectHours)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <div className="min-w-0 space-y-6">
            {finalized.adjustmentReason ? (
              <div>
                <SectionHeading title="Adjustment justification" />
                <p className="whitespace-pre-wrap rounded-lg border border-of-border bg-of-canvas/60 p-3 text-sm leading-relaxed text-of-ink">
                  {finalized.adjustmentReason}
                </p>
              </div>
            ) : null}
            {revisionResponse ? (
              <div>
                <SectionHeading title="Architect response to revision" />
                <p className="whitespace-pre-wrap rounded-lg border border-of-border bg-of-canvas/60 p-3 text-sm leading-relaxed text-of-ink">
                  {revisionResponse}
                </p>
              </div>
            ) : null}
            {referenceSection}
          </div>
        </div>

        {solutionApproach ? (
          <div className="mt-6 border-t border-of-border pt-4">
            <SectionHeading title="Solution approach" />
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-of-ink">
              {solutionApproach}
            </p>
          </div>
        ) : null}
      </Panel>
    )
  }

  let explanation: string
  if (classificationUnresolved) {
    explanation =
      'A suggested effort will be available once the technology and request type for this requirement are confirmed.'
  } else if (suggested != null && hasReferences) {
    explanation = describeSuggestedEffort({
      platform: indicative?.platform ?? estimation.platform,
      requestType: indicative?.requestType ?? estimation.requestType,
      referenceCount: references.length,
      suggestedHours: suggested,
    })
  } else {
    explanation =
      'No previously approved requests with the same technology and request type are available yet, so a suggested effort could not be provided for this request.'
  }

  return (
    <Panel>
      {heading}
      <div
        className={`grid gap-6 ${
          referenceSection ? 'lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]' : ''
        }`}
      >
        <div className="min-w-0 space-y-4">
          <div>
            <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
              Suggested Effort
            </p>
            <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums text-of-ink">
              {suggested != null && !classificationUnresolved
                ? formatHoursLabel(suggested)
                : 'Not available'}
            </p>
          </div>
          <p className="max-w-prose text-sm leading-relaxed text-of-ink-secondary">
            {explanation}
          </p>
          <div className="rounded-lg border border-of-primary-border bg-of-primary-soft/60 p-3">
            <p className="text-xs font-semibold tracking-wide text-of-primary uppercase">
              What happens next
            </p>
            <p className="mt-1 text-sm leading-relaxed text-of-ink">
              {NEXT_STEP_GUIDANCE}
            </p>
          </div>
        </div>
        {referenceSection}
      </div>
    </Panel>
  )
}

function TicketLink({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="rounded-md bg-of-canvas px-2 py-1 font-mono text-xs font-medium text-of-primary ring-1 ring-inset ring-of-border hover:bg-of-primary-soft"
      onClick={onClick}
    >
      {label}
    </button>
  )
}

function SummaryMetric({
  label,
  value,
  hint,
  emphasize = false,
}: {
  label: string
  value: string
  hint?: string
  emphasize?: boolean
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
        {label}
      </p>
      <p
        className={`mt-1 tabular-nums tracking-tight text-of-ink ${
          emphasize ? 'text-2xl font-semibold' : 'text-lg font-semibold'
        }`}
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-0.5 text-xs text-of-ink-muted">{hint}</p>
      ) : null}
    </div>
  )
}

export function RequestDetailPage() {
  const { requestId } = useParams()
  const { permissions } = useAuth()
  const [data, setData] = useState<RequestDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<DetailTab>('overview')
  const [conversationOpen, setConversationOpen] = useState(false)
  const [decisionDialog, setDecisionDialog] = useState<DecisionDialog>(null)
  const [decisionBusy, setDecisionBusy] = useState(false)
  const [decisionError, setDecisionError] = useState<string | null>(null)
  const [revisionReason, setRevisionReason] = useState('')
  const [withdrawReason, setWithdrawReason] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const drawer = useIntegrationDrawer()

  const load = useCallback(async () => {
    if (!requestId) return
    const payload = await apiRequest<RequestDetail>(
      `/api/v1/requests/${requestId}`,
    )
    setData(payload)
  }, [requestId])

  useEffect(() => {
    setData(null)
    setError(null)
    void load().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Failed to load'),
    )
  }, [load])

  function resetDecisionDialog() {
    setDecisionDialog(null)
    setDecisionError(null)
    setRevisionReason('')
    setWithdrawReason('')
  }

  function closeDecisionDialog() {
    if (decisionBusy) return
    resetDecisionDialog()
  }

  async function handleSubmit() {
    if (!requestId || submitting) return
    setSubmitting(true)
    setSubmitError(null)
    try {
      await apiRequest(`/api/v1/requests/${requestId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      })
      setConfirmOpen(false)
      await load()
    } catch (err) {
      setSubmitError(
        err instanceof ApiError ? err.message : 'Submission failed',
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function handleApproveEstimate(estimationVersion: number) {
    if (!requestId || decisionBusy) return
    setDecisionBusy(true)
    setDecisionError(null)
    try {
      await apiRequest(`/api/v1/requests/${requestId}/estimate/approve`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true, estimationVersion }),
      })
      resetDecisionDialog()
      setActiveTab('estimation')
      await load()
    } catch (err) {
      setDecisionError(
        err instanceof ApiError ? err.message : 'Approval failed',
      )
    } finally {
      setDecisionBusy(false)
    }
  }

  async function handleRequestRevision(estimationVersion: number) {
    if (!requestId || decisionBusy) return
    const reason = revisionReason.trim()
    if (!reason) {
      setDecisionError('A reason for revision is required.')
      return
    }
    setDecisionBusy(true)
    setDecisionError(null)
    try {
      await apiRequest(
        `/api/v1/requests/${requestId}/estimate/request-revision`,
        {
          method: 'POST',
          body: JSON.stringify({
            confirm: true,
            estimationVersion,
            reason,
          }),
        },
      )
      resetDecisionDialog()
      await load()
    } catch (err) {
      setDecisionError(
        err instanceof ApiError ? err.message : 'Revision request failed',
      )
    } finally {
      setDecisionBusy(false)
    }
  }

  async function handleWithdraw() {
    if (!requestId || decisionBusy) return
    const reason = withdrawReason.trim()
    if (!reason) {
      setDecisionError('A withdrawal reason is required.')
      return
    }
    setDecisionBusy(true)
    setDecisionError(null)
    try {
      await apiRequest(`/api/v1/requests/${requestId}/withdraw`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true, reason }),
      })
      resetDecisionDialog()
      await load()
    } catch (err) {
      setDecisionError(
        err instanceof ApiError ? err.message : 'Withdrawal failed',
      )
    } finally {
      setDecisionBusy(false)
    }
  }

  const activityEvents = useMemo(() => {
    if (!data) return []
    const flowById = new Map(
      data.request.flows.map((flow) => [flow.id, flow]),
    )
    return buildRequesterActivityEvents({
      publicId: data.request.publicId,
      submittedAt: data.request.submittedAt,
      requesterName: data.request.requester?.name ?? null,
      serviceNow: data.request.serviceNowRecord
        ? {
            snowNumber: data.request.serviceNowRecord.snowNumber,
            createdAt: data.request.serviceNowRecord.createdAt ?? null,
          }
        : null,
      flows: (data.flowEstimations ?? []).map((item) => {
        const flow = flowById.get(item.flowId)
        return {
          flowId: item.flowId,
          flowKey: item.flowKey,
          name: item.name,
          finalizedAt:
            item.finalized?.finalizedAt ??
            flow?.assessment?.finalizedAt ??
            null,
          assessmentStartedAt: flow?.assessment?.createdAt ?? null,
          jiraIssueKey:
            item.jiraIssueKey ?? flow?.jiraRecord?.issueKey ?? null,
          jiraCreatedAt: flow?.jiraRecord?.createdAt ?? null,
        }
      }),
      history: data.history ?? null,
    })
  }, [data])

  if (error) {
    return (
      <Panel>
        <p className="text-sm text-rose-700">{error}</p>
      </Panel>
    )
  }

  if (!data) {
    return <p className="text-sm text-of-ink-muted">Loading request…</p>
  }

  const { request, completeness, readOnly } = data
  const flowEstimations = data.flowEstimations ?? []
  const estimationPackages = data.estimationPackages ?? []
  const approval = data.approval
  const primaryFlow = request.flows[0]
  const estimationCategories = data.estimationCategories ?? []
  const finalizedFlowCount = flowEstimations.filter(
    (item) => item.finalized != null,
  ).length
  const isPartiallyEstimated =
    request.status === 'PARTIALLY_ESTIMATED' ||
    (finalizedFlowCount > 0 && finalizedFlowCount < request.flows.length)
  const isAwaitingRequesterApproval =
    request.status === 'AWAITING_REQUESTER_APPROVAL' ||
    request.status === 'ESTIMATION_COMPLETE'
  const isRequesterApproved = isRequesterApprovedStatus(request.status)
  const isWithdrawn = request.status === 'WITHDRAWN'
  const isRevisionCycle =
    request.status === 'REVISION_REQUESTED' ||
    request.status === 'REASSESSMENT_IN_PROGRESS'
  const hasArchitectEstimate =
    isAwaitingRequesterApproval ||
    isRequesterApproved ||
    isRevisionCycle ||
    isPartiallyEstimated ||
    (request.flows.length > 0 && finalizedFlowCount === request.flows.length)
  const hasBusinessContext =
    Boolean(String(request.projectValues.projectName ?? '').trim()) ||
    Boolean(String(request.projectValues.expectedBusinessLogic ?? '').trim()) ||
    request.flows.length > 0
  const canSubmit =
    permissions?.canSubmitOwnRequest &&
    request.status === 'DRAFT' &&
    completeness.missing.length === 0 &&
    (completeness.percent === 100 || hasBusinessContext)
  const canApprove = Boolean(approval?.canApprove)
  const canRequestRevision = Boolean(approval?.canRequestRevision)
  const canWithdraw = Boolean(approval?.canWithdraw)
  const estimationVersion =
    approval?.currentEstimationVersion ??
    request.currentEstimationVersion ??
    estimationPackages.find((item) => item.status === 'AWAITING_APPROVAL')
      ?.version ??
    null
  const latestRevisionReason =
    approval?.latestRevisionReason ?? request.latestRevisionReason ?? null
  const latestRevisionAt =
    approval?.latestRevisionAt ?? request.latestRevisionAt ?? null
  const withdrawalReason =
    approval?.withdrawalReason ?? request.withdrawalReason ?? null
  const withdrawnAt = approval?.withdrawnAt ?? request.withdrawnAt ?? null
  const requesterApprovedHours =
    approval?.approvedTotalHours ??
    request.approvedTotalHours ??
    (isRequesterApproved ? (request.totalEstimatedHours ?? null) : null)
  const architectEstimateHours = request.totalEstimatedHours ?? null

  const requestTitle =
    formatIntakeValue(request.projectValues.projectName) || request.publicId
  const singleJiraKey =
    request.flows.length === 1
      ? (request.flows[0]?.jiraRecord?.issueKey ??
        flowEstimations[0]?.jiraIssueKey ??
        null)
      : null

  const suggestedTotals = flowEstimations
    .map((item) => item.indicative?.averageTotal)
    .filter((value): value is number => value != null && !Number.isNaN(value))
  const suggestedEffort =
    suggestedTotals.length > 0
      ? suggestedTotals.reduce((sum, value) => sum + value, 0)
      : null
  const primaryTechnology = formatTechnology(primaryFlow?.platform)
  const goLive = formatGoLiveDisplay(request.projectValues.expectedGoLiveDate)
  const lifecycleIndex = lifecycleActiveIndex(request.status)

  const showDeliveryTab =
    request.status === 'READY_FOR_DELIVERY_PLANNING' ||
    request.status === 'ASSIGNED_FOR_DELIVERY'
  const detailTabs = [
    { id: 'overview' as const, label: 'Overview' },
    { id: 'estimation' as const, label: 'Estimation' },
    ...(showDeliveryTab
      ? [{ id: 'delivery' as const, label: 'Delivery' }]
      : []),
    { id: 'activity' as const, label: 'Activity' },
  ]

  if (!readOnly) {
    return (
      <div className="of-page space-y-5">
        <PageHeader
          title={requestTitle}
          description="Final review before submission"
          actions={
            <div className="flex flex-wrap gap-2">
              <Link to={`/intake/${request.id}`}>
                <SecondaryButton type="button">Return to form</SecondaryButton>
              </Link>
              <PrimaryButton
                type="button"
                disabled={!canSubmit || submitting}
                onClick={() => setConfirmOpen(true)}
              >
                Confirm submission
              </PrimaryButton>
            </div>
          }
        />

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={projectStatusTone(request.status)}>
            {projectStatusLabel(request.status)}
          </Badge>
          <Badge tone={canSubmit ? 'success' : 'primary'}>
            {canSubmit ? 'Ready to submit' : 'In progress'}
          </Badge>
          <span className="text-sm text-of-ink-muted">{request.publicId}</span>
        </div>

        {submitError ? (
          <p className="text-sm text-rose-700" role="alert">
            {submitError}
          </p>
        ) : null}

        {confirmOpen ? (
          <Panel>
            <PanelHeader
              title="Confirm submission"
              description="OperateFlow will create one ServiceNow request and one Jira issue per integration flow. This cannot be undone in MVP1."
            />
            <div className="flex flex-wrap gap-3">
              <PrimaryButton
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
              >
                {submitting ? 'Submitting…' : 'Yes, submit request'}
              </PrimaryButton>
              <SecondaryButton
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </SecondaryButton>
            </div>
          </Panel>
        ) : null}

        <Panel>
          <PanelHeader
            title="Business requirement"
            description="All information areas are optional. Unknown values are not validation errors."
          />
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Request title
              </dt>
              <dd className="mt-1 text-sm text-of-ink">
                {formatIntakeValue(request.projectValues.projectName)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Technology
              </dt>
              <dd className="mt-1 text-sm text-of-ink">{primaryTechnology}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Request type
              </dt>
              <dd className="mt-1 text-sm text-of-ink">
                {formatRequestType(primaryFlow?.requestType)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Project code
              </dt>
              <dd className="mt-1 text-sm text-of-ink">
                {formatIntakeValue(request.projectValues.projectCode)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Expected go-live date
              </dt>
              <dd className="mt-1 text-sm text-of-ink">{goLive}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Expected business logic
              </dt>
              <dd className="mt-1 whitespace-pre-wrap text-sm text-of-ink">
                {formatIntakeValue(request.projectValues.expectedBusinessLogic)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                Requester
              </dt>
              <dd className="mt-1 text-sm text-of-ink">
                {request.requester?.name ??
                  formatIntakeValue(request.projectValues.requestorName)}
              </dd>
            </div>
          </dl>
        </Panel>

        {request.flows.length > 0 ? (
          <Panel>
            <PanelHeader
              title="Integration flows"
              description={`${request.flows.length} flow${request.flows.length === 1 ? '' : 's'} included in this request`}
            />
            <ul className="space-y-3">
              {request.flows.map((flow) => (
                <li
                  key={flow.id}
                  className="rounded-lg border border-of-border px-3 py-3"
                >
                  <p className="font-medium text-of-ink">
                    {flow.flowKey} · {flow.name}
                  </p>
                  <p className="mt-1 text-sm text-of-ink-muted">
                    {formatTechnology(flow.platform)} ·{' '}
                    {formatRequestType(flow.requestType)}
                  </p>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        {completeness.missing.length > 0 ? (
          <Panel>
            <PanelHeader title="Remaining required items" />
            <ul className="list-disc space-y-1 pl-5 text-sm text-of-ink-secondary">
              {completeness.missing.map((item, index) => (
                <li key={`${item.fieldKey}-${index}`}>
                  {item.scope}
                  {item.flowKey ? ` (${item.flowKey})` : ''}: {item.fieldKey}
                </li>
              ))}
            </ul>
          </Panel>
        ) : (
          <Panel>
            <p className="text-sm text-of-ink-secondary">
              Optional fields may remain unknown. You can submit when ready.
            </p>
          </Panel>
        )}
      </div>
    )
  }

  return (
    <div className="of-page space-y-4">
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="of-page-title m-0">
              {requestTitle}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone={projectStatusTone(request.status)}>
                {projectStatusLabel(request.status)}
              </Badge>
              <span className="text-sm text-of-ink-muted">{request.publicId}</span>
              {request.serviceNowRecord ? (
                <TicketLink
                  label={request.serviceNowRecord.snowNumber}
                  onClick={() =>
                    void drawer.openRecord(
                      'servicenow',
                      request.serviceNowRecord!.snowNumber,
                    )
                  }
                />
              ) : null}
              {singleJiraKey ? (
                <TicketLink
                  label={singleJiraKey}
                  onClick={() => void drawer.openRecord('jira', singleJiraKey)}
                />
              ) : null}
              {request.submittedAt ? (
                <span className="text-sm text-of-ink-muted">
                  Submitted{' '}
                  {new Date(request.submittedAt).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {permissions?.canAssessRequests ? (
              <Link to={`/architect/${request.id}`}>
                <SecondaryButton type="button">Open in workbench</SecondaryButton>
              </Link>
            ) : null}
          </div>
        </div>

        <Panel className="!p-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {isRequesterApproved ? (
              <>
                <SummaryMetric
                  label="Approved Effort"
                  value={formatHoursLabel(requesterApprovedHours)}
                  emphasize
                />
                <SummaryMetric
                  label="Suggested Effort"
                  value={formatHoursLabel(
                    suggestedEffort ??
                      flowEstimations
                        .map(
                          (item) =>
                            item.finalized?.submissionIndicativeTotal ?? null,
                        )
                        .find((value) => value != null) ??
                      null,
                  )}
                  hint="Original suggestion"
                />
              </>
            ) : hasArchitectEstimate ? (
              <>
                <SummaryMetric
                  label={
                    isAwaitingRequesterApproval
                      ? 'Architect Estimate'
                      : isPartiallyEstimated
                        ? 'Architect Estimate'
                        : 'Finalized Estimate'
                  }
                  value={formatHoursLabel(architectEstimateHours)}
                  emphasize
                  hint={
                    isPartiallyEstimated
                      ? 'Partial estimate in progress'
                      : isAwaitingRequesterApproval
                        ? 'Awaiting your approval'
                        : undefined
                  }
                />
                <SummaryMetric
                  label="Suggested Effort"
                  value={formatHoursLabel(
                    suggestedEffort ??
                      flowEstimations
                        .map(
                          (item) =>
                            item.finalized?.submissionIndicativeTotal ?? null,
                        )
                        .find((value) => value != null) ??
                      null,
                  )}
                  hint="Original suggestion"
                />
              </>
            ) : (
              <>
                <SummaryMetric
                  label="Suggested Effort"
                  value={formatHoursLabel(suggestedEffort)}
                  hint="Subject to architect assessment."
                  emphasize
                />
                <SummaryMetric
                  label="Architect Estimate"
                  value="Pending"
                />
              </>
            )}
            <SummaryMetric label="Target Go-Live" value={goLive} />
            <SummaryMetric
              label="Service Type"
              value={
                primaryFlow
                  ? `${primaryTechnology} · ${formatRequestType(primaryFlow.requestType)}`
                  : '—'
              }
            />
          </div>
        </Panel>
      </header>

      <Tabs
        tabs={detailTabs}
        value={activeTab}
        onChange={setActiveTab}
        ariaLabel="Request detail sections"
      />

      <TabPanel id="overview" active={activeTab === 'overview'} className="pt-4">
        {lifecycleIndex >= 0 ? (
          <nav
            aria-label="Request lifecycle"
            className="mb-4 flex flex-wrap items-center gap-2"
          >
            {LIFECYCLE_STEPS.map((step, index) => {
              const complete = index < lifecycleIndex
              const current = index === lifecycleIndex
              return (
                <div key={step.id} className="flex items-center gap-2">
                  {index > 0 ? (
                    <span
                      className="hidden h-px w-6 bg-of-border sm:block"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      current
                        ? 'bg-of-primary-soft text-of-primary ring-1 ring-inset ring-of-primary-border'
                        : complete
                          ? 'bg-of-canvas text-of-ink'
                          : 'text-of-ink-muted'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
              )
            })}
          </nav>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)]">
          <Panel>
            <PanelHeader
              title="What the business needs"
              action={
                <SecondaryButton
                  type="button"
                  onClick={() => setConversationOpen(true)}
                >
                  View intake conversation
                </SecondaryButton>
              }
            />
            <div className="space-y-6">
              <section>
                <h3 className="m-0 text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                  Request title
                </h3>
                <p className="mt-1 text-base font-medium text-of-ink">
                  {formatIntakeValue(request.projectValues.projectName)}
                </p>
              </section>
              <section>
                <h3 className="m-0 text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                  Expected business logic
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-of-ink">
                  {formatIntakeValue(
                    request.projectValues.expectedBusinessLogic,
                  )}
                </p>
              </section>
              {request.flows.length > 0 ? (
                <section className="border-t border-of-border pt-4">
                  <h3 className="m-0 text-sm font-semibold text-of-ink">
                    Integration flows
                  </h3>
                  <ul className="mt-3 space-y-3">
                    {request.flows.map((flow) => (
                      <li key={flow.id} className="text-sm text-of-ink">
                        <p className="font-medium">
                          {flow.flowKey} · {flow.name}
                        </p>
                        <p className="mt-0.5 text-of-ink-muted">
                          {formatTechnology(flow.platform)} ·{' '}
                          {formatRequestType(flow.requestType)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          </Panel>

          <aside className="min-w-0">
            <Panel>
              <PanelHeader title="Request facts" />
              <dl className="space-y-4">
                <div>
                  <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                    Technology
                  </dt>
                  <dd className="mt-1 text-sm text-of-ink">
                    {primaryTechnology}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                    Request type
                  </dt>
                  <dd className="mt-1 text-sm text-of-ink">
                    {formatRequestType(primaryFlow?.requestType)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                    Project code
                  </dt>
                  <dd className="mt-1 break-words text-sm text-of-ink">
                    {formatIntakeValue(request.projectValues.projectCode)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                    Target go-live
                  </dt>
                  <dd className="mt-1 text-sm text-of-ink">{goLive}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                    Requester
                  </dt>
                  <dd className="mt-1 text-sm text-of-ink">
                    {request.requester?.name ??
                      formatIntakeValue(request.projectValues.requestorName)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                    Linked tickets
                  </dt>
                  <dd className="mt-1.5 flex flex-wrap gap-2">
                    {request.serviceNowRecord ? (
                      <TicketLink
                        label={request.serviceNowRecord.snowNumber}
                        onClick={() =>
                          void drawer.openRecord(
                            'servicenow',
                            request.serviceNowRecord!.snowNumber,
                          )
                        }
                      />
                    ) : null}
                    {request.flows.map((flow) =>
                      flow.jiraRecord ? (
                        <TicketLink
                          key={flow.jiraRecord.issueKey}
                          label={flow.jiraRecord.issueKey}
                          onClick={() =>
                            void drawer.openRecord(
                              'jira',
                              flow.jiraRecord!.issueKey,
                            )
                          }
                        />
                      ) : null,
                    )}
                    {!request.serviceNowRecord &&
                    !request.flows.some((flow) => flow.jiraRecord) ? (
                      <span className="text-sm text-of-ink-muted">—</span>
                    ) : null}
                  </dd>
                </div>
              </dl>
            </Panel>
          </aside>
        </div>
      </TabPanel>

      <TabPanel
        id="estimation"
        active={activeTab === 'estimation'}
        className="space-y-4 pt-4"
      >
        {isWithdrawn ? (
          <Panel>
            <PanelHeader title="Request withdrawn" />
            <p className="text-sm text-of-ink-secondary">
              This request was withdrawn
              {withdrawnAt ? ` on ${formatDateTime(withdrawnAt)}` : ''}. Linked
              ServiceNow and Jira records were closed. No further actions are
              available.
            </p>
            {withdrawalReason ? (
              <p className="mt-3 whitespace-pre-wrap rounded-lg border border-of-border bg-of-canvas/60 p-3 text-sm leading-relaxed text-of-ink">
                {withdrawalReason}
              </p>
            ) : null}
          </Panel>
        ) : null}

        {isAwaitingRequesterApproval && canApprove ? (
          <Panel className="border-of-primary-border bg-of-primary-soft/40">
            <PanelHeader
              title="Awaiting Your Approval"
              description="Review the architect estimate below. Approve to authorize delivery planning, request a revision with feedback, or withdraw the request."
            />
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <SummaryMetric
                label="Request"
                value={request.publicId}
              />
              <SummaryMetric
                label="Architect Estimate"
                value={formatHoursLabel(architectEstimateHours)}
                emphasize
              />
              <SummaryMetric
                label="Version"
                value={
                  estimationVersion != null ? `v${estimationVersion}` : '—'
                }
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <PrimaryButton
                type="button"
                disabled={decisionBusy || estimationVersion == null}
                onClick={() => {
                  setDecisionError(null)
                  setDecisionDialog('approve')
                }}
              >
                Approve Estimate
              </PrimaryButton>
              {canRequestRevision ? (
                <SecondaryButton
                  type="button"
                  disabled={decisionBusy || estimationVersion == null}
                  onClick={() => {
                    setDecisionError(null)
                    setRevisionReason('')
                    setDecisionDialog('revision')
                  }}
                >
                  Request Revision
                </SecondaryButton>
              ) : null}
              {canWithdraw ? (
                <DangerButton
                  type="button"
                  disabled={decisionBusy}
                  onClick={() => {
                    setDecisionError(null)
                    setWithdrawReason('')
                    setDecisionDialog('withdraw')
                  }}
                >
                  Withdraw Request
                </DangerButton>
              ) : null}
            </div>
          </Panel>
        ) : null}

        {!isAwaitingRequesterApproval && canWithdraw && !isWithdrawn ? (
          <div className="flex justify-end">
            <DangerButton
              type="button"
              disabled={decisionBusy}
              onClick={() => {
                setDecisionError(null)
                setWithdrawReason('')
                setDecisionDialog('withdraw')
              }}
            >
              Withdraw Request
            </DangerButton>
          </div>
        ) : null}

        {isRequesterApproved ? (
          <Panel>
            <PanelHeader title="Requester-approved effort" />
            <div className="grid gap-4 sm:grid-cols-3">
              <SummaryMetric
                label="Approved Effort"
                value={formatHoursLabel(requesterApprovedHours)}
                emphasize
              />
              <SummaryMetric
                label="Approved version"
                value={
                  approval?.approvedEstimationVersion != null ||
                  request.approvedEstimationVersion != null
                    ? `v${approval?.approvedEstimationVersion ?? request.approvedEstimationVersion}`
                    : '—'
                }
              />
              <SummaryMetric
                label="Approved on"
                value={
                  approval?.approvedAt || request.approvedAt
                    ? formatDateTime(
                        approval?.approvedAt ?? request.approvedAt ?? null,
                      )
                    : '—'
                }
              />
            </div>
          </Panel>
        ) : null}

        {latestRevisionReason ? (
          <Panel>
            <PanelHeader
              title="Revision feedback"
              description={
                latestRevisionAt
                  ? `Requested ${formatDateTime(latestRevisionAt)}`
                  : undefined
              }
            />
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-of-ink">
              {latestRevisionReason}
            </p>
          </Panel>
        ) : null}

        {estimationPackages.length > 0 ? (
          <Panel>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 text-left"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen((open) => !open)}
            >
              <span>
                <span className="block text-sm font-semibold text-of-ink">
                  Estimate version history
                </span>
                <span className="mt-0.5 block text-xs text-of-ink-muted">
                  {estimationPackages.length} version
                  {estimationPackages.length === 1 ? '' : 's'}
                </span>
              </span>
              <span className="text-sm font-medium text-of-primary">
                {historyOpen ? 'Hide' : 'Show'}
              </span>
            </button>
            {historyOpen ? (
              <ul className="mt-3 space-y-2 border-t border-of-border pt-3">
                {estimationPackages.map((pkg) => (
                  <li
                    key={pkg.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 text-sm"
                  >
                    <div>
                      <span className="font-medium text-of-ink">
                        Version {pkg.version}
                      </span>
                      <span className="ml-2 text-of-ink-muted">
                        {packageStatusLabel(pkg.status)}
                      </span>
                      {pkg.revisionReason ? (
                        <p className="mt-1 text-of-ink-secondary">
                          {pkg.revisionReason}
                        </p>
                      ) : null}
                    </div>
                    <div className="text-right text-of-ink-muted">
                      <div className="tabular-nums">
                        {formatHoursLabel(pkg.totalHours)}
                      </div>
                      <div className="text-xs">
                        {pkg.approvedAt
                          ? formatDateTime(pkg.approvedAt)
                          : pkg.finalizedAt
                            ? formatDateTime(pkg.finalizedAt)
                            : pkg.createdAt
                              ? formatDateTime(pkg.createdAt)
                              : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
        ) : null}

        {flowEstimations.length === 0 ? (
          <Panel>
            <p className="text-sm text-of-ink-secondary">
              Awaiting Solution Architect assessment.
            </p>
          </Panel>
        ) : (
          flowEstimations.map((estimation) => {
            const flow = request.flows.find(
              (item) => item.id === estimation.flowId,
            )
            return (
              <FlowEstimationPanel
                key={estimation.flowId}
                estimation={estimation}
                showFlowHeading={request.flows.length > 1}
                categories={estimationCategories}
                requesterApproved={isRequesterApproved}
                solutionApproach={
                  estimation.finalized
                    ? (estimation.finalized.solutionApproach?.trim() ||
                        flow?.assessment?.solutionApproach?.trim() ||
                        null)
                    : null
                }
              />
            )
          })
        )}

        {request.flows.length > 1 &&
        request.estimationCategoryTotals &&
        estimationCategories.length > 0 &&
        (isPartiallyEstimated || hasArchitectEstimate) ? (
          <Panel>
            <PanelHeader
              title={
                isRequesterApproved
                  ? 'Approved project totals'
                  : isPartiallyEstimated
                    ? 'Partial architect totals'
                    : 'Architect estimate totals'
              }
              description={
                isPartiallyEstimated
                  ? `${finalizedFlowCount} of ${request.flows.length} flows finalized so far.`
                  : undefined
              }
            />
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-of-border text-of-ink-muted">
                <tr>
                  <th className="px-2 py-2 font-medium">Activity</th>
                  <th className="px-2 py-2 font-medium text-right">Hours</th>
                </tr>
              </thead>
              <tbody>
                {estimationCategories.map((category) => {
                  const hours =
                    request.estimationCategoryTotals?.[category.key]
                  return (
                    <tr
                      key={category.key}
                      className="border-b border-of-border/70"
                    >
                      <td className="px-2 py-2">{category.label}</td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {formatHours(hours)}
                      </td>
                    </tr>
                  )
                })}
                <tr>
                  <td className="px-2 py-2 font-semibold">
                    {isPartiallyEstimated ? 'Subtotal' : 'Total'}
                  </td>
                  <td className="px-2 py-2 text-right font-semibold tabular-nums">
                    {formatHours(
                      isRequesterApproved
                        ? requesterApprovedHours
                        : request.totalEstimatedHours,
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </Panel>
        ) : null}
      </TabPanel>

      {showDeliveryTab ? (
        <TabPanel id="delivery" active={activeTab === 'delivery'} className="pt-4">
          <Panel>
            <PanelHeader title="Delivery" />
            {request.status === 'READY_FOR_DELIVERY_PLANNING' &&
            !(request.flows ?? []).some(
              (flow) =>
                (flow as { deliveryPlanStatus?: string }).deliveryPlanStatus ===
                'ASSIGNED',
            ) ? (
              <p className="m-0 text-sm text-of-ink-secondary">
                Your request is awaiting delivery planning.
              </p>
            ) : (
              <div className="space-y-4">
                <p className="m-0 text-sm text-of-ink-secondary">
                  Planned dates are estimates for delivery coordination, not
                  guaranteed go-live commitments.
                </p>
                <div className="overflow-x-auto">
                  <table className="of-table">
                    <thead>
                      <tr>
                        <th>Flow</th>
                        <th>Status</th>
                        <th>Developer</th>
                        <th>Effort</th>
                        <th>Planned start</th>
                        <th>Planned completion</th>
                        <th>Target go-live</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(request.flows ?? []).map((flow) => {
                        const delivery = (
                          flow as {
                            delivery?: {
                              assigned?: boolean
                              resourceName?: string | null
                              approvedEffortHours?: number | null
                              plannedStartDate?: string | null
                              plannedCompletionDate?: string | null
                              targetGoLiveDate?: string | null
                              executionStage?: string | null
                              isBlocked?: boolean
                              operationsOwnerName?: string | null
                              businessUpdate?: string | null
                            }
                          }
                        ).delivery
                        const stageLabel = delivery?.executionStage
                          ? delivery.isBlocked
                            ? `${delivery.executionStage.replaceAll('_', ' ')} (Blocked)`
                            : delivery.executionStage.replaceAll('_', ' ')
                          : delivery?.assigned
                            ? 'Assigned for Delivery'
                            : 'Awaiting planning'
                        return (
                          <tr key={flow.id}>
                            <td>
                              <div className="font-medium text-of-ink">
                                {flow.name}
                              </div>
                              <div className="of-meta">
                                {formatTechnology(flow.platform)}
                              </div>
                            </td>
                            <td>
                              <Badge
                                tone={
                                  delivery?.isBlocked
                                    ? 'danger'
                                    : delivery?.assigned
                                      ? 'success'
                                      : 'warning'
                                }
                              >
                                {stageLabel}
                              </Badge>
                              {delivery?.operationsOwnerName ? (
                                <div className="of-meta mt-1">
                                  Ops: {delivery.operationsOwnerName}
                                </div>
                              ) : null}
                              {delivery?.businessUpdate ? (
                                <div className="mt-1 text-xs text-of-ink-secondary">
                                  {delivery.businessUpdate}
                                </div>
                              ) : null}
                            </td>
                            <td>{delivery?.resourceName ?? '—'}</td>
                            <td>
                              {formatHoursLabel(
                                delivery?.approvedEffortHours ?? null,
                              )}
                            </td>
                            <td className="of-meta">
                              {formatDisplayDate(delivery?.plannedStartDate)}
                            </td>
                            <td className="of-meta">
                              {formatDisplayDate(
                                delivery?.plannedCompletionDate,
                              )}
                            </td>
                            <td className="of-meta">
                              {formatGoLiveDisplay(
                                delivery?.targetGoLiveDate ??
                                  request.projectValues.expectedGoLiveDate,
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </Panel>
        </TabPanel>
      ) : null}

      <TabPanel id="activity" active={activeTab === 'activity'} className="pt-4">
        <Panel>
          <PanelHeader title="Request activity" />
          {activityEvents.length === 0 ? (
            <p className="text-sm text-of-ink-secondary">
              No recorded activity events are available for this request yet.
            </p>
          ) : (
            <ol className="space-y-3">
              {activityEvents.map((event) => (
                <li
                  key={event.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 border-b border-of-border/70 pb-3 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-of-ink">
                      {event.label}
                    </p>
                    {event.detail ? (
                      <p className="mt-0.5 text-sm text-of-ink-muted">
                        {event.detail}
                      </p>
                    ) : null}
                    {event.actor ? (
                      <p className="mt-0.5 text-xs text-of-ink-muted">
                        {event.actor}
                      </p>
                    ) : null}
                  </div>
                  <time
                    className="shrink-0 text-xs text-of-ink-muted"
                    dateTime={event.at}
                  >
                    {formatDateTime(event.at)}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </TabPanel>

      <IntakeConversationViewer
        requestId={request.id}
        open={conversationOpen}
        onClose={() => setConversationOpen(false)}
      />

      <IntegrationRecordDrawer
        open={drawer.open}
        kind={drawer.kind}
        loading={drawer.loading}
        error={drawer.error}
        label={drawer.label}
        simulated={drawer.simulated}
        record={drawer.record}
        onClose={drawer.close}
      />

      <ConfirmDialog
        open={decisionDialog === 'approve'}
        title="Approve estimate"
        message={
          <>
            Approve the architect estimate for{' '}
            <span className="font-medium text-of-ink">{request.publicId}</span>
            {architectEstimateHours != null
              ? ` (${formatHoursLabel(architectEstimateHours)})`
              : ''}
            ? This authorizes the request for delivery planning.
          </>
        }
        confirmLabel="Approve Estimate"
        busy={decisionBusy}
        confirmDisabled={estimationVersion == null}
        onConfirm={() => {
          if (estimationVersion == null) return
          void handleApproveEstimate(estimationVersion)
        }}
        onCancel={closeDecisionDialog}
      >
        {decisionError ? (
          <p className="text-sm text-of-danger" role="alert">
            {decisionError}
          </p>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={decisionDialog === 'revision'}
        title="Request revision"
        message={
          <>
            Describe what needs to change in the architect estimate for{' '}
            <span className="font-medium text-of-ink">{request.publicId}</span>.
            The Solution Architect will reassess based on your feedback.
          </>
        }
        confirmLabel="Submit Revision Request"
        busy={decisionBusy}
        confirmDisabled={
          estimationVersion == null || revisionReason.trim().length === 0
        }
        onConfirm={() => {
          if (estimationVersion == null) return
          void handleRequestRevision(estimationVersion)
        }}
        onCancel={closeDecisionDialog}
      >
        <label className="block" htmlFor="revision-reason">
          <span className="text-sm font-medium text-of-ink">
            Reason for revision
          </span>
          <TextTextarea
            id="revision-reason"
            rows={4}
            disabled={decisionBusy}
            value={revisionReason}
            placeholder="Explain what should be revised."
            onChange={(event) => setRevisionReason(event.target.value)}
            className="mt-1.5"
          />
        </label>
        {decisionError ? (
          <p className="mt-2 text-sm text-of-danger" role="alert">
            {decisionError}
          </p>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        open={decisionDialog === 'withdraw'}
        title="Withdraw request"
        message={
          <>
            Withdraw{' '}
            <span className="font-medium text-of-ink">{request.publicId}</span>?
            This permanently closes the request and closes linked ServiceNow and
            Jira records. This cannot be undone.
          </>
        }
        confirmLabel="Withdraw Request"
        busy={decisionBusy}
        destructive
        confirmDisabled={withdrawReason.trim().length === 0}
        onConfirm={() => void handleWithdraw()}
        onCancel={closeDecisionDialog}
      >
        <label className="block" htmlFor="withdraw-reason">
          <span className="text-sm font-medium text-of-ink">
            Reason for withdrawal
          </span>
          <TextTextarea
            id="withdraw-reason"
            rows={4}
            disabled={decisionBusy}
            value={withdrawReason}
            placeholder="Explain why this request is being withdrawn."
            onChange={(event) => setWithdrawReason(event.target.value)}
            className="mt-1.5"
          />
        </label>
        {decisionError ? (
          <p className="mt-2 text-sm text-of-danger" role="alert">
            {decisionError}
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  )
}
