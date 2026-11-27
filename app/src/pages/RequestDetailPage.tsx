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
  displayValue,
  flowStatusLabel,
  flowStatusTone,
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'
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

function fieldApplies(
  field: TemplateField,
  flow?: { platform: string; requestType: string },
): boolean {
  if (field.scope === 'PROJECT') return true
  if (!flow) return false
  if (field.platform && field.platform !== flow.platform) return false
  if (field.requestType && field.requestType !== flow.requestType) return false
  return true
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
  const projectFields = request.template.fields
    .filter((f) => f.scope === 'PROJECT')
    .sort((a, b) => a.displayOrder - b.displayOrder)
  const canSubmit =
    permissions?.canSubmitOwnRequest &&
    request.status === 'DRAFT' &&
    completeness.percent === 100 &&
    completeness.missing.length === 0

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
        <Badge
          tone={request.completenessPercent === 100 ? 'success' : 'primary'}
        >
          {request.completenessPercent}% complete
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
        <PanelHeader title="Project information" />
        <dl className="grid gap-4 sm:grid-cols-2">
          {projectFields.map((field) => (
            <div key={field.fieldKey}>
              <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                {field.label}
                {field.requiredMode === 'MANDATORY' ? ' *' : ''}
              </dt>
              <dd className="mt-1 text-sm text-of-ink">
                {displayValue(request.projectValues[field.fieldKey])}
              </dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Panel>
        <PanelHeader
          title="Flow inventory"
          description={`${request.flows.length} integration flow(s)`}
        />
        <ul className="space-y-4">
          {request.flows.map((flow) => {
            const flowFields = request.template.fields
              .filter((f) => f.scope === 'FLOW' && fieldApplies(f, flow))
              .sort((a, b) => a.displayOrder - b.displayOrder)
            return (
              <li
                key={flow.id}
                className="rounded-xl border border-of-border p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium text-of-ink">
                    {flow.flowKey} · {flow.name}
                  </p>
                  <Badge tone="neutral">{flow.platform}</Badge>
                  <Badge tone="neutral">{flow.requestType}</Badge>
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

                <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                  {flowFields.map((field) => (
                    <div key={`${flow.id}-${field.fieldKey}`}>
                      <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                        {field.label}
                      </dt>
                      <dd className="mt-1 text-sm text-of-ink">
                        {displayValue(flow.values[field.fieldKey])}
                      </dd>
                    </div>
                  ))}
                </dl>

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
            )
          })}
        </ul>
      </Panel>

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
          <PanelHeader title="Missing mandatory / conditional fields" />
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
            Form completeness: all mandatory and applicable conditional fields
            are present.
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
