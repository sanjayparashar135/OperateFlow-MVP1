import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Panel, PanelHeader } from '../components/ui/Panel'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextTextarea,
} from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { ApiError } from '../lib/api'
import {
  asStringList,
  confirmDeliveryAssignment,
  fetchPlanningContext,
  generatePlanningAi,
  previewPlanningSchedule,
  type PlanningContext,
  type PlanningPreview,
  type ResourceCandidate,
} from '../lib/delivery-api'
import {
  findCandidate,
  isStaleAiGuidance,
  nextSelectedResourceId,
  resolveProposedCompletion,
  resolveRecommendedResourceId,
} from '../lib/delivery-planning-selection'
import {
  formatCompactDate,
  formatDisplayDate,
  formatGoLiveDisplay,
  formatHoursLabel,
} from '../lib/format'
import {
  formatRequestType,
  formatTechnologyAbbrev,
} from '../lib/intake-display'

function dateInputValue(value: string | null | undefined): string {
  if (!value) return ''
  return value.slice(0, 10)
}

function proficiencyLabel(value: string): string {
  return value === 'ADVANCED' ? 'Advanced' : 'Intermediate'
}

function proficiencyShort(value: string): string {
  return value === 'ADVANCED' ? 'Adv' : 'Int'
}

function feasibilityTone(
  feasible: boolean | null | undefined,
): 'success' | 'warning' | 'neutral' {
  if (feasible === true) return 'success'
  if (feasible === false) return 'warning'
  return 'neutral'
}

function feasibilityLabel(feasible: boolean | null | undefined): string {
  if (feasible === true) return 'Meets go-live'
  if (feasible === false) return 'Exceeds go-live'
  return 'Go-live TBD'
}

export function DeliveryPlanningDetailPage() {
  const { flowId = '' } = useParams()
  const navigate = useNavigate()
  const { permissions } = useAuth()
  const [planning, setPlanning] = useState<PlanningContext | null>(null)
  const [selectedResourceId, setSelectedResourceId] = useState<string | null>(
    null,
  )
  const [plannedStartDate, setPlannedStartDate] = useState('')
  const [preview, setPreview] = useState<PlanningPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [justification, setJustification] = useState('')
  const [assignBusy, setAssignBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const autoAiAttemptedRef = useRef(false)
  const userPickedResourceRef = useRef(false)
  const startLockedByUserRef = useRef(false)
  const plannedStartDateRef = useRef('')
  const previewRef = useRef<PlanningPreview | null>(null)
  const previewSeqRef = useRef(0)
  const selectedResourceIdRef = useRef<string | null>(null)

  useEffect(() => {
    selectedResourceIdRef.current = selectedResourceId
  }, [selectedResourceId])

  useEffect(() => {
    plannedStartDateRef.current = plannedStartDate
  }, [plannedStartDate])

  useEffect(() => {
    previewRef.current = preview
  }, [preview])

  const requestPreview = useCallback(
    async (resourceId: string, startDate?: string | null) => {
      if (!flowId) return
      const seq = ++previewSeqRef.current
      setPreviewBusy(true)
      setError(null)
      try {
        const data = await previewPlanningSchedule(flowId, {
          resourceId,
          // Never send an empty string; omit so server uses earliest feasible.
          ...(startDate ? { plannedStartDate: startDate } : {}),
        })
        if (seq !== previewSeqRef.current) return
        if (selectedResourceIdRef.current !== resourceId) return
        setPreview(data.preview)
        setPlannedStartDate(dateInputValue(data.preview.plannedStartDate))
      } catch (err) {
        if (seq !== previewSeqRef.current) return
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to calculate delivery plan',
        )
      } finally {
        if (seq === previewSeqRef.current) setPreviewBusy(false)
      }
    },
    [flowId],
  )

  const selectResource = useCallback(
    (
      resourceId: string,
      options?: {
        userInitiated?: boolean
        /** Keep an intentional PM start constraint for the same resource. */
        keepStartConstraint?: boolean
      },
    ) => {
      if (options?.userInitiated) {
        userPickedResourceRef.current = true
      }
      selectedResourceIdRef.current = resourceId
      setSelectedResourceId(resourceId)
      setJustification('')
      setPreview(null)
      previewRef.current = null

      if (options?.keepStartConstraint && startLockedByUserRef.current) {
        const lockedStart = plannedStartDateRef.current
        void requestPreview(resourceId, lockedStart || undefined)
        return
      }

      startLockedByUserRef.current = false
      setPlannedStartDate('')
      plannedStartDateRef.current = ''
      // Recalculate from the selected resource's earliest feasible start.
      void requestPreview(resourceId, undefined)
    },
    [requestPreview],
  )

  const syncPlanningState = useCallback(
    (
      data: PlanningContext,
      options?: {
        forceSelectRecommended?: boolean
        preserveUserSelection?: boolean
      },
    ) => {
      setPlanning(data)
      const recommendedId = resolveRecommendedResourceId(data)
      const nextId = nextSelectedResourceId({
        previousSelectedId: selectedResourceIdRef.current,
        recommendedId,
        candidates: data.candidates,
        userPickedResource:
          Boolean(options?.preserveUserSelection) &&
          userPickedResourceRef.current,
        forceSelectRecommended: options?.forceSelectRecommended,
      })

      if (options?.forceSelectRecommended) {
        userPickedResourceRef.current = false
      }

      if (!nextId) {
        selectedResourceIdRef.current = null
        setSelectedResourceId(null)
        setPreview(null)
        previewRef.current = null
        setPlannedStartDate('')
        plannedStartDateRef.current = ''
        return
      }

      const selectionChanged = nextId !== selectedResourceIdRef.current
      const needsPreview =
        !previewRef.current ||
        previewRef.current.resourceId !== nextId ||
        selectionChanged

      if (needsPreview) {
        selectResource(nextId, {
          keepStartConstraint:
            !selectionChanged && startLockedByUserRef.current,
        })
      } else {
        selectedResourceIdRef.current = nextId
        setSelectedResourceId(nextId)
      }
    },
    [selectResource],
  )

  const loadContext = useCallback(async () => {
    if (!flowId) return null
    const data = await fetchPlanningContext(flowId)
    userPickedResourceRef.current = false
    startLockedByUserRef.current = false
    autoAiAttemptedRef.current = false
    syncPlanningState(data.planning, { forceSelectRecommended: true })
    setError(null)
    return data.planning
  }, [flowId, syncPlanningState])

  useEffect(() => {
    if (!permissions?.canPlanDelivery || !flowId) return
    let cancelled = false
    setLoading(true)
    void loadContext()
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Unable to load planning context',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      previewSeqRef.current += 1
    }
  }, [permissions?.canPlanDelivery, flowId, loadContext])

  useEffect(() => {
    if (!planning || !flowId) return
    if (planning.selection.isAssigned) return
    if (planning.candidates.length === 0) return
    const status = planning.recommendation?.aiGenerationStatus
    if (
      status &&
      status !== 'NOT_GENERATED' &&
      status !== 'FAILED' &&
      status !== 'STALE'
    ) {
      return
    }
    if (autoAiAttemptedRef.current) return
    autoAiAttemptedRef.current = true

    let cancelled = false
    setAiLoading(true)
    setAiError(null)
    void generatePlanningAi(flowId, {})
      .then((data) => {
        if (cancelled) return
        // Preserve deliberate PM resource choice; only refresh guidance/context.
        syncPlanningState(data.planning, { preserveUserSelection: true })
      })
      .catch((err) => {
        if (cancelled) return
        setAiError(
          err instanceof ApiError
            ? err.message
            : 'AI recommendation unavailable — continue with manual planning.',
        )
        void fetchPlanningContext(flowId)
          .then((data) => {
            if (cancelled) return
            syncPlanningState(data.planning, { preserveUserSelection: true })
          })
          .catch(() => undefined)
      })
      .finally(() => {
        if (!cancelled) setAiLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [planning, flowId, syncPlanningState])

  const selectedCandidate: ResourceCandidate | null = useMemo(() => {
    if (!planning) return null
    return findCandidate(planning.candidates, selectedResourceId)
  }, [planning, selectedResourceId])

  const recommendedId = planning
    ? resolveRecommendedResourceId(planning)
    : null

  const recommendedCandidate = planning
    ? findCandidate(planning.candidates, recommendedId) ??
      planning.candidates[0] ??
      null
    : null

  const alternativeCandidates = useMemo(() => {
    if (!planning) return []
    return planning.candidates.filter(
      (candidate) => candidate.resourceId !== recommendedId,
    )
  }, [planning, recommendedId])

  const isRecommended =
    Boolean(selectedResourceId) && selectedResourceId === recommendedId

  const goLiveFeasible =
    preview?.goLiveFeasible ?? selectedCandidate?.goLiveFeasible ?? null

  const requiresJustification =
    !isRecommended || goLiveFeasible === false

  async function onSelectResource(resourceId: string) {
    selectResource(resourceId, { userInitiated: true })
  }

  async function onStartDateChange(value: string) {
    setPlannedStartDate(value)
    if (!selectedResourceId || !value) return
    startLockedByUserRef.current = true
    setPreview(null)
    await requestPreview(selectedResourceId, value)
  }

  async function onRefreshRecommendation() {
    if (!flowId) return
    setAiLoading(true)
    setAiError(null)
    try {
      const data = await generatePlanningAi(flowId, { forceRegenerate: true })
      // Refresh replaces stale guidance; keep deliberate alternative selection
      // when still eligible, otherwise snap back to the new recommendation.
      syncPlanningState(data.planning, { preserveUserSelection: true })
    } catch (err) {
      setAiError(
        err instanceof ApiError
          ? err.message
          : 'AI recommendation refresh failed — manual planning remains available.',
      )
    } finally {
      setAiLoading(false)
    }
  }

  async function onConfirmAssignment() {
    if (!flowId || !planning || !selectedResourceId || !plannedStartDate) return
    if (requiresJustification && !justification.trim()) return
    if (preview && preview.resourceId !== selectedResourceId) {
      setError('Proposed plan is out of sync with the selected resource. Recalculating…')
      await requestPreview(
        selectedResourceId,
        startLockedByUserRef.current ? plannedStartDate : undefined,
      )
      return
    }
    const estimationVersion =
      planning.flow.approvedEstimationVersion ||
      planning.request.approvedEstimationVersion
    if (estimationVersion == null) {
      setError('Approved estimation version is missing.')
      return
    }
    setAssignBusy(true)
    setError(null)
    try {
      await confirmDeliveryAssignment(flowId, {
        resourceId: selectedResourceId,
        plannedStartDate,
        estimationVersion,
        ...(requiresJustification
          ? { planningJustification: justification.trim() }
          : {}),
      })
      setConfirmOpen(false)
      navigate('/delivery-planning')
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to confirm delivery assignment',
      )
    } finally {
      setAssignBusy(false)
    }
  }

  if (!permissions?.canPlanDelivery) {
    return <Navigate to="/dashboard" replace />
  }

  if (loading && !planning) {
    return (
      <div className="of-page">
        <p className="text-sm text-of-ink-muted">Loading delivery planning…</p>
      </div>
    )
  }

  if (!planning) {
    return (
      <div className="of-page space-y-4">
        <PageHeader title="Delivery planning" />
        <p className="text-sm text-of-danger" role="alert">
          {error ?? 'Planning context unavailable.'}
        </p>
        <Link
          to="/delivery-planning"
          className="text-sm font-medium text-of-primary hover:underline"
        >
          Back to queue
        </Link>
      </div>
    )
  }

  const { request, flow, architectAssessment, candidates, recommendation } =
    planning
  const alreadyAssigned = planning.selection.isAssigned
  const considerations = asStringList(recommendation?.considerations)
  const risks = asStringList(recommendation?.risksOrDependencies)
  const title = request.projectName?.trim() || request.publicId
  const proposedCompletion = resolveProposedCompletion({
    previewCompletion: preview?.plannedCompletionDate,
    selectedCandidate,
  })
  const dailyCapacity =
    preview?.dailyCapacityHours ?? selectedCandidate?.dailyCapacity ?? null
  const selectedDeveloperName =
    preview?.resourceName ?? selectedCandidate?.name ?? null
  const staleGuidance = isStaleAiGuidance(recommendation?.aiGenerationStatus)
  const confirmReady =
    Boolean(selectedResourceId) &&
    Boolean(plannedStartDate) &&
    Boolean(preview) &&
    preview?.resourceId === selectedResourceId &&
    !previewBusy &&
    !assignBusy

  return (
    <div className="of-page space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader
          title={title}
          description={`${request.publicId}${flow.name && flow.name !== title ? ` · ${flow.name}` : ''}`}
        />
        <div className="flex flex-wrap gap-2">
          <Link to="/delivery-planning">
            <SecondaryButton type="button">Back to queue</SecondaryButton>
          </Link>
          {!alreadyAssigned ? (
            <SecondaryButton
              type="button"
              disabled={aiLoading || candidates.length === 0}
              onClick={() => void onRefreshRecommendation()}
            >
              <RefreshCw
                className={`mr-1.5 h-4 w-4 ${aiLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh Recommendation
            </SecondaryButton>
          ) : null}
        </div>
      </div>

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}
      {aiError ? (
        <p className="text-sm text-of-warning" role="status">
          {aiError}
        </p>
      ) : null}

      <div className="grid gap-2 rounded-xl border border-of-border bg-of-surface px-3 py-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="of-meta m-0">Approved effort</p>
          <p className="m-0 mt-0.5 text-sm font-semibold text-of-ink">
            {formatHoursLabel(flow.approvedEffortHours)}
          </p>
        </div>
        <div>
          <p className="of-meta m-0">Technology</p>
          <p className="m-0 mt-0.5 text-sm font-semibold text-of-ink">
            {formatTechnologyAbbrev(flow.technology)} ·{' '}
            {formatRequestType(flow.requestType)}
          </p>
        </div>
        <div>
          <p className="of-meta m-0">Target go-live</p>
          <p className="m-0 mt-0.5 text-sm font-semibold text-of-ink">
            {formatGoLiveDisplay(request.expectedGoLiveDate)}
          </p>
        </div>
        <div>
          <p className="of-meta m-0">Proposed completion</p>
          <p className="m-0 mt-0.5 text-sm font-semibold text-of-ink">
            {formatDisplayDate(proposedCompletion)}
          </p>
        </div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <div className="space-y-4">
          <Panel className="border-of-primary-border/70 bg-gradient-to-br from-of-primary-soft/40 via-of-surface to-of-surface">
            <PanelHeader
              title="Recommended Resource"
              action={
                recommendedCandidate ? (
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="primary">Recommended</Badge>
                    {isRecommended ? <Badge tone="success">Selected</Badge> : null}
                  </div>
                ) : null
              }
            />
            {recommendedCandidate ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="of-record-title m-0 text-lg">
                      {recommendedCandidate.name}
                    </p>
                    <p className="of-meta m-0 mt-1">
                      {formatTechnologyAbbrev(recommendedCandidate.skill)} ·{' '}
                      {proficiencyLabel(recommendedCandidate.proficiency)} ·{' '}
                      {formatHoursLabel(recommendedCandidate.dailyCapacity)}
                      /day
                    </p>
                  </div>
                  <Badge
                    tone={feasibilityTone(recommendedCandidate.goLiveFeasible)}
                  >
                    {feasibilityLabel(recommendedCandidate.goLiveFeasible)}
                  </Badge>
                </div>
                {staleGuidance ? (
                  <p className="m-0 text-sm text-of-warning">
                    Recommendation guidance is stale. Refresh to update, or
                    continue with the current deterministic ranking.
                  </p>
                ) : null}
                {recommendation?.recommendationExplanation && !staleGuidance ? (
                  <p className="m-0 text-sm leading-relaxed text-of-ink">
                    {recommendation.recommendationExplanation}
                  </p>
                ) : aiLoading ? (
                  <p className="m-0 text-sm text-of-ink-muted">
                    Generating recommendation…
                  </p>
                ) : null}
                {!alreadyAssigned && !isRecommended ? (
                  <SecondaryButton
                    type="button"
                    disabled={previewBusy}
                    onClick={() => {
                      userPickedResourceRef.current = false
                      if (recommendedCandidate) {
                        selectResource(recommendedCandidate.resourceId, {
                          userInitiated: false,
                        })
                      }
                    }}
                  >
                    Use recommended resource
                  </SecondaryButton>
                ) : null}
              </div>
            ) : (
              <p className="m-0 text-sm text-of-ink-muted">
                {aiLoading
                  ? 'Generating recommendation…'
                  : 'No eligible resource recommendation yet.'}
              </p>
            )}
          </Panel>

          <Panel>
            <PanelHeader title="Proposed Delivery Plan" />
            {preview && selectedDeveloperName ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-of-border bg-of-canvas/60 px-3 py-2">
                  <p className="of-meta m-0">Selected developer</p>
                  <p className="m-0 mt-1 text-sm font-semibold text-of-ink">
                    {selectedDeveloperName}
                    {isRecommended ? (
                      <span className="ml-2 text-xs font-medium text-of-primary">
                        Recommended
                      </span>
                    ) : (
                      <span className="ml-2 text-xs font-medium text-of-warning">
                        Alternative
                      </span>
                    )}
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-of-border bg-of-canvas/60 px-3 py-2">
                    <p className="of-meta m-0">Planned start</p>
                    <p className="m-0 mt-1 text-sm font-semibold text-of-ink">
                      {formatDisplayDate(preview.plannedStartDate)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-of-border bg-of-canvas/60 px-3 py-2">
                    <p className="of-meta m-0">Planned completion</p>
                    <p className="m-0 mt-1 text-sm font-semibold text-of-ink">
                      {formatDisplayDate(preview.plannedCompletionDate)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-of-border bg-of-canvas/60 px-3 py-2">
                    <p className="of-meta m-0">Daily capacity</p>
                    <p className="m-0 mt-1 text-sm font-semibold text-of-ink">
                      {formatHoursLabel(dailyCapacity)}/day
                    </p>
                  </div>
                  <div className="rounded-lg border border-of-border bg-of-canvas/60 px-3 py-2">
                    <p className="of-meta m-0">Feasibility</p>
                    <div className="mt-1">
                      <Badge tone={feasibilityTone(preview.goLiveFeasible)}>
                        {feasibilityLabel(preview.goLiveFeasible)}
                      </Badge>
                    </div>
                  </div>
                </div>

                {!alreadyAssigned ? (
                  <div className="max-w-xs">
                    <FieldLabel htmlFor="planned-start" showOptionalHint={false}>
                      Planned start date
                    </FieldLabel>
                    <TextInput
                      id="planned-start"
                      type="date"
                      value={plannedStartDate}
                      disabled={previewBusy}
                      onChange={(event) =>
                        void onStartDateChange(event.target.value)
                      }
                    />
                  </div>
                ) : null}

                {!alreadyAssigned ? (
                  <div className="pt-1">
                    <PrimaryButton
                      type="button"
                      className="w-full sm:w-auto"
                      disabled={!confirmReady}
                      onClick={() => {
                        setJustification('')
                        setConfirmOpen(true)
                      }}
                    >
                      Confirm Assignment
                    </PrimaryButton>
                  </div>
                ) : (
                  <p className="m-0 text-sm text-of-ink-secondary">
                    This flow is already assigned for delivery.
                  </p>
                )}
              </div>
            ) : (
              <p className="m-0 text-sm text-of-ink-muted">
                {previewBusy
                  ? 'Calculating delivery plan…'
                  : 'Select a resource to calculate the proposed delivery plan.'}
              </p>
            )}
          </Panel>
        </div>

        <div className="space-y-4">
          <Panel>
            <PanelHeader title="Planning Considerations" />
            {!isRecommended &&
            (considerations.length > 0 || risks.length > 0) ? (
              <p className="of-meta m-0 mb-2">
                Guidance below refers to the recommended resource.
              </p>
            ) : null}
            {aiLoading && considerations.length === 0 ? (
              <p className="m-0 text-sm text-of-ink-muted">
                Preparing planning guidance…
              </p>
            ) : considerations.length > 0 || risks.length > 0 ? (
              <div className="space-y-3">
                {considerations.length > 0 ? (
                  <ul className="m-0 list-disc space-y-1 pl-5 text-sm text-of-ink">
                    {considerations.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : null}
                {risks.length > 0 ? (
                  <div>
                    <p className="of-meta m-0 mb-1 font-medium">
                      Risks & dependencies
                    </p>
                    <ul className="m-0 list-disc space-y-1 pl-5 text-sm text-of-ink">
                      {risks.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="m-0 text-sm text-of-ink-muted">
                Planning guidance will appear when a recommendation is available.
              </p>
            )}
          </Panel>

          <Panel>
            <PanelHeader
              title="Alternative Resources"
              count={alternativeCandidates.length}
            />
            {alternativeCandidates.length === 0 ? (
              <p className="m-0 text-sm text-of-ink-muted">
                {candidates.length === 0
                  ? 'No eligible resources match this flow yet.'
                  : 'No alternative eligible resources.'}
              </p>
            ) : (
              <fieldset className="m-0 border-0 p-0" disabled={alreadyAssigned}>
                <legend className="sr-only">Select an alternative resource</legend>
                <div className="overflow-x-hidden">
                  <table className="of-table w-full">
                    <thead>
                      <tr>
                        <th className="w-8" />
                        <th>Resource</th>
                        <th>Skill</th>
                        <th>Start</th>
                        <th>Complete</th>
                        <th>Go-live</th>
                      </tr>
                    </thead>
                    <tbody>
                      {alternativeCandidates.map((candidate) => {
                        const selected =
                          candidate.resourceId === selectedResourceId
                        return (
                          <tr
                            key={candidate.resourceId}
                            className={
                              selected ? 'bg-of-primary-soft/40' : undefined
                            }
                          >
                            <td>
                              <input
                                type="radio"
                                name="delivery-resource"
                                value={candidate.resourceId}
                                checked={selected}
                                disabled={alreadyAssigned || previewBusy}
                                aria-label={`Select ${candidate.name}`}
                                onChange={() =>
                                  void onSelectResource(candidate.resourceId)
                                }
                              />
                            </td>
                            <td>
                              <button
                                type="button"
                                disabled={alreadyAssigned || previewBusy}
                                onClick={() =>
                                  void onSelectResource(candidate.resourceId)
                                }
                                className="text-left text-sm font-medium text-of-primary hover:underline disabled:cursor-default disabled:no-underline disabled:text-of-ink"
                              >
                                {candidate.name}
                              </button>
                            </td>
                            <td className="whitespace-nowrap text-sm">
                              {formatTechnologyAbbrev(candidate.skill)}{' '}
                              {proficiencyShort(candidate.proficiency)}
                            </td>
                            <td className="whitespace-nowrap text-sm">
                              {formatCompactDate(candidate.availableStartDate)}
                            </td>
                            <td className="whitespace-nowrap text-sm">
                              {formatCompactDate(
                                candidate.proposedCompletionDate,
                              )}
                            </td>
                            <td>
                              <Badge
                                tone={feasibilityTone(candidate.goLiveFeasible)}
                              >
                                {candidate.goLiveFeasible === true
                                  ? 'OK'
                                  : candidate.goLiveFeasible === false
                                    ? 'Late'
                                    : 'TBD'}
                              </Badge>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </fieldset>
            )}
          </Panel>
        </div>
      </div>

      <details className="rounded-xl border border-of-border bg-of-surface px-4 py-3">
        <summary className="cursor-pointer text-sm font-semibold text-of-ink">
          Requirements & architect assessment
        </summary>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="of-meta m-0">Requester</dt>
            <dd className="m-0 mt-0.5 text-sm text-of-ink">
              {request.requester.name}
            </dd>
          </div>
          <div>
            <dt className="of-meta m-0">Request type</dt>
            <dd className="m-0 mt-0.5 text-sm text-of-ink">
              {formatRequestType(flow.requestType)}
            </dd>
          </div>
          {request.expectedBusinessLogic ? (
            <div className="sm:col-span-2">
              <dt className="of-meta m-0">Expected business logic</dt>
              <dd className="m-0 mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-of-ink">
                {request.expectedBusinessLogic}
              </dd>
            </div>
          ) : null}
          {architectAssessment?.solutionApproach ? (
            <div className="sm:col-span-2">
              <dt className="of-meta m-0">Solution approach</dt>
              <dd className="m-0 mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-of-ink">
                {architectAssessment.solutionApproach}
              </dd>
            </div>
          ) : null}
          {architectAssessment?.dependencies ? (
            <div className="sm:col-span-2">
              <dt className="of-meta m-0">Architect dependencies</dt>
              <dd className="m-0 mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-of-ink">
                {architectAssessment.dependencies}
              </dd>
            </div>
          ) : null}
          {architectAssessment?.risksConstraints ? (
            <div className="sm:col-span-2">
              <dt className="of-meta m-0">Architect risks</dt>
              <dd className="m-0 mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-of-ink">
                {architectAssessment.risksConstraints}
              </dd>
            </div>
          ) : null}
          {architectAssessment?.assumptions ? (
            <div className="sm:col-span-2">
              <dt className="of-meta m-0">Assumptions</dt>
              <dd className="m-0 mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-of-ink">
                {architectAssessment.assumptions}
              </dd>
            </div>
          ) : null}
        </dl>
      </details>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm delivery assignment"
        message={
          <div className="space-y-2">
            <p>
              Assign{' '}
              <strong>
                {selectedDeveloperName ?? 'selected resource'}
              </strong>{' '}
              to {title}.
            </p>
            <p>
              Planned start:{' '}
              <strong>
                {plannedStartDate
                  ? formatDisplayDate(plannedStartDate)
                  : '—'}
              </strong>
              {' · '}
              Completion:{' '}
              <strong>
                {preview?.plannedCompletionDate
                  ? formatDisplayDate(preview.plannedCompletionDate)
                  : '—'}
              </strong>
            </p>
            <p>
              Effort {formatHoursLabel(flow.approvedEffortHours)} · Go-live{' '}
              {formatGoLiveDisplay(request.expectedGoLiveDate)} ·{' '}
              {feasibilityLabel(goLiveFeasible)}
            </p>
            {!isRecommended ? (
              <p className="text-of-warning">
                This selection differs from the recommended resource.
              </p>
            ) : null}
            {goLiveFeasible === false ? (
              <p className="text-of-warning">
                The proposed completion exceeds the target go-live date.
              </p>
            ) : null}
          </div>
        }
        confirmLabel="Confirm Assignment"
        busy={assignBusy}
        confirmDisabled={requiresJustification && !justification.trim()}
        onCancel={() => {
          if (!assignBusy) setConfirmOpen(false)
        }}
        onConfirm={() => void onConfirmAssignment()}
      >
        {requiresJustification ? (
          <div>
            <FieldLabel htmlFor="planning-justification" required>
              Planning justification
            </FieldLabel>
            <TextTextarea
              id="planning-justification"
              value={justification}
              onChange={(event) => setJustification(event.target.value)}
              placeholder="Explain why this assignment is appropriate."
              rows={3}
            />
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  )
}
