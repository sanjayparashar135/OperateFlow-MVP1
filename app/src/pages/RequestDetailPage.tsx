import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { PrimaryButton, SecondaryButton } from '../components/ui/Field'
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
  formatGoLiveDisplay,
  formatHours,
  formatHoursLabel,
} from '../lib/format'
import {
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
  finalized: FlowEstimationFinalized | null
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
}

type DetailTab = 'overview' | 'estimation' | 'activity'

const LIFECYCLE_STEPS = [
  { id: 'submitted', label: 'Submitted' },
  { id: 'assessment', label: 'Assessment' },
  { id: 'estimation', label: 'Estimation complete' },
] as const

function lifecycleActiveIndex(status: string): number {
  switch (status) {
    case 'SUBMITTED':
      return 0
    case 'ASSESSMENT_IN_PROGRESS':
    case 'PARTIALLY_ESTIMATED':
      return 1
    case 'ESTIMATION_COMPLETE':
      return 2
    default:
      return -1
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
}: {
  estimation: FlowEstimation
  showFlowHeading: boolean
  categories: Array<{ key: string; label: string }>
  solutionApproach: string | null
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
    const approved = finalized.totalHours
    const adjustment =
      approved != null && suggested != null
        ? Number((approved - suggested).toFixed(1))
        : null

    return (
      <Panel>
        {heading}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-of-border pb-4">
          <div className="grid flex-1 gap-4 sm:grid-cols-3">
            <SummaryMetric
              label="Approved Effort"
              value={formatHoursLabel(approved)}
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
            Reviewed and approved by the Solution Architect.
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
                        Approved hours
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
                        {formatHours(approved)}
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
  const drawer = useIntegrationDrawer()

  const load = useCallback(async () => {
    if (!requestId) return
    const payload = await apiRequest<RequestDetail>(
      `/api/v1/requests/${requestId}`,
    )
    setData(payload)
  }, [requestId])

  useEffect(() => {
    void load().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Failed to load'),
    )
  }, [load])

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
  const primaryFlow = request.flows[0]
  const estimationCategories = data.estimationCategories ?? []
  const finalizedFlowCount = flowEstimations.filter(
    (item) => item.finalized != null,
  ).length
  const isPartiallyEstimated =
    request.status === 'PARTIALLY_ESTIMATED' ||
    (finalizedFlowCount > 0 && finalizedFlowCount < request.flows.length)
  const isEstimationComplete =
    request.status === 'ESTIMATION_COMPLETE' ||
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
  const approvedEffort =
    isEstimationComplete || isPartiallyEstimated
      ? (request.totalEstimatedHours ?? null)
      : null
  const primaryTechnology = formatTechnology(primaryFlow?.platform)
  const goLive = formatGoLiveDisplay(request.projectValues.expectedGoLiveDate)
  const lifecycleIndex = lifecycleActiveIndex(request.status)

  const detailTabs = [
    { id: 'overview' as const, label: 'Overview' },
    { id: 'estimation' as const, label: 'Estimation' },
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
            {isEstimationComplete ? (
              <>
                <SummaryMetric
                  label="Approved Effort"
                  value={formatHoursLabel(approvedEffort)}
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
            ) : (
              <>
                <SummaryMetric
                  label="Suggested Effort"
                  value={formatHoursLabel(suggestedEffort)}
                  hint="Subject to architect approval."
                  emphasize
                />
                <SummaryMetric
                  label="Approved Effort"
                  value={
                    isPartiallyEstimated && approvedEffort != null
                      ? formatHoursLabel(approvedEffort)
                      : 'Pending'
                  }
                  hint={
                    isPartiallyEstimated
                      ? 'Partial approval in progress'
                      : undefined
                  }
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
                solutionApproach={
                  estimation.finalized
                    ? (flow?.assessment?.solutionApproach?.trim() || null)
                    : null
                }
              />
            )
          })
        )}

        {request.flows.length > 1 &&
        request.estimationCategoryTotals &&
        estimationCategories.length > 0 &&
        (isPartiallyEstimated || isEstimationComplete) ? (
          <Panel>
            <PanelHeader
              title={
                isEstimationComplete
                  ? 'Approved project totals'
                  : 'Partial approved totals'
              }
              description={
                isEstimationComplete
                  ? undefined
                  : `${finalizedFlowCount} of ${request.flows.length} flows approved so far.`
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
                    {isEstimationComplete ? 'Total' : 'Approved subtotal'}
                  </td>
                  <td className="px-2 py-2 text-right font-semibold tabular-nums">
                    {formatHours(request.totalEstimatedHours)}
                  </td>
                </tr>
              </tbody>
            </table>
          </Panel>
        ) : null}
      </TabPanel>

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
    </div>
  )
}
