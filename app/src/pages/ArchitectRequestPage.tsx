import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import {
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextTextarea,
} from '../components/ui/Field'
import { IntegrationRecordDrawer } from '../components/integrations/IntegrationRecordDrawer'
import { useIntegrationDrawer } from '../hooks/useIntegrationDrawer'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'
import {
  displayValue,
  flowStatusLabel,
  flowStatusTone,
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'

interface Category {
  key: 'discovery' | 'development' | 'sit' | 'uat' | 'production'
  label: string
}

interface AssessmentForm {
  solutionApproach: string
  assessmentNotes: string
  assumptions: string
  dependencies: string
  risksConstraints: string
  discoveryHours: string
  developmentHours: string
  sitHours: string
  uatHours: string
  productionHours: string
}

const EMPTY_FORM: AssessmentForm = {
  solutionApproach: '',
  assessmentNotes: '',
  assumptions: '',
  dependencies: '',
  risksConstraints: '',
  discoveryHours: '',
  developmentHours: '',
  sitHours: '',
  uatHours: '',
  productionHours: '',
}

function hoursFrom(value: number | null | undefined): string {
  return value == null ? '' : String(value)
}

function parseHours(value: string): number | undefined {
  if (value.trim() === '') return undefined
  return Number(value)
}

export function ArchitectRequestPage() {
  const { requestId } = useParams()
  const { permissions } = useAuth()
  const drawer = useIntegrationDrawer()

  const [request, setRequest] = useState<{
    id: string
    publicId: string
    status: string
    submittedAt?: string | null
    totalEstimatedHours?: number | null
    estimationCategoryTotals?: Record<string, number> | null
    projectValues: Record<string, unknown>
    requester: { name: string; email: string }
    serviceNowRecord?: { snowNumber: string } | null
    flows: Array<{
      id: string
      flowKey: string
      name: string
      platform: string
      requestType: string
      values: Record<string, unknown>
      assessmentStatus: string
      jiraRecord?: {
        issueKey: string
        estimatedEffortHours?: number | null
      } | null
      assessment?: Record<string, unknown> | null
    }>
  } | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null)
  const [form, setForm] = useState<AssessmentForm>(EMPTY_FORM)
  const [assessmentMeta, setAssessmentMeta] = useState<{
    status: string
    aiSuggested?: Record<string, number | null>
    aiRationale?: string | null
    aiAssumptions?: string | null
    aiLimitations?: string | null
    aiUncertainty?: string | null
    aiHistoricalRefs?: string[] | null
  } | null>(null)
  const [historical, setHistorical] = useState<{
    comparableCount: number
    eligibleForAi: boolean
    message: string | null
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [aiLoading, setAiLoading] = useState(false)

  const loadRequest = useCallback(async () => {
    if (!requestId) return
    const data = await apiRequest<{
      request: NonNullable<typeof request>
      estimationCategories: Category[]
    }>(`/api/v1/architect/requests/${requestId}`)
    setRequest(data.request)
    setCategories(data.estimationCategories)
    setSelectedFlowId((current) => current ?? data.request.flows[0]?.id ?? null)
  }, [requestId])

  const loadFlowAssessment = useCallback(async (flowId: string) => {
    const data = await apiRequest<{
      assessment: {
        status: string
        solutionApproach: string
        assessmentNotes: string
        assumptions: string
        dependencies: string
        risksConstraints: string
        discoveryHours: number | null
        developmentHours: number | null
        sitHours: number | null
        uatHours: number | null
        productionHours: number | null
        aiSuggestedDiscovery: number | null
        aiSuggestedDevelopment: number | null
        aiSuggestedSit: number | null
        aiSuggestedUat: number | null
        aiSuggestedProduction: number | null
        aiRationale: string | null
        aiAssumptions: string | null
        aiLimitations: string | null
        aiUncertainty: string | null
        aiHistoricalRefs: string[] | null
      }
      historical: {
        comparableCount: number
        eligibleForAi: boolean
        message: string | null
      }
      estimationCategories: Category[]
    }>(`/api/v1/architect/flows/${flowId}/assessment`)

    setCategories(data.estimationCategories)
    setHistorical(data.historical)
    setAssessmentMeta({
      status: data.assessment.status,
      aiSuggested: {
        discovery: data.assessment.aiSuggestedDiscovery,
        development: data.assessment.aiSuggestedDevelopment,
        sit: data.assessment.aiSuggestedSit,
        uat: data.assessment.aiSuggestedUat,
        production: data.assessment.aiSuggestedProduction,
      },
      aiRationale: data.assessment.aiRationale,
      aiAssumptions: data.assessment.aiAssumptions,
      aiLimitations: data.assessment.aiLimitations,
      aiUncertainty: data.assessment.aiUncertainty,
      aiHistoricalRefs: data.assessment.aiHistoricalRefs,
    })
    setForm({
      solutionApproach: data.assessment.solutionApproach ?? '',
      assessmentNotes: data.assessment.assessmentNotes ?? '',
      assumptions: data.assessment.assumptions ?? '',
      dependencies: data.assessment.dependencies ?? '',
      risksConstraints: data.assessment.risksConstraints ?? '',
      discoveryHours: hoursFrom(data.assessment.discoveryHours),
      developmentHours: hoursFrom(data.assessment.developmentHours),
      sitHours: hoursFrom(data.assessment.sitHours),
      uatHours: hoursFrom(data.assessment.uatHours),
      productionHours: hoursFrom(data.assessment.productionHours),
    })
  }, [])

  useEffect(() => {
    if (!permissions?.canAssessRequests) return
    void loadRequest().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Failed to load request'),
    )
  }, [permissions?.canAssessRequests, loadRequest])

  useEffect(() => {
    if (!selectedFlowId || !permissions?.canAssessRequests) return
    void loadFlowAssessment(selectedFlowId)
      .then(async () => {
        await loadRequest()
      })
      .catch((err) =>
        setActionError(
          err instanceof ApiError ? err.message : 'Failed to load assessment',
        ),
      )
  }, [
    selectedFlowId,
    permissions?.canAssessRequests,
    loadFlowAssessment,
    loadRequest,
  ])

  const selectedFlow = useMemo(
    () => request?.flows.find((flow) => flow.id === selectedFlowId) ?? null,
    [request, selectedFlowId],
  )

  const architectTotal = useMemo(() => {
    const values = [
      parseHours(form.discoveryHours),
      parseHours(form.developmentHours),
      parseHours(form.sitHours),
      parseHours(form.uatHours),
      parseHours(form.productionHours),
    ]
    if (values.some((v) => v == null || Number.isNaN(v))) return null
    return values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  }, [form])

  const aiTotal = useMemo(() => {
    const suggested = assessmentMeta?.aiSuggested
    if (!suggested) return null
    const values = categories.map((category) => suggested[category.key])
    if (values.some((v) => v == null)) return null
    return values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  }, [assessmentMeta, categories])

  const finalized = assessmentMeta?.status === 'FINALIZED'

  async function saveDraft() {
    if (!selectedFlowId || finalized) return
    setBusy(true)
    setActionError(null)
    setActionMessage(null)
    try {
      await apiRequest(`/api/v1/architect/flows/${selectedFlowId}/assessment`, {
        method: 'PUT',
        body: JSON.stringify({
          solutionApproach: form.solutionApproach,
          assessmentNotes: form.assessmentNotes,
          assumptions: form.assumptions,
          dependencies: form.dependencies,
          risksConstraints: form.risksConstraints,
          discoveryHours: parseHours(form.discoveryHours) ?? null,
          developmentHours: parseHours(form.developmentHours) ?? null,
          sitHours: parseHours(form.sitHours) ?? null,
          uatHours: parseHours(form.uatHours) ?? null,
          productionHours: parseHours(form.productionHours) ?? null,
        }),
      })
      setActionMessage('Draft assessment saved.')
      await loadRequest()
      await loadFlowAssessment(selectedFlowId)
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  async function finalize() {
    if (!selectedFlowId || finalized || busy) return
    setBusy(true)
    setActionError(null)
    setActionMessage(null)
    try {
      await apiRequest(
        `/api/v1/architect/flows/${selectedFlowId}/assessment/finalize`,
        {
          method: 'POST',
          body: JSON.stringify({
            confirm: true,
            solutionApproach: form.solutionApproach,
            assessmentNotes: form.assessmentNotes,
            assumptions: form.assumptions,
            dependencies: form.dependencies,
            risksConstraints: form.risksConstraints,
            discoveryHours: parseHours(form.discoveryHours),
            developmentHours: parseHours(form.developmentHours),
            sitHours: parseHours(form.sitHours),
            uatHours: parseHours(form.uatHours),
            productionHours: parseHours(form.productionHours),
          }),
        },
      )
      setActionMessage('Estimate finalized and Jira staging record updated.')
      await loadRequest()
      await loadFlowAssessment(selectedFlowId)
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Finalization failed',
      )
    } finally {
      setBusy(false)
    }
  }

  async function generateAi() {
    if (!selectedFlowId || finalized) return
    setAiLoading(true)
    setActionError(null)
    setActionMessage(null)
    try {
      const result = await apiRequest<{
        eligibleForAi: boolean
        message: string | null
        comparableCount: number
      }>(`/api/v1/architect/flows/${selectedFlowId}/ai-estimate`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      if (!result.eligibleForAi) {
        setActionMessage(
          `${result.message ?? 'Not enough historical data.'} (${result.comparableCount} comparable)`,
        )
      } else {
        setActionMessage('AI estimate generated. Review and edit before finalizing.')
      }
      await loadFlowAssessment(selectedFlowId)
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'AI estimation failed',
      )
    } finally {
      setAiLoading(false)
    }
  }

  async function applyAiSuggestion() {
    if (!selectedFlowId || finalized) return
    setBusy(true)
    setActionError(null)
    try {
      await apiRequest(
        `/api/v1/architect/flows/${selectedFlowId}/use-ai-suggestion`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        },
      )
      await loadFlowAssessment(selectedFlowId)
      setActionMessage('AI suggestion copied into architect hours.')
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Could not apply suggestion',
      )
    } finally {
      setBusy(false)
    }
  }

  if (!permissions?.canAssessRequests) {
    return <Navigate to="/dashboard" replace />
  }

  if (error) {
    return (
      <Panel>
        <p className="text-sm text-rose-700">{error}</p>
      </Panel>
    )
  }

  if (!request) {
    return <p className="text-sm text-of-ink-muted">Loading architect request…</p>
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        title={String(request.projectValues.projectName ?? request.publicId)}
        description="Flow-level assessment and estimation workbench."
      />

      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={projectStatusTone(request.status)}>
          {projectStatusLabel(request.status)}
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
        {request.totalEstimatedHours != null ? (
          <Badge tone="success">{request.totalEstimatedHours}h project total</Badge>
        ) : null}
        <Link to="/architect" className="text-sm text-of-primary hover:underline">
          Back to queue
        </Link>
        <Link
          to={`/requests/${request.id}`}
          className="text-sm text-of-primary hover:underline"
        >
          Open request detail
        </Link>
      </div>

      <div className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Panel>
          <PanelHeader title="Integration flows" />
          <ul className="space-y-2">
            {request.flows.map((flow) => (
              <li key={flow.id}>
                <button
                  type="button"
                  onClick={() => setSelectedFlowId(flow.id)}
                  className={`w-full rounded-lg border px-3 py-3 text-left ${
                    selectedFlowId === flow.id
                      ? 'border-of-primary bg-of-primary-soft'
                      : 'border-of-border hover:bg-of-canvas'
                  }`}
                >
                  <p className="text-sm font-medium text-of-ink">
                    {flow.flowKey} · {flow.name}
                  </p>
                  <p className="mt-1 text-xs text-of-ink-muted">
                    {flow.platform} · {flow.requestType}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Badge tone={flowStatusTone(flow.assessmentStatus)}>
                      {flowStatusLabel(flow.assessmentStatus)}
                    </Badge>
                    {flow.jiraRecord ? (
                      <span className="text-xs text-of-primary">
                        {flow.jiraRecord.issueKey}
                      </span>
                    ) : null}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        {selectedFlow ? (
          <div className="space-y-6">
            <Panel>
              <PanelHeader
                title={`${selectedFlow.flowKey} requirements`}
                description="Submitted technical details and acceptance criteria."
              />
              <div className="mb-4 flex flex-wrap gap-2">
                <Badge tone="neutral">{selectedFlow.platform}</Badge>
                <Badge tone="neutral">{selectedFlow.requestType}</Badge>
                {selectedFlow.jiraRecord ? (
                  <button
                    type="button"
                    className="text-sm font-medium text-of-primary hover:underline"
                    onClick={() =>
                      void drawer.openRecord(
                        'jira',
                        selectedFlow.jiraRecord!.issueKey,
                      )
                    }
                  >
                    {selectedFlow.jiraRecord.issueKey}
                  </button>
                ) : null}
              </div>
              <dl className="grid gap-3 sm:grid-cols-2">
                {Object.entries(selectedFlow.values)
                  .filter(
                    ([key]) =>
                      ![
                        'flowKey',
                        'flowName',
                        'platform',
                        'flowRequestType',
                      ].includes(key),
                  )
                  .map(([key, value]) => (
                    <div key={key}>
                      <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                        {key}
                      </dt>
                      <dd className="mt-1 whitespace-pre-wrap text-sm text-of-ink">
                        {displayValue(value)}
                      </dd>
                    </div>
                  ))}
              </dl>
            </Panel>

            <Panel>
              <PanelHeader title="Architect assessment" />
              <div className="grid gap-4">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-of-ink-muted">
                    Solution approach
                  </span>
                  <TextTextarea
                    rows={4}
                    disabled={finalized || busy}
                    value={form.solutionApproach}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        solutionApproach: event.target.value,
                      }))
                    }
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-of-ink-muted">
                    Assessment notes
                  </span>
                  <TextTextarea
                    rows={3}
                    disabled={finalized || busy}
                    value={form.assessmentNotes}
                    onChange={(event) =>
                      setForm((prev) => ({
                        ...prev,
                        assessmentNotes: event.target.value,
                      }))
                    }
                  />
                </label>
                <div className="grid gap-4 md:grid-cols-3">
                  {(
                    [
                      ['assumptions', 'Assumptions'],
                      ['dependencies', 'Dependencies'],
                      ['risksConstraints', 'Risks / constraints'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="block">
                      <span className="mb-1 block text-xs font-medium text-of-ink-muted">
                        {label}
                      </span>
                      <TextTextarea
                        rows={3}
                        disabled={finalized || busy}
                        value={form[key]}
                        onChange={(event) =>
                          setForm((prev) => ({
                            ...prev,
                            [key]: event.target.value,
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>
            </Panel>

            <Panel>
              <PanelHeader
                title="Estimation comparison"
                description="AI suggestions are advisory. Architect hours are authoritative."
              />

              <div className="mb-4 flex flex-wrap items-center gap-3">
                {historical ? (
                  <Badge
                    tone={historical.eligibleForAi ? 'success' : 'warning'}
                  >
                    {historical.comparableCount} comparable historical record(s)
                  </Badge>
                ) : null}
                {!finalized && historical?.eligibleForAi ? (
                  <PrimaryButton
                    type="button"
                    disabled={aiLoading || busy}
                    onClick={() => void generateAi()}
                  >
                    {aiLoading ? 'Generating…' : 'Generate AI Estimate'}
                  </PrimaryButton>
                ) : null}
                {!finalized && assessmentMeta?.aiSuggested?.discovery != null ? (
                  <SecondaryButton
                    type="button"
                    disabled={busy}
                    onClick={() => void applyAiSuggestion()}
                  >
                    Use AI Suggestion
                  </SecondaryButton>
                ) : null}
              </div>

              {historical && !historical.eligibleForAi ? (
                <p className="mb-4 text-sm text-of-ink-secondary">
                  Not enough historical data for AI-suggested estimation. (
                  {historical.comparableCount} available)
                </p>
              ) : null}

              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-of-border text-of-ink-muted">
                    <tr>
                      <th className="px-2 py-2 font-medium">Activity</th>
                      <th className="px-2 py-2 font-medium">AI Suggested Hours</th>
                      <th className="px-2 py-2 font-medium">Architect Hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((category) => {
                      const fieldKey = `${category.key}Hours` as
                        | 'discoveryHours'
                        | 'developmentHours'
                        | 'sitHours'
                        | 'uatHours'
                        | 'productionHours'
                      return (
                        <tr
                          key={category.key}
                          className="border-b border-of-border/70"
                        >
                          <td className="px-2 py-3 align-middle">
                            {category.label}
                          </td>
                          <td className="px-2 py-3 align-middle text-of-ink-secondary">
                            {assessmentMeta?.aiSuggested?.[category.key] ?? '—'}
                          </td>
                          <td className="px-2 py-3 align-middle">
                            <TextInput
                              type="number"
                              min={0}
                              step="0.5"
                              disabled={finalized || busy}
                              value={form[fieldKey]}
                              onChange={(event) =>
                                setForm((prev) => ({
                                  ...prev,
                                  [fieldKey]: event.target.value,
                                }))
                              }
                              className="max-w-[8rem]"
                            />
                          </td>
                        </tr>
                      )
                    })}
                    <tr>
                      <td className="px-2 py-3 font-semibold">TOTAL</td>
                      <td className="px-2 py-3 font-semibold">
                        {aiTotal ?? '—'}
                      </td>
                      <td className="px-2 py-3 font-semibold">
                        {architectTotal ?? '—'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {assessmentMeta?.aiRationale ? (
                <div className="mt-4 space-y-2 rounded-lg bg-of-canvas p-4 text-sm">
                  <p className="font-medium text-of-ink">AI rationale</p>
                  <p className="whitespace-pre-wrap text-of-ink-secondary">
                    {assessmentMeta.aiRationale}
                  </p>
                  {assessmentMeta.aiHistoricalRefs?.length ? (
                    <p className="text-of-ink-muted">
                      Supporting Jira:{' '}
                      {assessmentMeta.aiHistoricalRefs.join(', ')}
                    </p>
                  ) : null}
                  {assessmentMeta.aiLimitations ? (
                    <p className="whitespace-pre-wrap text-of-ink-muted">
                      {assessmentMeta.aiLimitations}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </Panel>

            {actionError ? (
              <p className="text-sm text-rose-700" role="alert">
                {actionError}
              </p>
            ) : null}
            {actionMessage ? (
              <p className="text-sm text-emerald-700">{actionMessage}</p>
            ) : null}

            {!finalized ? (
              <div className="flex flex-wrap gap-3">
                <SecondaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => void saveDraft()}
                >
                  {busy ? 'Saving…' : 'Save Draft Assessment'}
                </SecondaryButton>
                <PrimaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => void finalize()}
                >
                  Finalize Estimate
                </PrimaryButton>
              </div>
            ) : (
              <Badge tone="success">Estimate finalized</Badge>
            )}
          </div>
        ) : null}
      </div>

      {request.estimationCategoryTotals ? (
        <Panel>
          <PanelHeader title="Project-level estimation totals" />
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-of-border text-of-ink-muted">
              <tr>
                <th className="px-2 py-2 font-medium">Activity</th>
                <th className="px-2 py-2 font-medium">Combined hours</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((category) => (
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
