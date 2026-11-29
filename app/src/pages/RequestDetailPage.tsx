import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { PrimaryButton, SecondaryButton } from '../components/ui/Field'
import { IntegrationRecordDrawer } from '../components/integrations/IntegrationRecordDrawer'
import { useIntegrationDrawer } from '../hooks/useIntegrationDrawer'
import { apiRequest, ApiError } from '../lib/api'
import {
  flowStatusLabel,
  flowStatusTone,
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
      } | null
    }>
    template: { fields: TemplateField[]; version: number }
    templateVersion: number
    serviceNowRecord?: {
      id: string
      snowNumber: string
      status: string
    } | null
    jiraRecords?: Array<{
      issueKey: string
      estimatedEffortHours?: number | null
    }>
    requester?: { name: string; email: string }
  }
  completeness: {
    percent: number
    missing: Array<{ fieldKey: string; scope: string; flowKey?: string }>
  }
  readOnly: boolean
  estimationCategories?: Array<{ key: string; label: string }>
}

export function RequestDetailPage() {
  const { requestId } = useParams()
  const { permissions } = useAuth()
  const [data, setData] = useState<RequestDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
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
  const primaryFlow = request.flows[0]
  const hasBusinessContext =
    Boolean(String(request.projectValues.projectName ?? '').trim()) ||
    Boolean(String(request.projectValues.expectedBusinessLogic ?? '').trim()) ||
    request.flows.length > 0
  const canSubmit =
    permissions?.canSubmitOwnRequest &&
    request.status === 'DRAFT' &&
    completeness.missing.length === 0 &&
    (completeness.percent === 100 || hasBusinessContext)

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        title={request.publicId}
        description={
          readOnly
            ? `Submitted requirements · Template v${request.templateVersion}`
            : `Final review before submission · Template v${request.templateVersion}`
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={projectStatusTone(request.status)}>
          {projectStatusLabel(request.status)}
        </Badge>
        <Badge tone={canSubmit || readOnly ? 'success' : 'primary'}>
          {readOnly ? 'Submitted' : canSubmit ? 'Ready to submit' : 'In progress'}
        </Badge>
        {request.serviceNowRecord ? (
          <button
            type="button"
            className="text-sm font-medium text-of-primary hover:underline"
            onClick={() =>
              void drawer.openRecord(
                'servicenow',
                request.serviceNowRecord!.snowNumber,
              )
            }
          >
            {request.serviceNowRecord.snowNumber}
          </button>
        ) : null}
        {request.submittedAt ? (
          <span className="text-sm text-of-ink-muted">
            Submitted {new Date(request.submittedAt).toLocaleString()}
          </span>
        ) : null}
        {request.totalEstimatedHours != null ? (
          <Badge tone="success">
            {request.totalEstimatedHours}h estimated
          </Badge>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-3">
        {!readOnly ? (
          <>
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
          </>
        ) : permissions?.canCreateDraft ? (
          <Badge tone="neutral">Submitted requirements are read-only</Badge>
        ) : null}
        {permissions?.canAssessRequests && request.status !== 'DRAFT' ? (
          <Link to={`/architect/${request.id}`}>
            <SecondaryButton type="button">Open in workbench</SecondaryButton>
          </Link>
        ) : null}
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
            <dd className="mt-1 text-sm text-of-ink">
              {formatTechnology(primaryFlow?.platform)}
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
            <dd className="mt-1 text-sm text-of-ink">
              {formatIntakeValue(request.projectValues.projectCode)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
              Expected go-live date
            </dt>
            <dd className="mt-1 text-sm text-of-ink">
              {formatIntakeValue(request.projectValues.expectedGoLiveDate)}
            </dd>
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
            title="Integration requirements"
            description={`${request.flows.length} associated requirement(s) for Architect assessment`}
          />
          <ul className="space-y-4">
            {request.flows.map((flow) => (
              <li
                key={flow.id}
                className="rounded-xl border border-of-border p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-of-ink">
                    {flow.flowKey} · {flow.name}
                  </p>
                  <Badge tone="neutral">{formatTechnology(flow.platform)}</Badge>
                  <Badge tone="neutral">
                    {formatRequestType(flow.requestType)}
                  </Badge>
                  {flow.assessmentStatus ? (
                    <Badge tone={flowStatusTone(flow.assessmentStatus)}>
                      {flowStatusLabel(flow.assessmentStatus)}
                    </Badge>
                  ) : null}
                  {flow.jiraRecord ? (
                    <button
                      type="button"
                      className="text-sm font-medium text-of-primary hover:underline"
                      onClick={() =>
                        void drawer.openRecord(
                          'jira',
                          flow.jiraRecord!.issueKey,
                        )
                      }
                    >
                      {flow.jiraRecord.issueKey}
                    </button>
                  ) : null}
                  {flow.assessment?.totalHours != null ? (
                    <span className="text-sm text-of-ink-muted">
                      {flow.assessment.totalHours}h
                    </span>
                  ) : null}
                </div>
                {flow.assessment?.solutionApproach ? (
                  <div className="mt-4 rounded-lg bg-of-canvas p-3">
                    <p className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                      Architect solution approach
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-of-ink">
                      {flow.assessment.solutionApproach}
                    </p>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {request.estimationCategoryTotals &&
      data.estimationCategories &&
      request.status !== 'DRAFT' ? (
        <Panel>
          <PanelHeader title="Project estimation totals" />
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-of-border text-of-ink-muted">
              <tr>
                <th className="px-2 py-2 font-medium">Activity</th>
                <th className="px-2 py-2 font-medium">Hours</th>
              </tr>
            </thead>
            <tbody>
              {data.estimationCategories.map((category) => (
                <tr key={category.key} className="border-b border-of-border/70">
                  <td className="px-2 py-2">{category.label}</td>
                  <td className="px-2 py-2">
                    {request.estimationCategoryTotals?.[category.key] ?? 0}
                  </td>
                </tr>
              ))}
              <tr>
                <td className="px-2 py-2 font-semibold">TOTAL</td>
                <td className="px-2 py-2 font-semibold">
                  {request.totalEstimatedHours ?? 0}
                </td>
              </tr>
            </tbody>
          </table>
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

      <IntegrationRecordDrawer
        open={drawer.open}
        kind={drawer.kind}
        loading={drawer.loading}
        error={drawer.error}
        label={drawer.label}
        record={drawer.record}
        onClose={drawer.close}
      />
    </div>
  )
}
