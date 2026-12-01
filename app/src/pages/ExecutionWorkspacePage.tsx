import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft } from 'lucide-react'
import { IntegrationRecordDrawer } from '../components/integrations/IntegrationRecordDrawer'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextTextarea,
} from '../components/ui/Field'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { Tabs } from '../components/ui/Tabs'
import { useAuth } from '../context/AuthContext'
import { useIntegrationDrawer } from '../hooks/useIntegrationDrawer'
import { ApiError } from '../lib/api'
import {
  completeDelivery,
  completeDevelopment,
  completeSit,
  completeUat,
  confirmProduction,
  developerConfirmResolution,
  developerStillBlocked,
  fetchEscalation,
  fetchExecutionDetail,
  opsStillBlocked,
  opsVerifyResolution,
  reportBlocker,
  requestDeveloperAssistance,
  returnToDevelopment,
  startDevelopment,
  startSit,
  startUnitTesting,
  startUat,
  type ExecutionDetail,
} from '../lib/delivery-api'
import {
  formatDisplayDate,
  formatGoLiveDisplay,
  formatHoursLabel,
} from '../lib/format'
import {
  formatRequestType,
  formatTechnology,
} from '../lib/intake-display'
import {
  displayExecutionStatusLabel,
  escalationStatusLabel,
  flowExecutionStageLabel,
  flowExecutionStageTone,
} from '../lib/status'

type WorkspaceMode = 'developer' | 'operations'
type DetailTab = 'overview' | 'requirements' | 'escalation' | 'activity'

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
      onClick={onClick}
      className="of-mono-id text-of-primary hover:underline"
    >
      {label}
    </button>
  )
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function stringField(obj: Record<string, unknown> | null, key: string): string {
  const value = obj?.[key]
  return typeof value === 'string' ? value : ''
}

function latestEventBody(
  events: unknown[],
  kinds: string[],
  field: 'technicalBody' | 'businessBody',
): string {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = asRecord(events[i])
    if (!event) continue
    if (!kinds.includes(stringField(event, 'kind'))) continue
    const body = stringField(event, field)
    if (body.trim()) return body
  }
  return ''
}

function latestAiField(
  communications: unknown[],
  field: 'technicalSummary' | 'businessUpdate',
): string {
  for (let i = communications.length - 1; i >= 0; i -= 1) {
    const item = asRecord(communications[i])
    if (!item) continue
    const value = stringField(item, field)
    if (value.trim()) return value
  }
  return ''
}

export function ExecutionWorkspacePage({
  mode,
}: {
  mode: WorkspaceMode
}) {
  const { cycleId } = useParams()
  const { permissions, user } = useAuth()
  const [execution, setExecution] = useState<ExecutionDetail | null>(null)
  const [escalation, setEscalation] = useState<Record<string, unknown> | null>(
    null,
  )
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<DetailTab>('overview')
  const [blockerOpen, setBlockerOpen] = useState(false)
  const [blockerText, setBlockerText] = useState('')
  const [assistOpen, setAssistOpen] = useState(false)
  const [assistText, setAssistText] = useState('')
  const [returnOpen, setReturnOpen] = useState(false)
  const [returnReason, setReturnReason] = useState('')
  const [resolveOpen, setResolveOpen] = useState(false)
  const [resolveNotes, setResolveNotes] = useState('')
  const [stillBlockedOpen, setStillBlockedOpen] = useState(false)
  const [stillBlockedNotes, setStillBlockedNotes] = useState('')
  const [completeOpen, setCompleteOpen] = useState(false)
  const drawer = useIntegrationDrawer()

  const allowed =
    mode === 'developer'
      ? Boolean(permissions?.canExecuteDelivery) && user?.role === 'DEVELOPER'
      : Boolean(permissions?.canExecuteOperations) &&
        user?.role === 'OPERATIONS_LEAD'

  const load = useCallback(async () => {
    if (!cycleId) return
    const detail = await fetchExecutionDetail(cycleId)
    setExecution(detail.execution)
    const active = asRecord(detail.execution.activeEscalation)
    const escalationId = stringField(active, 'id')
    if (escalationId) {
      const esc = await fetchEscalation(escalationId)
      setEscalation(esc.escalation)
    } else {
      setEscalation(null)
    }
  }, [cycleId])

  useEffect(() => {
    if (!allowed || !cycleId) return
    let cancelled = false
    void load()
      .then(() => {
        if (!cancelled) setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Unable to load execution workspace',
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [allowed, cycleId, load])

  const primaryAction = useMemo(() => {
    if (!execution) return null
    if (mode === 'developer') {
      return (
        execution.expectedDeveloperPrimaryAction ??
        execution.allowedDeveloperActions.find(
          (action) =>
            action !== 'reportBlocker' && action !== 'returnToDevelopment',
        ) ??
        null
      )
    }
    return (
      execution.expectedOpsPrimaryAction ??
      execution.allowedOpsActions.find((action) => action !== 'requestAssistance') ??
      null
    )
  }, [execution, mode])

  const primaryExecutable = useMemo(() => {
    if (!execution || !primaryAction) return false
    const allowedActions =
      mode === 'developer'
        ? execution.allowedDeveloperActions
        : execution.allowedOpsActions
    return allowedActions.includes(primaryAction)
  }, [execution, mode, primaryAction])

  const secondaryActions = useMemo(() => {
    if (!execution) return [] as string[]
    if (mode === 'developer') {
      const expected = execution.expectedDeveloperSecondaryActions ?? []
      const fallback = execution.allowedDeveloperActions.filter(
        (action) => action !== primaryAction,
      )
      return (expected.length ? expected : fallback).filter(
        (action) => action !== primaryAction,
      )
    }
    return execution.allowedOpsActions.filter(
      (action) => action !== primaryAction,
    )
  }, [execution, mode, primaryAction])

  async function runAction(action: string, notes?: string) {
    if (!execution || busy) return
    setBusy(true)
    setError(null)
    try {
      const version = execution.version
      const id = execution.cycleId
      switch (action) {
        case 'startDevelopment':
          await startDevelopment(id, version)
          break
        case 'startUnitTesting':
          await startUnitTesting(id, version)
          break
        case 'returnToDevelopment':
          await returnToDevelopment(id, version, notes ?? '')
          break
        case 'completeDevelopment':
          await completeDevelopment(id, version, notes)
          break
        case 'startSit':
          await startSit(id, version)
          break
        case 'completeSit':
          await completeSit(id, version, notes)
          break
        case 'startUat':
          await startUat(id, version)
          break
        case 'completeUat':
          await completeUat(id, version, notes)
          break
        case 'confirmProductionDeployed':
          await confirmProduction(id, version, notes)
          break
        case 'completeDelivery':
          await completeDelivery(id, version, notes)
          break
        default:
          throw new Error(`Unsupported action: ${action}`)
      }
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed')
    } finally {
      setBusy(false)
    }
  }

  if (!allowed) {
    return (
      <Navigate
        to={mode === 'developer' ? '/my-assignments' : '/operations-work'}
        replace
      />
    )
  }

  const statusLabel = execution
    ? displayExecutionStatusLabel(execution.stage, execution.isBlocked)
    : '—'

  const flowValues = asRecord(execution?.flow.values)
  const businessLogic = stringField(flowValues, 'expectedBusinessLogic')
  const assessment = execution?.flow.assessment
  const events = asArray(escalation?.events)
  const aiCommunications = asArray(escalation?.aiCommunications)
  const escalationStatus = stringField(escalation, 'status')
  const escalationOrigin = stringField(escalation, 'origin')
  const isOpsAssistance = escalationOrigin === 'OPERATIONS_ASSISTANCE'
  const technicalSummary = latestAiField(aiCommunications, 'technicalSummary')
  const businessUpdate = latestAiField(aiCommunications, 'businessUpdate')
  const originalIssue = latestEventBody(
    events,
    ['OPS_ASSISTANCE_REQUESTED', 'BLOCKER_REPORTED'],
    'technicalBody',
  )
  const technicalDetails = latestEventBody(
    events,
    [
      'BLOCKER_REPORTED',
      'OPS_ASSISTANCE_REQUESTED',
      'DEVELOPER_STILL_BLOCKED',
      'OPS_STILL_BLOCKED',
    ],
    'technicalBody',
  )
  const leadGuidance =
    stringField(escalation, 'view') === 'technical'
      ? latestEventBody(events, ['LEAD_GUIDANCE'], 'technicalBody')
      : ''
  const resolutionSummary = latestEventBody(
    events,
    ['AI_RESOLUTION_UPDATE'],
    'businessBody',
  ) || businessUpdate
  const verificationAttempts = events.filter((event) => {
    const kind = stringField(asRecord(event), 'kind')
    return kind === 'OPS_STILL_BLOCKED' || kind === 'OPS_VERIFIED_RESOLUTION'
  })
  const previousResolutionAttempts = events.filter((event) => {
    const kind = stringField(asRecord(event), 'kind')
    return (
      kind === 'DEVELOPER_CONFIRMED_RESOLUTION' ||
      kind === 'DEVELOPER_STILL_BLOCKED' ||
      kind === 'OPS_STILL_BLOCKED'
    )
  })
  const latestDeveloperActionKind = (() => {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const kind = stringField(asRecord(events[i]), 'kind')
      if (
        kind === 'DEVELOPER_CONFIRMED_RESOLUTION' ||
        kind === 'DEVELOPER_STILL_BLOCKED'
      ) {
        return kind
      }
    }
    return ''
  })()
  const opsAwaitingMoreDetails =
    latestDeveloperActionKind === 'DEVELOPER_STILL_BLOCKED'
  const developerMoreDetailsRequest = latestEventBody(
    events,
    ['DEVELOPER_STILL_BLOCKED'],
    'technicalBody',
  )
  const escalationView = stringField(escalation, 'view')
  const interruptedStage =
    stringField(escalation, 'interruptedStage') ||
    execution?.interruptedStage ||
    ''

  const awaitingDeveloper =
    escalationStatus === 'AWAITING_DEVELOPER_VERIFICATION'
  const awaitingOps = escalationStatus === 'AWAITING_OPS_VERIFICATION'
  const showDeveloperOpsAssistPanel =
    mode === 'developer' && awaitingDeveloper && isOpsAssistance
  const showDeveloperBlockerPanel =
    mode === 'developer' && awaitingDeveloper && !isOpsAssistance
  const showOpsVerificationPanel = mode === 'operations' && awaitingOps
  const snowLabel =
    execution?.request.serviceNow?.snowNumber ||
    execution?.request.serviceNow?.number ||
    null
  const jiraKey = execution?.flow.jiraRecord?.issueKey ?? null

  function primaryLabel(action: string): string {
    switch (action) {
      case 'startDevelopment':
        return 'Start Development'
      case 'startUnitTesting':
        return 'Start Unit Testing'
      case 'returnToDevelopment':
        return 'Return to Development'
      case 'completeDevelopment':
        return 'Complete Development & Handover'
      case 'startSit':
        return 'Start SIT'
      case 'completeSit':
        return 'Complete SIT'
      case 'startUat':
        return 'Start UAT'
      case 'completeUat':
        return 'Complete UAT'
      case 'confirmProductionDeployed':
        return 'Confirm Production Deployment'
      case 'completeDelivery':
        return 'Complete Delivery'
      default:
        return action
    }
  }

  return (
    <div className="of-page space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <Link
            to={mode === 'developer' ? '/my-assignments' : '/operations-work'}
            className="inline-flex items-center gap-1 text-sm text-of-ink-muted hover:text-of-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back
          </Link>
          <PageHeader
            title={
              execution?.request.projectTitle?.trim() ||
              execution?.request.publicId ||
              'Execution'
            }
          />
          {execution ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  execution.isBlocked
                    ? 'danger'
                    : flowExecutionStageTone(execution.stage)
                }
                className="text-sm"
              >
                {statusLabel}
              </Badge>
              <span className="of-mono-id text-of-ink-muted">
                {execution.request.publicId}
              </span>
              {snowLabel ? (
                <TicketLink
                  label={snowLabel}
                  onClick={() => void drawer.openRecord('servicenow', snowLabel)}
                />
              ) : null}
              {jiraKey ? (
                <TicketLink
                  label={jiraKey}
                  onClick={() => void drawer.openRecord('jira', jiraKey)}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      {!execution ? (
        <p className="text-sm text-of-ink-muted">Loading execution…</p>
      ) : (
        <>
          <Panel>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div>
                <p className="of-meta m-0">Technology</p>
                <p className="m-0 text-sm text-of-ink">
                  {formatTechnology(execution.flow.platform)} ·{' '}
                  {formatRequestType(execution.flow.requestType)}
                </p>
              </div>
              <div>
                <p className="of-meta m-0">Approved effort</p>
                <p className="m-0 text-sm text-of-ink">
                  {formatHoursLabel(execution.plan.approvedEffortHours)}
                </p>
              </div>
              <div>
                <p className="of-meta m-0">Planned dates</p>
                <p className="m-0 text-sm text-of-ink">
                  {formatDisplayDate(execution.plan.plannedStartDate)}
                  {' – '}
                  {formatDisplayDate(execution.plan.plannedCompletionDate)}
                </p>
              </div>
              <div>
                <p className="of-meta m-0">Target go-live</p>
                <p className="m-0 text-sm text-of-ink">
                  {formatGoLiveDisplay(execution.plan.targetGoLiveDate)}
                </p>
              </div>
              <div>
                <p className="of-meta m-0">Developer</p>
                <p className="m-0 text-sm text-of-ink">
                  {execution.resource?.displayName ?? '—'}
                </p>
              </div>
              <div>
                <p className="of-meta m-0">Operations</p>
                <p className="m-0 text-sm text-of-ink">
                  {execution.operationsOwner?.name ?? '—'}
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              {primaryAction ? (
                <PrimaryButton
                  type="button"
                  disabled={busy || !primaryExecutable}
                  onClick={() => {
                    if (!primaryExecutable) return
                    if (primaryAction === 'completeDevelopment') {
                      setCompleteOpen(true)
                      return
                    }
                    void runAction(primaryAction)
                  }}
                >
                  {primaryLabel(primaryAction)}
                </PrimaryButton>
              ) : null}

              {secondaryActions.includes('returnToDevelopment') ? (
                <SecondaryButton
                  type="button"
                  disabled={busy || !execution.allowedDeveloperActions.includes('returnToDevelopment')}
                  onClick={() => setReturnOpen(true)}
                >
                  Return to Development
                </SecondaryButton>
              ) : null}

              {secondaryActions.includes('reportBlocker') ? (
                <SecondaryButton
                  type="button"
                  disabled={
                    busy ||
                    !execution.allowedDeveloperActions.includes('reportBlocker')
                  }
                  onClick={() => setBlockerOpen(true)}
                >
                  Report Blocker
                </SecondaryButton>
              ) : null}

              {secondaryActions.includes('requestAssistance') ? (
                <SecondaryButton
                  type="button"
                  disabled={
                    busy ||
                    !execution.allowedOpsActions.includes('requestAssistance')
                  }
                  onClick={() => setAssistOpen(true)}
                >
                  Request Developer Assistance
                </SecondaryButton>
              ) : null}

              <Link
                to={`/requests/${execution.request.id}`}
                className="inline-flex items-center justify-center rounded-lg border border-of-border bg-of-surface px-4 py-2.5 text-sm font-semibold text-of-ink transition-colors hover:bg-of-canvas"
              >
                Open request
              </Link>
            </div>

            {execution.blockedActionReason ? (
              <p
                className="mt-3 m-0 flex items-start gap-2 text-sm text-of-warning"
                role="status"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {execution.blockedActionReason}
              </p>
            ) : null}
          </Panel>

          {showDeveloperOpsAssistPanel ? (
            <Panel>
              <PanelHeader
                title="Developer assistance assigned"
                description={escalationStatusLabel(escalationStatus)}
              />
              <div className="mb-4 space-y-3 text-sm">
                {interruptedStage ? (
                  <div>
                    <p className="of-meta m-0 mb-1">Interrupted Operations stage</p>
                    <p className="m-0 text-of-ink">
                      {flowExecutionStageLabel(interruptedStage)}
                    </p>
                  </div>
                ) : null}
                {originalIssue ? (
                  <div>
                    <p className="of-meta m-0 mb-1">
                      Original issue reported by Operations
                    </p>
                    <p className="m-0 whitespace-pre-wrap text-of-ink">
                      {originalIssue}
                    </p>
                  </div>
                ) : null}
                {technicalSummary ? (
                  <div>
                    <p className="of-meta m-0 mb-1">AI technical summary</p>
                    <p className="m-0 whitespace-pre-wrap text-of-ink">
                      {technicalSummary}
                    </p>
                  </div>
                ) : null}
                {previousResolutionAttempts.length > 0 ? (
                  <div>
                    <p className="of-meta m-0 mb-1">Previous resolution attempts</p>
                    <ul className="m-0 list-none space-y-2 p-0">
                      {previousResolutionAttempts.map((event, index) => {
                        const row = asRecord(event)
                        const kind = stringField(row, 'kind')
                        const body =
                          stringField(row, 'technicalBody') ||
                          stringField(row, 'businessBody')
                        const label =
                          kind === 'DEVELOPER_CONFIRMED_RESOLUTION'
                            ? 'Submitted resolution'
                            : kind === 'DEVELOPER_STILL_BLOCKED'
                              ? 'Requested more details'
                              : 'Operations follow-up'
                        return (
                          <li
                            key={stringField(row, 'id') || String(index)}
                            className="rounded-lg border border-of-border px-3 py-2"
                          >
                            <Badge tone="neutral">{label}</Badge>
                            {body ? (
                              <p className="mt-2 m-0 whitespace-pre-wrap text-of-ink">
                                {body}
                              </p>
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <PrimaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => setResolveOpen(true)}
                >
                  Submit Resolution
                </PrimaryButton>
                <SecondaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => setStillBlockedOpen(true)}
                >
                  Request Additional Details
                </SecondaryButton>
              </div>
            </Panel>
          ) : null}

          {showDeveloperBlockerPanel ? (
            <Panel>
              <PanelHeader
                title={
                  leadGuidance
                    ? 'Technical guidance ready'
                    : 'Awaiting technical guidance'
                }
                description={escalationStatusLabel(escalationStatus)}
              />
              {leadGuidance ? (
                <p className="mb-3 whitespace-pre-wrap text-sm text-of-ink">
                  {leadGuidance}
                </p>
              ) : (
                <p className="mb-3 m-0 text-sm text-of-ink-muted">
                  Development Lead guidance has not been provided yet.
                </p>
              )}
              {leadGuidance ? (
                <div className="flex flex-wrap gap-2">
                  <PrimaryButton
                    type="button"
                    disabled={busy}
                    onClick={() => setResolveOpen(true)}
                  >
                    Confirm Resolution
                  </PrimaryButton>
                  <SecondaryButton
                    type="button"
                    disabled={busy}
                    onClick={() => setStillBlockedOpen(true)}
                  >
                    Still Blocked
                  </SecondaryButton>
                </div>
              ) : null}
            </Panel>
          ) : null}

          {showOpsVerificationPanel ? (
            <Panel>
              <PanelHeader
                title={
                  opsAwaitingMoreDetails
                    ? 'Additional details requested'
                    : 'Operations verification'
                }
                description={escalationStatusLabel(escalationStatus)}
              />
              <div className="mb-4 space-y-3 text-sm">
                {originalIssue ? (
                  <div>
                    <p className="of-meta m-0 mb-1">
                      Original issue reported by Operations
                    </p>
                    <p className="m-0 whitespace-pre-wrap text-of-ink">
                      {originalIssue}
                    </p>
                  </div>
                ) : null}
                {opsAwaitingMoreDetails ? (
                  developerMoreDetailsRequest ? (
                    <div>
                      <p className="of-meta m-0 mb-1">
                        Developer request for additional details
                      </p>
                      <p className="m-0 whitespace-pre-wrap text-of-ink">
                        {developerMoreDetailsRequest}
                      </p>
                    </div>
                  ) : (
                    <p className="m-0 text-of-ink-muted">
                      The Developer asked for more issue details before they can
                      continue.
                    </p>
                  )
                ) : resolutionSummary ? (
                  <div>
                    <p className="of-meta m-0 mb-1">
                      Business-friendly resolution summary
                    </p>
                    <p className="m-0 whitespace-pre-wrap text-of-ink">
                      {resolutionSummary}
                    </p>
                  </div>
                ) : (
                  <p className="m-0 text-of-ink-muted">
                    A technical correction was submitted and is awaiting your
                    verification.
                  </p>
                )}
                {verificationAttempts.length > 0 ? (
                  <div>
                    <p className="of-meta m-0 mb-1">Previous verification attempts</p>
                    <ul className="m-0 list-none space-y-2 p-0">
                      {verificationAttempts.map((event, index) => {
                        const row = asRecord(event)
                        const kind = stringField(row, 'kind')
                        const body =
                          stringField(row, 'technicalBody') ||
                          stringField(row, 'businessBody')
                        return (
                          <li
                            key={stringField(row, 'id') || String(index)}
                            className="rounded-lg border border-of-border px-3 py-2"
                          >
                            <Badge tone="neutral">
                              {kind === 'OPS_STILL_BLOCKED'
                                ? 'Follow-up details'
                                : 'Accepted'}
                            </Badge>
                            {body ? (
                              <p className="mt-2 m-0 whitespace-pre-wrap text-of-ink">
                                {body}
                              </p>
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
              {opsAwaitingMoreDetails ? (
                <PrimaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => setStillBlockedOpen(true)}
                >
                  Provide Additional Details
                </PrimaryButton>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <PrimaryButton
                    type="button"
                    disabled={busy}
                    onClick={() => setResolveOpen(true)}
                  >
                    Accept Resolution
                  </PrimaryButton>
                  <SecondaryButton
                    type="button"
                    disabled={busy}
                    onClick={() => setStillBlockedOpen(true)}
                  >
                    Resolution Unsuccessful
                  </SecondaryButton>
                </div>
              )}
            </Panel>
          ) : null}

          {execution.isBlocked && businessUpdate ? (
            <Panel>
              <PanelHeader title="Business update" />
              <p className="m-0 text-sm text-of-ink">{businessUpdate}</p>
            </Panel>
          ) : null}

          <Tabs
            ariaLabel="Execution detail"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'overview', label: 'Overview' },
              { id: 'requirements', label: 'Requirements' },
              { id: 'escalation', label: 'Escalation' },
              { id: 'activity', label: 'Activity' },
            ]}
          />

          {tab === 'overview' ? (
            <Panel>
              <PanelHeader title="Architect assessment" />
              {assessment?.solutionApproach ? (
                <p className="m-0 whitespace-pre-wrap text-sm text-of-ink">
                  {assessment.solutionApproach}
                </p>
              ) : (
                <p className="m-0 text-sm text-of-ink-muted">
                  Finalized assessment details are available on the request
                  Estimation tab.
                </p>
              )}
            </Panel>
          ) : null}

          {tab === 'requirements' ? (
            <Panel>
              <PanelHeader title="Business requirements" />
              <p className="m-0 whitespace-pre-wrap text-sm text-of-ink">
                {businessLogic.trim() ||
                  'Open the request Overview for the full business requirements captured during intake.'}
              </p>
              <p className="mt-3 m-0 text-sm">
                <Link
                  className="text-of-primary hover:underline"
                  to={`/requests/${execution.request.id}`}
                >
                  View full request
                </Link>
              </p>
            </Panel>
          ) : null}

          {tab === 'escalation' ? (
            <Panel>
              <PanelHeader
                title="Current escalation"
                description={
                  escalation
                    ? escalationStatusLabel(escalationStatus)
                    : 'No active escalation'
                }
              />
              {escalation ? (
                <div className="space-y-3 text-sm">
                  {escalationView === 'technical' && technicalSummary ? (
                    <div>
                      <p className="of-meta m-0 mb-1">Technical summary</p>
                      <p className="m-0 whitespace-pre-wrap text-of-ink">
                        {technicalSummary}
                      </p>
                    </div>
                  ) : null}
                  {(escalationView === 'technical' ||
                    escalationView === 'operations') &&
                  technicalDetails ? (
                    <div>
                      <p className="of-meta m-0 mb-1">Technical details</p>
                      <p className="m-0 whitespace-pre-wrap text-of-ink">
                        {technicalDetails}
                      </p>
                    </div>
                  ) : null}
                  {escalationView === 'technical' && leadGuidance ? (
                    <div>
                      <p className="of-meta m-0 mb-1">Lead guidance</p>
                      <p className="m-0 whitespace-pre-wrap text-of-ink">
                        {leadGuidance}
                      </p>
                    </div>
                  ) : null}
                  {businessUpdate ? (
                    <div>
                      <p className="of-meta m-0 mb-1">Business update</p>
                      <p className="m-0 whitespace-pre-wrap text-of-ink">
                        {businessUpdate}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="m-0 text-sm text-of-ink-muted">
                  No technical escalation is open for this flow.
                </p>
              )}
            </Panel>
          ) : null}

          {tab === 'activity' ? (
            <Panel>
              <PanelHeader title="Progress milestones" />
              <ul className="m-0 list-none space-y-2 p-0 text-sm text-of-ink">
                <li>
                  Development completed:{' '}
                  {execution.developmentCompletedAt
                    ? formatDisplayDate(execution.developmentCompletedAt)
                    : '—'}
                </li>
                <li>
                  Operations handover:{' '}
                  {execution.handedOverAt
                    ? formatDisplayDate(execution.handedOverAt)
                    : '—'}
                </li>
                <li>
                  Production deployed:{' '}
                  {execution.productionDeployedAt
                    ? formatDisplayDate(execution.productionDeployedAt)
                    : '—'}
                </li>
                <li>
                  Delivery completed:{' '}
                  {execution.deliveryCompletedAt
                    ? formatDisplayDate(execution.deliveryCompletedAt)
                    : '—'}
                </li>
              </ul>
              <p className="mt-3 m-0 text-sm text-of-ink-muted">
                Full chronological history is on the request Activity tab.
              </p>
            </Panel>
          ) : null}
        </>
      )}

      <ConfirmDialog
        open={blockerOpen}
        title="Report Blocker"
        message="Describe the technical issue preventing progress. Do not include passwords, credentials, API keys, or confidential payloads."
        confirmLabel="Submit blocker"
        busy={busy}
        confirmDisabled={blockerText.trim().length < 8}
        onCancel={() => {
          if (busy) return
          setBlockerOpen(false)
          setBlockerText('')
        }}
        onConfirm={() => {
          if (!execution) return
          setBusy(true)
          void reportBlocker(execution.cycleId, blockerText.trim())
            .then(async () => {
              setBlockerOpen(false)
              setBlockerText('')
              await load()
            })
            .catch((err) =>
              setError(
                err instanceof ApiError
                  ? err.message
                  : 'Unable to report blocker',
              ),
            )
            .finally(() => setBusy(false))
        }}
      >
        <div className="space-y-3">
          <div>
            <FieldLabel htmlFor="blocker-details" required>
              Technical Details
            </FieldLabel>
            <TextTextarea
              id="blocker-details"
              rows={6}
              value={blockerText}
              onChange={(e) => setBlockerText(e.target.value)}
              placeholder="Describe the issue preventing you from progressing, including relevant technical context or errors."
            />
          </div>
          <p className="m-0 flex items-start gap-2 text-xs text-of-warning">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Sensitive credentials must never be pasted into this report.
          </p>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={assistOpen}
        title="Request Developer Assistance"
        message="Describe the testing or deployment issue that needs developer support. Avoid credentials and confidential payloads."
        confirmLabel="Submit request"
        busy={busy}
        confirmDisabled={assistText.trim().length < 16}
        onCancel={() => {
          if (busy) return
          setAssistOpen(false)
          setAssistText('')
        }}
        onConfirm={() => {
          if (!execution) return
          setBusy(true)
          void requestDeveloperAssistance(execution.cycleId, assistText.trim())
            .then(async () => {
              setAssistOpen(false)
              setAssistText('')
              await load()
            })
            .catch((err) =>
              setError(
                err instanceof ApiError
                  ? err.message
                  : 'Unable to request assistance',
              ),
            )
            .finally(() => setBusy(false))
        }}
      >
        <div>
          <FieldLabel htmlFor="assist-details" required>
            Issue details
          </FieldLabel>
          <TextTextarea
            id="assist-details"
            rows={6}
            value={assistText}
            onChange={(e) => setAssistText(e.target.value)}
            placeholder="Describe the SIT/UAT/deployment issue requiring developer assistance. Include enough detail for the assigned developer to act."
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={completeOpen}
        title="Complete Development & Handover"
        message="Confirm that development and unit testing are complete. This records Development Complete and hands the flow to Operations Lead as Ready for SIT."
        confirmLabel="Complete & hand over"
        busy={busy}
        onCancel={() => {
          if (busy) return
          setCompleteOpen(false)
        }}
        onConfirm={() => {
          void runAction('completeDevelopment').then(() => {
            setCompleteOpen(false)
          })
        }}
      />

      <ConfirmDialog
        open={returnOpen}
        title="Return to Development"
        message="Provide a short reason for returning from unit testing to development."
        confirmLabel="Return"
        busy={busy}
        confirmDisabled={returnReason.trim().length < 4}
        onCancel={() => {
          if (busy) return
          setReturnOpen(false)
          setReturnReason('')
        }}
        onConfirm={() => {
          void runAction('returnToDevelopment', returnReason.trim()).then(() => {
            setReturnOpen(false)
            setReturnReason('')
          })
        }}
      >
        <div>
          <FieldLabel htmlFor="return-reason" required>
            Reason
          </FieldLabel>
          <TextTextarea
            id="return-reason"
            rows={4}
            value={returnReason}
            onChange={(e) => setReturnReason(e.target.value)}
            placeholder="Why is unit testing returning to development?"
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={resolveOpen}
        title={
          mode === 'operations'
            ? 'Accept Resolution'
            : isOpsAssistance
              ? 'Submit Resolution'
              : 'Confirm Resolution'
        }
        message={
          mode === 'operations'
            ? 'Accept the developer correction and resume the interrupted Operations stage.'
            : isOpsAssistance
              ? 'Submit the technical resolution for Operations verification. The escalation stays open until Operations accepts it.'
              : 'Confirm that the technical issue is resolved and delivery can continue.'
        }
        confirmLabel={
          mode === 'operations'
            ? 'Accept Resolution'
            : isOpsAssistance
              ? 'Submit Resolution'
              : 'Confirm'
        }
        busy={busy}
        confirmDisabled={
          mode === 'developer' &&
          isOpsAssistance &&
          resolveNotes.trim().length < 8
        }
        onCancel={() => {
          if (busy) return
          setResolveOpen(false)
          setResolveNotes('')
        }}
        onConfirm={() => {
          if (!escalation) return
          const id = stringField(escalation, 'id')
          if (!id) return
          setBusy(true)
          const action =
            mode === 'operations'
              ? opsVerifyResolution
              : developerConfirmResolution
          void action(
            id,
            resolveNotes.trim() || undefined,
          )
            .then(async () => {
              setResolveOpen(false)
              setResolveNotes('')
              await load()
            })
            .catch((err) =>
              setError(
                err instanceof ApiError
                  ? err.message
                  : 'Unable to submit resolution',
              ),
            )
            .finally(() => setBusy(false))
        }}
      >
        <div>
          <FieldLabel
            htmlFor="resolve-notes"
            required={mode === 'developer' && isOpsAssistance}
          >
            {mode === 'developer' && isOpsAssistance
              ? 'Resolution Details'
              : 'Resolution notes'}
          </FieldLabel>
          <TextTextarea
            id="resolve-notes"
            rows={5}
            value={resolveNotes}
            onChange={(e) => setResolveNotes(e.target.value)}
            placeholder={
              mode === 'developer' && isOpsAssistance
                ? 'Describe the technical correction applied so Operations can verify.'
                : 'Optional concise notes confirming the fix.'
            }
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={stillBlockedOpen}
        title={
          mode === 'operations'
            ? opsAwaitingMoreDetails
              ? 'Provide Additional Details'
              : 'Resolution Unsuccessful'
            : isOpsAssistance
              ? 'Request Additional Details'
              : 'Still Blocked'
        }
        message={
          mode === 'operations'
            ? opsAwaitingMoreDetails
              ? 'Provide the additional issue details the Developer needs. The request returns to the assigned Developer.'
              : 'Provide additional issue details. The escalation returns to the assigned Developer.'
            : isOpsAssistance
              ? 'Ask Operations for the additional details you need to continue.'
              : 'Explain why the proposed guidance did not resolve the issue.'
        }
        confirmLabel="Send update"
        busy={busy}
        confirmDisabled={stillBlockedNotes.trim().length < 8}
        onCancel={() => {
          if (busy) return
          setStillBlockedOpen(false)
          setStillBlockedNotes('')
        }}
        onConfirm={() => {
          if (!escalation) return
          const id = stringField(escalation, 'id')
          if (!id) return
          setBusy(true)
          const action =
            mode === 'operations' ? opsStillBlocked : developerStillBlocked
          void action(id, stillBlockedNotes.trim())
            .then(async () => {
              setStillBlockedOpen(false)
              setStillBlockedNotes('')
              await load()
            })
            .catch((err) =>
              setError(
                err instanceof ApiError
                  ? err.message
                  : 'Unable to update escalation',
              ),
            )
            .finally(() => setBusy(false))
        }}
      >
        <div>
          <FieldLabel htmlFor="still-blocked" required>
            {mode === 'operations'
              ? 'Additional issue details'
              : isOpsAssistance
                ? 'What additional details do you need?'
                : 'Additional technical details'}
          </FieldLabel>
          <TextTextarea
            id="still-blocked"
            rows={5}
            value={stillBlockedNotes}
            onChange={(e) => setStillBlockedNotes(e.target.value)}
            placeholder={
              mode === 'operations'
                ? opsAwaitingMoreDetails
                  ? 'Add the clarifying details the Developer requested.'
                  : 'Describe what is still unsuccessful after the developer correction.'
                : isOpsAssistance
                  ? 'Describe the missing information needed from Operations.'
                  : 'Explain why the proposed guidance did not resolve the issue.'
            }
          />
        </div>
      </ConfirmDialog>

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
