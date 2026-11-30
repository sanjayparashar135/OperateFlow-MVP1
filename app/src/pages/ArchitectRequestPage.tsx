import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import {
  PrimaryButton,
  ReadOnlyText,
  SecondaryButton,
  TextInput,
  TextSelect,
  TextTextarea,
} from '../components/ui/Field'
import { Tabs, TabPanel } from '../components/ui/Tabs'
import {
  ReferenceRequestsTable,
  type ReferenceRequestRow,
} from '../components/estimation/ReferenceRequestsTable'
import { IntakeConversationViewer } from '../components/intake/IntakeConversationViewer'
import { describeSuggestionBasis } from '../lib/estimation-copy'
import { IntegrationRecordDrawer } from '../components/integrations/IntegrationRecordDrawer'
import { useIntegrationDrawer } from '../hooks/useIntegrationDrawer'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'
import {
  formatDateTime,
  formatHours,
  formatHoursLabel,
} from '../lib/format'
import {
  formatIntakeValue,
  formatRequestType,
  formatTechnology,
} from '../lib/intake-display'
import {
  flowStatusLabel,
  flowStatusTone,
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'

type CategoryKey =
  | 'discovery'
  | 'development'
  | 'sit'
  | 'uat'
  | 'production'

interface Category {
  key: CategoryKey
  label: string
}

type HourFieldKey =
  | 'discoveryHours'
  | 'developmentHours'
  | 'sitHours'
  | 'uatHours'
  | 'productionHours'

type AiApplyField =
  | 'solutionApproach'
  | 'assumptions'
  | 'dependencies'
  | 'risksConstraints'

type AiGenerationStatus =
  | 'NOT_GENERATED'
  | 'GENERATING'
  | 'GENERATED'
  | 'FAILED'

type WorkbenchTab = 'requirements' | 'assessment' | 'estimation'

interface EstimationBreakdown {
  discovery: number
  development: number
  sit: number
  uat: number
  production: number
}

interface HistoricalReference {
  issueKey: string
  summary?: string
  estimatedEffortHours?: number
  totalHours?: number
}

interface HistoricalSnapshot {
  categoryLabel?: string
  referenceCount?: number
  averageTotal?: number
  minTotal?: number
  maxTotal?: number
  averageByCategory?: Partial<EstimationBreakdown>
  referenceIssueKeys?: string[]
  references?: Array<{
    issueKey: string
    summary?: string
    totalHours: number
  }>
  calculatedAt?: string
}

interface HistoricalContext {
  comparableCount: number
  available: boolean
  classificationResolved: boolean
  categoryLabel: string | null
  message: string | null
  historical: HistoricalReference[]
  statistics: {
    count: number
    averageTotal: number
    minTotal: number
    maxTotal: number
    averageByCategory: EstimationBreakdown
  } | null
  snapshot: HistoricalSnapshot | null
  baseline: HistoricalSnapshot | null
  indicative: HistoricalSnapshot | null
}

interface AssessmentPayload {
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
  aiSuggestedTotal: number | null
  historicalBaselineSnapshot: HistoricalSnapshot | null
  historicalBaselineSource: string | null
  submissionIndicativeSnapshot: HistoricalSnapshot | null
  estimationAdjustmentReason: string | null
  architectRevisionResponse: string | null
  estimationVersion?: number | null
  aiGenerationStatus: AiGenerationStatus
  aiGenerationError: string | null
  aiSuggestedSolutionApproach: string | null
  aiAssumptions: string | null
  aiSuggestedDependencies: string | null
  aiSuggestedRisks: string | null
  aiGeneratedAt: string | null
  aiLimitations: string | null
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
  estimationAdjustmentReason: string
  architectRevisionResponse: string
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
  estimationAdjustmentReason: '',
  architectRevisionResponse: '',
}

const HOUR_FIELD_BY_CATEGORY: Record<CategoryKey, HourFieldKey> = {
  discovery: 'discoveryHours',
  development: 'developmentHours',
  sit: 'sitHours',
  uat: 'uatHours',
  production: 'productionHours',
}

const AI_APPLY_FIELDS: Array<{ key: AiApplyField; label: string }> = [
  { key: 'solutionApproach', label: 'Solution approach' },
  { key: 'assumptions', label: 'Assumptions' },
  { key: 'dependencies', label: 'Dependencies' },
  { key: 'risksConstraints', label: 'Risks & constraints' },
]

const WORKBENCH_TABS: Array<{ id: WorkbenchTab; label: string }> = [
  { id: 'requirements', label: 'Requirements' },
  { id: 'assessment', label: 'Assessment' },
  { id: 'estimation', label: 'Estimation' },
]

function hoursFrom(value: number | null | undefined): string {
  return value == null ? '' : String(value)
}

function parseHours(value: string): number | undefined {
  if (value.trim() === '') return undefined
  return Number(value)
}

function asSnapshot(value: unknown): HistoricalSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as HistoricalSnapshot
}

function formatSignedHoursDelta(value: number): string {
  return `${value > 0 ? '+' : ''}${formatHours(value)}h`
}

function hoursDiffer(
  architect: Record<HourFieldKey, string>,
  averages: Partial<EstimationBreakdown> | null | undefined,
): boolean {
  if (!averages) return false
  return (Object.keys(HOUR_FIELD_BY_CATEGORY) as CategoryKey[]).some((key) => {
    const actual = parseHours(architect[HOUR_FIELD_BY_CATEGORY[key]])
    const suggested = averages[key]
    if (actual == null || suggested == null) return false
    return Math.abs(actual - suggested) > 0.05
  })
}

function hasAnyArchitectHours(form: AssessmentForm): boolean {
  return (
    form.discoveryHours.trim() !== '' ||
    form.developmentHours.trim() !== '' ||
    form.sitHours.trim() !== '' ||
    form.uatHours.trim() !== '' ||
    form.productionHours.trim() !== ''
  )
}

function suggestionForField(
  assessment: AssessmentPayload | null,
  field: AiApplyField,
): string {
  if (!assessment) return ''
  if (field === 'solutionApproach') {
    return assessment.aiSuggestedSolutionApproach?.trim() ?? ''
  }
  if (field === 'assumptions') return assessment.aiAssumptions?.trim() ?? ''
  if (field === 'dependencies') {
    return assessment.aiSuggestedDependencies?.trim() ?? ''
  }
  return assessment.aiSuggestedRisks?.trim() ?? ''
}

function currentValueForField(form: AssessmentForm, field: AiApplyField): string {
  return form[field].trim()
}

function formFromAssessment(assessment: AssessmentPayload): AssessmentForm {
  return {
    solutionApproach: assessment.solutionApproach ?? '',
    assessmentNotes: assessment.assessmentNotes ?? '',
    assumptions: assessment.assumptions ?? '',
    dependencies: assessment.dependencies ?? '',
    risksConstraints: assessment.risksConstraints ?? '',
    discoveryHours: hoursFrom(assessment.discoveryHours),
    developmentHours: hoursFrom(assessment.developmentHours),
    sitHours: hoursFrom(assessment.sitHours),
    uatHours: hoursFrom(assessment.uatHours),
    productionHours: hoursFrom(assessment.productionHours),
    estimationAdjustmentReason: assessment.estimationAdjustmentReason ?? '',
    architectRevisionResponse: assessment.architectRevisionResponse ?? '',
  }
}

function TicketChip({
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

function Metric({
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
      <p className="of-meta m-0 font-medium">{label}</p>
      <p
        className={`mt-1 tabular-nums tracking-tight text-of-ink ${
          emphasize ? 'text-2xl font-semibold' : 'text-lg font-semibold'
        }`}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-of-ink-muted">{hint}</p> : null}
    </div>
  )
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
    latestRevisionReason?: string | null
    latestRevisionAt?: string | null
    currentEstimationVersion?: number | null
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
  const [assessment, setAssessment] = useState<AssessmentPayload | null>(null)
  const [historical, setHistorical] = useState<HistoricalContext | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [aiLoading, setAiLoading] = useState(false)
  const [showAiPreview, setShowAiPreview] = useState(false)
  const [selectedAiFields, setSelectedAiFields] = useState<AiApplyField[]>(
    AI_APPLY_FIELDS.map((field) => field.key),
  )
  const [classifyPlatform, setClassifyPlatform] = useState<'OIC' | 'OMFT'>('OIC')
  const [classifyRequestType, setClassifyRequestType] = useState<
    'NEW' | 'ENHANCEMENT'
  >('NEW')
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('assessment')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [conversationOpen, setConversationOpen] = useState(false)
  const [referenceTitles, setReferenceTitles] = useState<
    Record<string, string>
  >({})
  const [formHydratedForFlow, setFormHydratedForFlow] = useState<string | null>(
    null,
  )

  const autoAiAttemptedRef = useRef<Set<string>>(new Set())
  const draftCacheRef = useRef<Map<string, AssessmentForm>>(new Map())
  const dirtyByFlowRef = useRef<Map<string, boolean>>(new Map())
  const defaultTabSetForFlowRef = useRef<string | null>(null)
  const formRef = useRef(form)
  const selectedFlowIdRef = useRef(selectedFlowId)

  useEffect(() => {
    formRef.current = form
  }, [form])

  useEffect(() => {
    selectedFlowIdRef.current = selectedFlowId
  }, [selectedFlowId])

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

  const applyAssessmentResponse = useCallback(
    (
      data: {
        assessment: AssessmentPayload
        historical: HistoricalContext
        referenceTitles?: Record<string, string>
        estimationCategories: Category[]
      },
      flowId: string,
      options?: { preserveLocalDraft?: boolean },
    ) => {
      setCategories(data.estimationCategories)
      setHistorical(data.historical)
      setReferenceTitles(data.referenceTitles ?? {})
      setAssessment({
        ...data.assessment,
        historicalBaselineSnapshot: asSnapshot(
          data.assessment.historicalBaselineSnapshot,
        ),
        submissionIndicativeSnapshot: asSnapshot(
          data.assessment.submissionIndicativeSnapshot,
        ),
      })

      const cached = draftCacheRef.current.get(flowId)
      const shouldPreserve =
        Boolean(options?.preserveLocalDraft) &&
        Boolean(cached) &&
        dirtyByFlowRef.current.get(flowId) === true
      if (shouldPreserve && cached) {
        setForm(cached)
      } else {
        const nextForm = formFromAssessment(data.assessment)
        setForm(nextForm)
        draftCacheRef.current.set(flowId, nextForm)
        dirtyByFlowRef.current.set(flowId, false)
      }
      setFormHydratedForFlow(flowId)
    },
    [],
  )

  const loadFlowAssessment = useCallback(
    async (flowId: string, options?: { preserveLocalDraft?: boolean }) => {
      const data = await apiRequest<{
        assessment: AssessmentPayload
        historical: HistoricalContext
        referenceTitles?: Record<string, string>
        estimationCategories: Category[]
      }>(`/api/v1/architect/flows/${flowId}/assessment`)
      applyAssessmentResponse(data, flowId, options)
      return data
    },
    [applyAssessmentResponse],
  )

  useEffect(() => {
    if (!permissions?.canAssessRequests) return
    void loadRequest().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Failed to load request'),
    )
  }, [permissions?.canAssessRequests, loadRequest])

  useEffect(() => {
    if (!selectedFlowId || !permissions?.canAssessRequests) return
    setShowAiPreview(false)
    setActionError(null)
    setActionMessage(null)
    setDetailsOpen(false)
    const preserveLocalDraft =
      dirtyByFlowRef.current.get(selectedFlowId) === true
    void loadFlowAssessment(selectedFlowId, { preserveLocalDraft })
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

  useEffect(() => {
    if (!selectedFlow) return
    if (selectedFlow.platform === 'OIC' || selectedFlow.platform === 'OMFT') {
      setClassifyPlatform(selectedFlow.platform)
    }
    if (
      selectedFlow.requestType === 'NEW' ||
      selectedFlow.requestType === 'ENHANCEMENT'
    ) {
      setClassifyRequestType(selectedFlow.requestType)
    }
  }, [selectedFlow])

  const finalized = assessment?.status === 'FINALIZED'
  const needsClassification =
    Boolean(selectedFlow) &&
    (selectedFlow?.platform === 'UNKNOWN' ||
      selectedFlow?.requestType === 'UNKNOWN')

  useEffect(() => {
    if (!selectedFlowId || formHydratedForFlow !== selectedFlowId) return
    if (defaultTabSetForFlowRef.current === selectedFlowId) return
    defaultTabSetForFlowRef.current = selectedFlowId
    setActiveTab(needsClassification ? 'requirements' : 'assessment')
  }, [selectedFlowId, formHydratedForFlow, needsClassification])

  const historicalAverages = useMemo(() => {
    const fromBaseline = assessment?.historicalBaselineSnapshot?.averageByCategory
    if (fromBaseline) return fromBaseline
    if (historical?.baseline?.averageByCategory) {
      return historical.baseline.averageByCategory
    }
    if (historical?.statistics?.averageByCategory) {
      return historical.statistics.averageByCategory
    }
    return {
      discovery: assessment?.aiSuggestedDiscovery ?? undefined,
      development: assessment?.aiSuggestedDevelopment ?? undefined,
      sit: assessment?.aiSuggestedSit ?? undefined,
      uat: assessment?.aiSuggestedUat ?? undefined,
      production: assessment?.aiSuggestedProduction ?? undefined,
    }
  }, [assessment, historical])

  const historicalTotal = useMemo(() => {
    const snapshotTotal =
      assessment?.historicalBaselineSnapshot?.averageTotal ??
      historical?.baseline?.averageTotal ??
      historical?.statistics?.averageTotal ??
      assessment?.aiSuggestedTotal
    return snapshotTotal ?? null
  }, [assessment, historical])

  const historicalAvailable = Boolean(
    historical?.available ||
      (assessment?.historicalBaselineSnapshot &&
        (assessment.historicalBaselineSnapshot.referenceCount ?? 0) > 0),
  )

  const referenceRows = useMemo<ReferenceRequestRow[]>(() => {
    const withTitle = (issueKey: string, summary: string | undefined) =>
      referenceTitles[issueKey] ?? summary ?? null
    const fromBaseline = assessment?.historicalBaselineSnapshot?.references
    if (fromBaseline?.length) {
      return fromBaseline.map((item) => ({
        issueKey: item.issueKey,
        title: withTitle(item.issueKey, item.summary),
        totalHours: item.totalHours,
      }))
    }
    if (historical?.baseline?.references?.length) {
      return historical.baseline.references.map((item) => ({
        issueKey: item.issueKey,
        title: withTitle(item.issueKey, item.summary),
        totalHours: item.totalHours,
      }))
    }
    if (historical?.historical?.length) {
      return historical.historical.map((item) => ({
        issueKey: item.issueKey,
        title: withTitle(item.issueKey, item.summary),
        totalHours: item.totalHours ?? item.estimatedEffortHours ?? null,
      }))
    }
    return []
  }, [assessment, historical, referenceTitles])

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

  const hoursAdjusted = useMemo(
    () => hoursDiffer(form, historicalAverages) && historicalAvailable,
    [form, historicalAverages, historicalAvailable],
  )

  const adjustmentDelta =
    hoursAdjusted && architectTotal != null && historicalTotal != null
      ? architectTotal - historicalTotal
      : null

  useEffect(() => {
    if (!selectedFlowId || !assessment || finalized || needsClassification) {
      return
    }
    const status = assessment.aiGenerationStatus
    if (status !== 'NOT_GENERATED' && status !== 'FAILED') return
    if (autoAiAttemptedRef.current.has(selectedFlowId)) return
    autoAiAttemptedRef.current.add(selectedFlowId)

    let cancelled = false
    setAiLoading(true)
    setActionError(null)
    void apiRequest<{
      status: AiGenerationStatus
      skipped?: boolean
      reason?: string
    }>(`/api/v1/architect/flows/${selectedFlowId}/ai-assessment`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
      .then(async () => {
        if (cancelled) return
        await loadFlowAssessment(selectedFlowId, {
          preserveLocalDraft:
            dirtyByFlowRef.current.get(selectedFlowId) === true,
        })
        setActionMessage('AI-assisted assessment ready for review.')
      })
      .catch((err) => {
        if (cancelled) return
        setActionError(
          err instanceof ApiError
            ? err.message
            : 'AI assessment generation failed',
        )
        void loadFlowAssessment(selectedFlowId, {
          preserveLocalDraft:
            dirtyByFlowRef.current.get(selectedFlowId) === true,
        }).catch(() => undefined)
      })
      .finally(() => {
        if (!cancelled) setAiLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    selectedFlowId,
    assessment,
    finalized,
    needsClassification,
    loadFlowAssessment,
  ])

  function cacheCurrentDraft() {
    const flowId = selectedFlowIdRef.current
    if (!flowId) return
    draftCacheRef.current.set(flowId, formRef.current)
  }

  function selectFlow(flowId: string) {
    if (flowId === selectedFlowId) return
    cacheCurrentDraft()
    setSelectedFlowId(flowId)
  }

  function updateForm(updater: (prev: AssessmentForm) => AssessmentForm) {
    setForm((prev) => {
      const next = updater(prev)
      if (selectedFlowId) {
        draftCacheRef.current.set(selectedFlowId, next)
        dirtyByFlowRef.current.set(selectedFlowId, true)
      }
      return next
    })
  }

  function focusInvalidField(message: string) {
    if (/adjustment|revision response|requester feedback/i.test(message)) {
      setActiveTab('estimation')
      return
    }
    if (/classification|technology|request type/i.test(message)) {
      setActiveTab('requirements')
      return
    }
    if (/approach|assumption|dependenc|risk|notes/i.test(message)) {
      setActiveTab('assessment')
    }
  }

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
          estimationAdjustmentReason:
            form.estimationAdjustmentReason.trim() || null,
          architectRevisionResponse:
            form.architectRevisionResponse.trim() || null,
        }),
      })
      dirtyByFlowRef.current.set(selectedFlowId, false)
      setActionMessage('Draft assessment saved.')
      await loadRequest()
      await loadFlowAssessment(selectedFlowId)
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Save failed'
      setActionError(message)
      focusInvalidField(message)
    } finally {
      setBusy(false)
    }
  }

  async function finalize() {
    if (!selectedFlowId || finalized || busy) return
    if (hoursAdjusted && form.estimationAdjustmentReason.trim().length < 8) {
      const message =
        'Adjustment justification is required when architect hours differ from the suggested estimate (minimum 8 characters).'
      setActionError(message)
      focusInvalidField(message)
      return
    }
    const revisionCycle =
      request?.status === 'REVISION_REQUESTED' ||
      request?.status === 'REASSESSMENT_IN_PROGRESS' ||
      Boolean(request?.latestRevisionReason) ||
      (assessment?.estimationVersion ?? 0) > 0
    if (
      revisionCycle &&
      form.architectRevisionResponse.trim().length < 8
    ) {
      const message =
        'An architect response explaining how requester feedback was addressed is required (minimum 8 characters).'
      setActionError(message)
      focusInvalidField(message)
      return
    }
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
            estimationAdjustmentReason:
              form.estimationAdjustmentReason.trim() || null,
            architectRevisionResponse:
              form.architectRevisionResponse.trim() || null,
          }),
        },
      )
      draftCacheRef.current.delete(selectedFlowId)
      dirtyByFlowRef.current.set(selectedFlowId, false)
      setActionMessage('Assessment finalized.')
      setShowAiPreview(false)
      await loadRequest()
      await loadFlowAssessment(selectedFlowId)
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Finalization failed'
      setActionError(message)
      focusInvalidField(message)
    } finally {
      setBusy(false)
    }
  }

  async function regenerateAiAssessment() {
    if (!selectedFlowId || finalized) return
    const confirmed = window.confirm(
      'Regenerate AI-assisted assessment? Existing AI suggestions will be replaced. Architect fields are not overwritten until you apply them.',
    )
    if (!confirmed) return

    setAiLoading(true)
    setActionError(null)
    setActionMessage(null)
    try {
      await apiRequest(
        `/api/v1/architect/flows/${selectedFlowId}/ai-assessment`,
        {
          method: 'POST',
          body: JSON.stringify({ forceRegenerate: true }),
        },
      )
      await loadFlowAssessment(selectedFlowId, {
        preserveLocalDraft:
          dirtyByFlowRef.current.get(selectedFlowId) === true,
      })
      setShowAiPreview(true)
      setSelectedAiFields(AI_APPLY_FIELDS.map((field) => field.key))
      setActionMessage(
        'Assessment regenerated. Review the preview and apply selected fields if needed.',
      )
      setActiveTab('assessment')
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'AI assessment regeneration failed',
      )
      void loadFlowAssessment(selectedFlowId, {
        preserveLocalDraft:
          dirtyByFlowRef.current.get(selectedFlowId) === true,
      }).catch(() => undefined)
    } finally {
      setAiLoading(false)
    }
  }

  async function applySelectedAiFields() {
    if (!selectedFlowId || finalized || selectedAiFields.length === 0) return

    const needsOverwrite = selectedAiFields.some((field) => {
      const suggestion = suggestionForField(assessment, field)
      const current = currentValueForField(form, field)
      return Boolean(suggestion) && Boolean(current) && suggestion !== current
    })

    let confirmOverwrite = false
    if (needsOverwrite) {
      const confirmed = window.confirm(
        'Some selected fields already have architect content. Overwrite them with AI suggestions? Assessment Notes are never overwritten.',
      )
      if (!confirmed) return
      confirmOverwrite = true
    }

    setBusy(true)
    setActionError(null)
    try {
      await apiRequest(
        `/api/v1/architect/flows/${selectedFlowId}/use-ai-suggestion`,
        {
          method: 'POST',
          body: JSON.stringify({
            fields: selectedAiFields,
            confirmOverwrite,
          }),
        },
      )
      await loadFlowAssessment(selectedFlowId)
      setActionMessage('Selected AI suggestions applied.')
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Could not apply AI suggestion',
      )
    } finally {
      setBusy(false)
    }
  }

  async function applySuggestedEstimate() {
    if (!selectedFlowId || finalized) return
    const needsConfirm = hasAnyArchitectHours(form)
    let confirmOverwrite = false
    if (needsConfirm) {
      const confirmed = window.confirm(
        'Architect estimate values already exist. Replace them with the suggested estimate?',
      )
      if (!confirmed) return
      confirmOverwrite = true
    }

    setBusy(true)
    setActionError(null)
    try {
      await apiRequest(
        `/api/v1/architect/flows/${selectedFlowId}/use-historical-averages`,
        {
          method: 'POST',
          body: JSON.stringify({ confirmOverwrite }),
        },
      )
      await loadFlowAssessment(selectedFlowId)
      setActionMessage('Suggested estimate applied.')
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Could not apply suggested estimate',
      )
    } finally {
      setBusy(false)
    }
  }

  async function refreshHistoricalBaseline() {
    if (!selectedFlowId || finalized) return
    setBusy(true)
    setActionError(null)
    try {
      await apiRequest(
        `/api/v1/architect/flows/${selectedFlowId}/historical/refresh`,
        { method: 'POST', body: JSON.stringify({}) },
      )
      await loadFlowAssessment(selectedFlowId, {
        preserveLocalDraft:
          dirtyByFlowRef.current.get(selectedFlowId) === true,
      })
      setActionMessage('Suggestion refreshed.')
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Could not refresh suggestion',
      )
    } finally {
      setBusy(false)
    }
  }

  async function confirmClassification() {
    if (!selectedFlowId || finalized) return
    setBusy(true)
    setActionError(null)
    setActionMessage(null)
    try {
      await apiRequest(
        `/api/v1/architect/flows/${selectedFlowId}/classification`,
        {
          method: 'POST',
          body: JSON.stringify({
            platform: classifyPlatform,
            requestType: classifyRequestType,
          }),
        },
      )
      autoAiAttemptedRef.current.delete(selectedFlowId)
      draftCacheRef.current.delete(selectedFlowId)
      dirtyByFlowRef.current.set(selectedFlowId, false)
      defaultTabSetForFlowRef.current = null
      setActionMessage('Classification confirmed. Reloading assessment…')
      await loadRequest()
      await loadFlowAssessment(selectedFlowId)
      setActiveTab('assessment')
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Could not confirm classification',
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

  const projectValues = request.projectValues
  const generationStatus = assessment?.aiGenerationStatus ?? 'NOT_GENERATED'
  const categoryLabel =
    historical?.categoryLabel ??
    assessment?.historicalBaselineSnapshot?.categoryLabel ??
    null
  const referenceCount =
    historical?.comparableCount ??
    assessment?.historicalBaselineSnapshot?.referenceCount ??
    0
  const statsMin =
    historical?.statistics?.minTotal ??
    assessment?.historicalBaselineSnapshot?.minTotal ??
    null
  const statsMax =
    historical?.statistics?.maxTotal ??
    assessment?.historicalBaselineSnapshot?.maxTotal ??
    null
  const calculatedAt =
    assessment?.historicalBaselineSnapshot?.calculatedAt ??
    historical?.baseline?.calculatedAt ??
    historical?.indicative?.calculatedAt ??
    null
  const requestTitle =
    formatIntakeValue(projectValues.projectName) || request.publicId
  const multiFlow = request.flows.length > 1
  const suggestedLabel = formatHoursLabel(
    historicalAvailable ? historicalTotal : null,
  )
  const architectLabel = formatHoursLabel(architectTotal)
  const finalizedLabel = finalized
    ? formatHoursLabel(architectTotal)
    : '—'
  const showRevisionFeedback =
    Boolean(request.latestRevisionReason) ||
    request.status === 'REVISION_REQUESTED' ||
    request.status === 'REASSESSMENT_IN_PROGRESS'
  const needsRevisionResponse =
    !finalized &&
    (request.status === 'REVISION_REQUESTED' ||
      request.status === 'REASSESSMENT_IN_PROGRESS' ||
      Boolean(request.latestRevisionReason) ||
      (assessment?.estimationVersion ?? 0) > 0)
  const previousEstimateHours = request.totalEstimatedHours ?? null

  return (
    <div className="of-page flex w-full flex-col gap-4">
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
              {selectedFlow && request.flows.length > 1 ? (
                <Badge tone={flowStatusTone(selectedFlow.assessmentStatus)}>
                  {flowStatusLabel(selectedFlow.assessmentStatus)}
                </Badge>
              ) : null}
              <span className="text-sm text-of-ink-muted">{request.publicId}</span>
              {request.serviceNowRecord ? (
                <TicketChip
                  label={request.serviceNowRecord.snowNumber}
                  onClick={() =>
                    void drawer.openRecord(
                      'servicenow',
                      request.serviceNowRecord!.snowNumber,
                    )
                  }
                />
              ) : null}
              {selectedFlow?.jiraRecord ? (
                <TicketChip
                  label={selectedFlow.jiraRecord.issueKey}
                  onClick={() =>
                    void drawer.openRecord(
                      'jira',
                      selectedFlow.jiraRecord!.issueKey,
                    )
                  }
                />
              ) : null}
              {selectedFlow ? (
                <span className="text-sm text-of-ink-muted">
                  {formatTechnology(selectedFlow.platform)} ·{' '}
                  {formatRequestType(selectedFlow.requestType)}
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link to="/architect">
              <SecondaryButton type="button">Back to queue</SecondaryButton>
            </Link>
            <Link to={`/requests/${request.id}`}>
              <SecondaryButton type="button">Open request detail</SecondaryButton>
            </Link>
          </div>
        </div>

        <Panel className="!p-4">
          <div className="grid gap-4 sm:grid-cols-3">
            {finalized ? (
              <>
                <Metric
                  label="Finalized Estimate"
                  value={finalizedLabel}
                  emphasize
                />
                <Metric label="Suggested Effort" value={suggestedLabel} />
                <Metric
                  label="Adjustment"
                  value={
                    adjustmentDelta == null
                      ? hoursAdjusted
                        ? '—'
                        : 'None'
                      : formatSignedHoursDelta(adjustmentDelta)
                  }
                />
              </>
            ) : (
              <>
                <Metric label="Suggested Effort" value={suggestedLabel} />
                <Metric
                  label="Architect Estimate"
                  value={architectLabel}
                  emphasize
                />
                <Metric
                  label="Adjustment"
                  value={
                    adjustmentDelta == null
                      ? hoursAdjusted
                        ? '—'
                        : 'None'
                      : formatSignedHoursDelta(adjustmentDelta)
                  }
                />
              </>
            )}
          </div>
        </Panel>

        {showRevisionFeedback && request.latestRevisionReason ? (
          <Panel className="border-amber-200 bg-amber-50/60">
            <PanelHeader
              title="Requester revision feedback"
              description={
                request.latestRevisionAt
                  ? `Requested ${formatDateTime(request.latestRevisionAt)}`
                  : undefined
              }
            />
            <div className="mb-3 grid gap-3 sm:grid-cols-2">
              <Metric
                label="Previous estimate"
                value={formatHoursLabel(previousEstimateHours)}
              />
              <Metric
                label="Status"
                value={projectStatusLabel(request.status)}
              />
            </div>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-of-ink">
              {request.latestRevisionReason}
            </p>
          </Panel>
        ) : null}

        {multiFlow ? (
          <div className="flex flex-wrap gap-2">
            {request.flows.map((flow) => {
              const selected = flow.id === selectedFlowId
              return (
                <button
                  key={flow.id}
                  type="button"
                  onClick={() => selectFlow(flow.id)}
                  className={`max-w-full rounded-lg border px-3 py-2 text-left transition-colors ${
                    selected
                      ? 'border-of-primary bg-of-primary-soft'
                      : 'border-of-border bg-of-surface hover:bg-of-canvas'
                  }`}
                >
                  <span className="block max-w-[16rem] truncate text-sm font-medium text-of-ink">
                    {flow.flowKey} · {flow.name}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-2">
                    <Badge tone={flowStatusTone(flow.assessmentStatus)}>
                      {flowStatusLabel(flow.assessmentStatus)}
                    </Badge>
                    {flow.jiraRecord ? (
                      <span className="font-mono text-xs text-of-ink-muted">
                        {flow.jiraRecord.issueKey}
                      </span>
                    ) : null}
                  </span>
                </button>
              )
            })}
          </div>
        ) : selectedFlow ? (
          <p className="text-sm text-of-ink-muted">
            {selectedFlow.flowKey} · {selectedFlow.name}
          </p>
        ) : null}
      </header>

      {selectedFlow ? (
        <>
          <Tabs
            tabs={WORKBENCH_TABS}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel="Architect workbench sections"
          />

          <TabPanel
            id="requirements"
            active={activeTab === 'requirements'}
            className="pt-4"
          >
            <Panel>
              <PanelHeader
                title="Business requirements"
                action={
                  <SecondaryButton
                    type="button"
                    onClick={() => setConversationOpen(true)}
                  >
                    View intake conversation
                  </SecondaryButton>
                }
              />
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="of-meta m-0 font-medium">
                    Technology
                  </dt>
                  <dd className="mt-1 text-sm text-of-ink">
                    {formatTechnology(selectedFlow.platform)}
                  </dd>
                </div>
                <div>
                  <dt className="of-meta m-0 font-medium">
                    Request type
                  </dt>
                  <dd className="mt-1 text-sm text-of-ink">
                    {formatRequestType(selectedFlow.requestType)}
                  </dd>
                </div>
                <div>
                  <dt className="of-meta m-0 font-medium">
                    Project code
                  </dt>
                  <dd className="mt-1 break-words text-sm text-of-ink">
                    {formatIntakeValue(projectValues.projectCode)}
                  </dd>
                </div>
                <div>
                  <dt className="of-meta m-0 font-medium">
                    Target go-live
                  </dt>
                  <dd className="mt-1 text-sm text-of-ink">
                    {formatIntakeValue(projectValues.expectedGoLiveDate)}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="of-meta m-0 font-medium">
                    Expected business logic
                  </dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-of-ink">
                    {formatIntakeValue(projectValues.expectedBusinessLogic)}
                  </dd>
                </div>
                <div>
                  <dt className="of-meta m-0 font-medium">
                    Requester
                  </dt>
                  <dd className="mt-1 text-sm text-of-ink">
                    {request.requester.name}
                  </dd>
                </div>
              </dl>

              {needsClassification && !finalized ? (
                <div className="mt-5 space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-4">
                  <p className="text-sm text-amber-900">
                    Confirm technology and request type before completing the
                    assessment.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-of-ink-muted">
                        Technology
                      </span>
                      <TextSelect
                        value={classifyPlatform}
                        disabled={busy}
                        onChange={(event) =>
                          setClassifyPlatform(
                            event.target.value as 'OIC' | 'OMFT',
                          )
                        }
                      >
                        <option value="OIC">
                          Oracle Integration Cloud (OIC)
                        </option>
                        <option value="OMFT">
                          Oracle Managed File Transfer (OMFT)
                        </option>
                      </TextSelect>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-of-ink-muted">
                        Request type
                      </span>
                      <TextSelect
                        value={classifyRequestType}
                        disabled={busy}
                        onChange={(event) =>
                          setClassifyRequestType(
                            event.target.value as 'NEW' | 'ENHANCEMENT',
                          )
                        }
                      >
                        <option value="NEW">New development</option>
                        <option value="ENHANCEMENT">Enhancement</option>
                      </TextSelect>
                    </label>
                  </div>
                  <PrimaryButton
                    type="button"
                    disabled={busy}
                    onClick={() => void confirmClassification()}
                  >
                    Confirm Classification
                  </PrimaryButton>
                </div>
              ) : null}
            </Panel>
          </TabPanel>

          <TabPanel
            id="assessment"
            active={activeTab === 'assessment'}
            className="pt-4 pb-24"
          >
            <Panel>
              <PanelHeader
                title="AI-Assisted Assessment"
                description={
                  finalized
                    ? 'Finalized assessment for this integration flow.'
                    : undefined
                }
              />

              <div className="mb-5 flex flex-wrap items-center gap-2">
                {finalized ? (
                  <Badge tone="success">Assessment finalized</Badge>
                ) : null}
                {!finalized && (generationStatus === 'GENERATING' || aiLoading) ? (
                  <Badge tone="ai">Preparing assessment</Badge>
                ) : null}
                {!finalized && generationStatus === 'GENERATED' ? (
                  <Badge tone="success">Ready for review</Badge>
                ) : null}
                {!finalized && generationStatus === 'FAILED' ? (
                  <Badge tone="danger">
                    Assessment unavailable — retry available
                  </Badge>
                ) : null}
                {!finalized &&
                generationStatus === 'NOT_GENERATED' &&
                !aiLoading ? (
                  <Badge tone="neutral">Preparing assessment</Badge>
                ) : null}
                {finalized && assessment?.aiGeneratedAt ? (
                  <span className="text-xs text-of-ink-muted">
                    AI draft prepared {formatDateTime(assessment.aiGeneratedAt)}
                  </span>
                ) : null}
              </div>

              {generationStatus === 'FAILED' && assessment?.aiGenerationError ? (
                <p className="mb-4 text-sm text-of-danger">
                  {assessment.aiGenerationError}
                </p>
              ) : null}

              <div className="space-y-6">
                <section className="space-y-3">
                  <h3 className="of-subsection-title m-0 border-b border-of-border pb-2">
                    Solution approach
                  </h3>
                  {finalized ? (
                    <ReadOnlyText value={form.solutionApproach} />
                  ) : (
                    <label className="block">
                      <span className="sr-only">Solution approach</span>
                      <TextTextarea
                        rows={5}
                        disabled={busy}
                        value={form.solutionApproach}
                        onChange={(event) =>
                          updateForm((prev) => ({
                            ...prev,
                            solutionApproach: event.target.value,
                          }))
                        }
                      />
                    </label>
                  )}
                </section>

                <div className="grid gap-6 lg:grid-cols-2">
                  {(
                    [
                      ['assumptions', 'Assumptions'],
                      ['dependencies', 'Dependencies'],
                      ['risksConstraints', 'Risks & Constraints'],
                      ['assessmentNotes', 'Assessment Notes'],
                    ] as const
                  ).map(([key, label]) => (
                    <section key={key} className="space-y-3">
                      <h3 className="of-subsection-title m-0 border-b border-of-border pb-2">
                        {label}
                      </h3>
                      {finalized ? (
                        <ReadOnlyText value={form[key]} />
                      ) : (
                        <label className="block">
                          <span className="sr-only">{label}</span>
                          <TextTextarea
                            rows={4}
                            disabled={busy}
                            value={form[key]}
                            onChange={(event) =>
                              updateForm((prev) => ({
                                ...prev,
                                [key]: event.target.value,
                              }))
                            }
                          />
                        </label>
                      )}
                    </section>
                  ))}
                </div>
              </div>

              {!finalized ? (
                <div className="mt-6">
                  <SecondaryButton
                    type="button"
                    disabled={aiLoading || busy || needsClassification}
                    onClick={() => void regenerateAiAssessment()}
                  >
                    {aiLoading ? 'Generating…' : 'Regenerate Assessment'}
                  </SecondaryButton>
                </div>
              ) : null}

              {showAiPreview && generationStatus === 'GENERATED' && !finalized ? (
                <div className="mt-6 space-y-3 rounded-lg border border-of-border bg-of-canvas p-4">
                  <p className="text-sm font-medium text-of-ink">
                    AI suggestion preview
                  </p>
                  <p className="text-xs text-of-ink-muted">
                    Select fields to apply. Assessment Notes are never
                    overwritten by AI suggestions.
                  </p>
                  <div className="space-y-3">
                    {AI_APPLY_FIELDS.map(({ key, label }) => {
                      const suggestion = suggestionForField(assessment, key)
                      if (!suggestion) return null
                      return (
                        <label
                          key={key}
                          className="flex items-start gap-2 text-sm text-of-ink"
                        >
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={selectedAiFields.includes(key)}
                            onChange={(event) => {
                              setSelectedAiFields((prev) =>
                                event.target.checked
                                  ? [...prev, key]
                                  : prev.filter((item) => item !== key),
                              )
                            }}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="font-medium">{label}</span>
                            <span className="mt-1 block whitespace-pre-wrap break-words text-of-ink-secondary">
                              {suggestion}
                            </span>
                          </span>
                        </label>
                      )
                    })}
                  </div>
                  <PrimaryButton
                    type="button"
                    disabled={busy || selectedAiFields.length === 0}
                    onClick={() => void applySelectedAiFields()}
                  >
                    Apply Selected AI Fields
                  </PrimaryButton>
                </div>
              ) : null}
            </Panel>
          </TabPanel>

          <TabPanel
            id="estimation"
            active={activeTab === 'estimation'}
            className="pt-4 pb-24"
          >
            <Panel>
              <PanelHeader
                title="Effort Estimation"
                description={
                  finalized
                    ? 'Finalized architect estimate for this integration flow.'
                    : 'Review the suggested effort and adjust where necessary.'
                }
              />

              {!historicalAvailable ? (
                <p className="mb-4 text-sm text-of-ink-secondary">
                  {needsClassification
                    ? 'Confirm technology and request type to load a suggested estimate.'
                    : 'No suggested estimate is available. Enter the architect estimate manually.'}
                </p>
              ) : null}

              {!finalized ? (
                <div className="mb-4 flex flex-wrap gap-2">
                  {historicalAvailable ? (
                    <SecondaryButton
                      type="button"
                      disabled={busy}
                      onClick={() => void applySuggestedEstimate()}
                    >
                      Apply Suggested Estimate
                    </SecondaryButton>
                  ) : null}
                  <SecondaryButton
                    type="button"
                    disabled={busy || needsClassification}
                    onClick={() => void refreshHistoricalBaseline()}
                  >
                    Refresh Suggestion
                  </SecondaryButton>
                </div>
              ) : null}

              <div
                className={`grid gap-6 ${
                  referenceRows.length > 0 && historicalAvailable
                    ? 'xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'
                    : ''
                }`}
              >
              <div className="min-w-0">
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-of-border text-of-ink-muted">
                    <tr>
                      <th className="px-2 py-2 font-medium">Activity</th>
                      <th className="px-2 py-2 font-medium text-right">
                        Suggested Hours
                      </th>
                      <th className="px-2 py-2 font-medium text-right">
                        {finalized ? 'Finalized Hours' : 'Architect Estimate'}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((category) => {
                      const fieldKey = HOUR_FIELD_BY_CATEGORY[category.key]
                      const average = historicalAvailable
                        ? historicalAverages?.[category.key]
                        : null
                      return (
                        <tr
                          key={category.key}
                          className="border-b border-of-border/70"
                        >
                          <td className="px-2 py-2.5 align-middle">
                            {category.label}
                          </td>
                          <td className="px-2 py-2.5 align-middle text-right tabular-nums text-of-ink-secondary">
                            {formatHours(average ?? null)}
                          </td>
                          <td className="px-2 py-2.5 align-middle text-right">
                            {finalized ? (
                              <span className="tabular-nums font-medium">
                                {formatHours(parseHours(form[fieldKey]) ?? null)}
                              </span>
                            ) : (
                              <TextInput
                                type="number"
                                min={0}
                                step="0.5"
                                disabled={busy}
                                value={form[fieldKey]}
                                onChange={(event) =>
                                  updateForm((prev) => ({
                                    ...prev,
                                    [fieldKey]: event.target.value,
                                  }))
                                }
                                className="ml-auto max-w-[7rem] text-right"
                              />
                            )}
                          </td>
                        </tr>
                      )
                    })}
                    <tr className="bg-of-canvas/60">
                      <td className="px-2 py-3 font-semibold">Total</td>
                      <td className="px-2 py-3 text-right font-semibold tabular-nums">
                        {historicalAvailable
                          ? formatHours(historicalTotal)
                          : '—'}
                      </td>
                      <td className="px-2 py-3 text-right font-semibold tabular-nums">
                        {formatHours(architectTotal)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {hoursAdjusted && finalized ? (
                form.estimationAdjustmentReason.trim() ? (
                  <div className="mt-4">
                    <h3 className="m-0 mb-2 text-sm font-semibold text-of-ink">
                      Adjustment Justification
                    </h3>
                    <p className="whitespace-pre-wrap rounded-lg border border-of-border bg-of-canvas/60 p-3 text-sm leading-relaxed text-of-ink">
                      {form.estimationAdjustmentReason}
                    </p>
                  </div>
                ) : null
              ) : hoursAdjusted ? (
                <div className="mt-4 space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-4">
                  <label className="block" htmlFor="adjustment-justification">
                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-of-ink">
                        Adjustment Justification
                      </span>
                      <span className="text-sm tabular-nums text-of-ink-secondary">
                        {formatHoursLabel(historicalTotal)} suggested →{' '}
                        {formatHoursLabel(architectTotal)} estimate
                        {adjustmentDelta == null
                          ? ''
                          : ` (${formatSignedHoursDelta(adjustmentDelta)})`}
                      </span>
                    </span>
                  </label>
                  <TextTextarea
                    id="adjustment-justification"
                    rows={3}
                    disabled={busy}
                    value={form.estimationAdjustmentReason}
                    placeholder="Explain why the estimate differs from the suggested effort. Required before finalizing."
                    onChange={(event) =>
                      updateForm((prev) => ({
                        ...prev,
                        estimationAdjustmentReason: event.target.value,
                      }))
                    }
                  />
                </div>
              ) : null}

              {needsRevisionResponse ||
              (finalized && form.architectRevisionResponse.trim()) ? (
                finalized ? (
                  form.architectRevisionResponse.trim() ? (
                    <div className="mt-4">
                      <h3 className="m-0 mb-2 text-sm font-semibold text-of-ink">
                        Response to requester feedback
                      </h3>
                      <p className="whitespace-pre-wrap rounded-lg border border-of-border bg-of-canvas/60 p-3 text-sm leading-relaxed text-of-ink">
                        {form.architectRevisionResponse}
                      </p>
                    </div>
                  ) : null
                ) : (
                  <div className="mt-4 space-y-2 rounded-lg border border-of-primary-border bg-of-primary-soft/40 p-4">
                    <label
                      className="block"
                      htmlFor="architect-revision-response"
                    >
                      <span className="text-sm font-semibold text-of-ink">
                        Response to requester feedback
                      </span>
                      <span className="mt-0.5 block text-xs text-of-ink-muted">
                        Required before finalizing a revised estimate. Distinct
                        from adjustment justification.
                      </span>
                    </label>
                    <TextTextarea
                      id="architect-revision-response"
                      rows={4}
                      disabled={busy}
                      value={form.architectRevisionResponse}
                      placeholder="Explain how the revised estimate addresses the requester feedback."
                      onChange={(event) =>
                        updateForm((prev) => ({
                          ...prev,
                          architectRevisionResponse: event.target.value,
                        }))
                      }
                    />
                  </div>
                )
              ) : null}

              </div>

              {referenceRows.length > 0 && historicalAvailable ? (
                <aside className="min-w-0 space-y-3">
                  <div>
                    <h3 className="m-0 text-sm font-semibold text-of-ink">
                      Basis for suggestion
                    </h3>
                    <p className="mt-1 text-sm text-of-ink-secondary">
                      {describeSuggestionBasis({
                        platform: selectedFlow.platform,
                        requestType: selectedFlow.requestType,
                        referenceCount: referenceRows.length,
                      })}
                    </p>
                  </div>
                  <ReferenceRequestsTable
                    references={referenceRows}
                    onOpenRecord={(issueKey) =>
                      void drawer.openRecord('jira', issueKey)
                    }
                  />
                </aside>
              ) : null}
              </div>

              <div className="mt-4 border-t border-of-border pt-3">
                <button
                  type="button"
                  className="text-sm font-medium text-of-primary hover:underline"
                  aria-expanded={detailsOpen}
                  onClick={() => setDetailsOpen((open) => !open)}
                >
                  {detailsOpen ? 'Hide Estimation Details' : 'Estimation Details'}
                </button>
                {detailsOpen ? (
                  <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-4">
                    <div>
                      <dt className="text-xs text-of-ink-muted">Method</dt>
                      <dd className="text-of-ink">
                        Historical average of the latest approved estimates
                        with the same technology and request type
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-of-ink-muted">Category</dt>
                      <dd className="text-of-ink">{categoryLabel ?? '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-of-ink-muted">
                        References · range
                      </dt>
                      <dd className="tabular-nums text-of-ink">
                        {referenceCount} · {formatHours(statsMin)}–
                        {formatHours(statsMax)}h
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-of-ink-muted">Calculated</dt>
                      <dd className="text-of-ink">
                        {formatDateTime(calculatedAt)}
                        {assessment?.historicalBaselineSource
                          ? ` · ${assessment.historicalBaselineSource}`
                          : ''}
                      </dd>
                    </div>
                  </dl>
                ) : null}
              </div>
            </Panel>
          </TabPanel>

          {actionError ? (
            <p className="text-sm text-rose-700" role="alert">
              {actionError}
            </p>
          ) : null}
          {actionMessage ? (
            <p className="text-sm text-emerald-700">{actionMessage}</p>
          ) : null}

          {activeTab === 'assessment' || activeTab === 'estimation' ? (
            <div className="sticky bottom-0 z-10 -mx-1 mt-2 border border-of-border bg-of-surface/95 px-4 py-3 shadow-of-panel backdrop-blur supports-[backdrop-filter]:bg-of-surface/90">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 text-sm text-of-ink-muted">
                  {finalized
                    ? 'This assessment is finalized and read-only.'
                    : 'Save Draft and Finalize apply to the full assessment across all tabs.'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!finalized ? (
                    <>
                      <SecondaryButton
                        type="button"
                        disabled={busy}
                        onClick={() => void saveDraft()}
                      >
                        {busy ? 'Saving…' : 'Save Draft'}
                      </SecondaryButton>
                      <PrimaryButton
                        type="button"
                        disabled={busy}
                        onClick={() => void finalize()}
                      >
                        Finalize Assessment
                      </PrimaryButton>
                    </>
                  ) : (
                    <Badge tone="success">Assessment finalized</Badge>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {request.estimationCategoryTotals ? (
        <Panel>
          <PanelHeader title="Project-level estimate totals" />
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-of-border text-of-ink-muted">
              <tr>
                <th className="px-2 py-2 font-medium">Activity</th>
                <th className="px-2 py-2 font-medium text-right">
                  Combined hours
                </th>
              </tr>
            </thead>
            <tbody>
              {categories.map((category) => (
                <tr key={category.key} className="border-b border-of-border/70">
                  <td className="px-2 py-2">{category.label}</td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {formatHours(
                      request.estimationCategoryTotals?.[category.key] ?? 0,
                    )}
                  </td>
                </tr>
              ))}
              <tr>
                <td className="px-2 py-2 font-semibold">Total</td>
                <td className="px-2 py-2 text-right font-semibold tabular-nums">
                  {formatHours(request.totalEstimatedHours ?? 0)}
                </td>
              </tr>
            </tbody>
          </table>
        </Panel>
      ) : null}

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
