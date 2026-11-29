import { UNKNOWN_FIELD_VALUE } from '../intake/template-fields.js'
import type { IntakeAiContext } from './context.js'
import type { PendingFlowDiscovery } from './schemas.js'

/**
 * Business field resolution for the five Intelligent Intake information areas.
 *
 * Reuses existing optional-field semantics:
 * - empty / missing → UNRESOLVED (display TBD; AI should gather)
 * - concrete value → PROVIDED
 * - __UNKNOWN__ / enum UNKNOWN (without placeholder) → CONFIRMED_TBD
 *
 * Draft flows may store UNKNOWN as a temporary placeholder for the other
 * identity field; `_unresolvedPlatform` / `_unresolvedRequestType` markers
 * keep those as UNRESOLVED until the requester supplies or confirms TBD.
 */
export type FieldResolutionState =
  | 'UNRESOLVED'
  | 'PROVIDED'
  | 'CONFIRMED_TBD'

export const FIVE_INTAKE_FIELD_KEYS = [
  'technology',
  'requestType',
  'expectedBusinessLogic',
  'projectCode',
  'expectedGoLiveDate',
] as const

export type FiveIntakeFieldKey = (typeof FIVE_INTAKE_FIELD_KEYS)[number]

export const UNRESOLVED_PLATFORM_MARKER = '_unresolvedPlatform'
export const UNRESOLVED_REQUEST_TYPE_MARKER = '_unresolvedRequestType'
/**
 * Server-owned sufficiency marker for expectedBusinessLogic.
 * Nonempty text alone is not enough — LLM assesses sufficiency; server persists this.
 */
export const BUSINESS_LOGIC_RESOLUTION_MARKER = '_businessLogicResolution'

export interface IntakeFieldResolution {
  technology: FieldResolutionState
  requestType: FieldResolutionState
  projectCode: FieldResolutionState
  expectedGoLiveDate: FieldResolutionState
  expectedBusinessLogic: FieldResolutionState
}

export interface IntakeReadinessSummary {
  fields: IntakeFieldResolution
  unresolvedFields: FiveIntakeFieldKey[]
  addressedCount: number
  totalCount: number
  intakeReady: boolean
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

export function classifyOptionalFieldState(
  value: unknown,
): FieldResolutionState {
  if (value === null || value === undefined) return 'UNRESOLVED'
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return 'UNRESOLVED'
    if (trimmed === UNKNOWN_FIELD_VALUE) return 'CONFIRMED_TBD'
    return 'PROVIDED'
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? 'UNRESOLVED' : 'PROVIDED'
  }
  return 'PROVIDED'
}

function hasUnresolvedMarker(
  values: Record<string, unknown>,
  marker: string,
): boolean {
  return values[marker] === true || values[marker] === 'true'
}

function resolveIdentityState(input: {
  value: 'OIC' | 'OMFT' | 'UNKNOWN' | 'NEW' | 'ENHANCEMENT' | null | undefined
  unresolvedMarker: boolean
  pendingValue: 'OIC' | 'OMFT' | 'UNKNOWN' | 'NEW' | 'ENHANCEMENT' | null | undefined
}): FieldResolutionState {
  if (input.value && input.value !== 'UNKNOWN') return 'PROVIDED'
  if (input.value === 'UNKNOWN') {
    return input.unresolvedMarker ? 'UNRESOLVED' : 'CONFIRMED_TBD'
  }
  if (input.pendingValue && input.pendingValue !== 'UNKNOWN') return 'PROVIDED'
  if (input.pendingValue === 'UNKNOWN') return 'CONFIRMED_TBD'
  return 'UNRESOLVED'
}

/**
 * expectedBusinessLogic may hold preliminary text while still UNRESOLVED.
 * Prefer the persisted sufficiency marker when present; fall back to nonempty text
 * for legacy drafts that predate the marker.
 */
export function classifyBusinessLogicFieldState(
  projectValues: Record<string, unknown>,
): FieldResolutionState {
  const value = projectValues.expectedBusinessLogic
  const markerRaw = projectValues[BUSINESS_LOGIC_RESOLUTION_MARKER]
  const marker =
    typeof markerRaw === 'string' ? markerRaw.trim().toUpperCase() : ''

  if (marker === 'CONFIRMED_TBD') return 'CONFIRMED_TBD'
  if (marker === 'UNRESOLVED') return 'UNRESOLVED'
  if (marker === 'PROVIDED') {
    return classifyOptionalFieldState(value) === 'UNRESOLVED'
      ? 'UNRESOLVED'
      : 'PROVIDED'
  }

  return classifyOptionalFieldState(value)
}

export function computeIntakeFieldResolution(input: {
  projectValues: Record<string, unknown>
  flows: Array<{
    platform: 'OIC' | 'OMFT' | 'UNKNOWN'
    requestType: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
    values?: unknown
  }>
  pendingFlowDiscoveries?: PendingFlowDiscovery[]
}): IntakeFieldResolution {
  const primary = input.flows[0]
  const values = asRecord(primary?.values)
  const pending = input.pendingFlowDiscoveries?.[0]

  return {
    technology: resolveIdentityState({
      value: primary?.platform,
      unresolvedMarker: hasUnresolvedMarker(values, UNRESOLVED_PLATFORM_MARKER),
      pendingValue: pending?.platform ?? undefined,
    }),
    requestType: resolveIdentityState({
      value: primary?.requestType,
      unresolvedMarker: hasUnresolvedMarker(
        values,
        UNRESOLVED_REQUEST_TYPE_MARKER,
      ),
      pendingValue: pending?.requestType ?? undefined,
    }),
    projectCode: classifyOptionalFieldState(input.projectValues.projectCode),
    expectedGoLiveDate: classifyOptionalFieldState(
      input.projectValues.expectedGoLiveDate,
    ),
    expectedBusinessLogic: classifyBusinessLogicFieldState(input.projectValues),
  }
}

export function summarizeIntakeReadiness(input: {
  projectValues: Record<string, unknown>
  flows: Array<{
    platform: 'OIC' | 'OMFT' | 'UNKNOWN'
    requestType: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
    values?: unknown
  }>
  pendingFlowDiscoveries?: PendingFlowDiscovery[]
}): IntakeReadinessSummary {
  const fields = computeIntakeFieldResolution(input)
  const unresolvedFields = FIVE_INTAKE_FIELD_KEYS.filter(
    (key) => fields[key] === 'UNRESOLVED',
  )
  const addressedCount = FIVE_INTAKE_FIELD_KEYS.length - unresolvedFields.length
  return {
    fields,
    unresolvedFields,
    addressedCount,
    totalCount: FIVE_INTAKE_FIELD_KEYS.length,
    intakeReady: unresolvedFields.length === 0,
  }
}

export function summarizeIntakeReadinessFromContext(
  context: Pick<IntakeAiContext, 'request' | 'pendingFlowDiscoveries'>,
): IntakeReadinessSummary {
  return summarizeIntakeReadiness({
    projectValues: context.request.projectValues,
    flows: context.request.flows,
    pendingFlowDiscoveries: context.pendingFlowDiscoveries,
  })
}

/** Deterministic submission readiness — never trust the LLM alone. */
export function isIntakeSubmissionReadyFromResolution(
  context: Pick<IntakeAiContext, 'request' | 'pendingFlowDiscoveries'>,
): boolean {
  return summarizeIntakeReadinessFromContext(context).intakeReady
}

export function unresolvedIdentityMarkers(input: {
  platformProvided: boolean
  requestTypeProvided: boolean
}): Record<string, true> {
  const markers: Record<string, true> = {}
  if (!input.platformProvided) markers[UNRESOLVED_PLATFORM_MARKER] = true
  if (!input.requestTypeProvided) markers[UNRESOLVED_REQUEST_TYPE_MARKER] = true
  return markers
}

export function clearUnresolvedIdentityMarkers(
  values: Record<string, unknown>,
  cleared: { platform?: boolean; requestType?: boolean },
): Record<string, unknown> {
  const next = { ...values }
  if (cleared.platform) delete next[UNRESOLVED_PLATFORM_MARKER]
  if (cleared.requestType) delete next[UNRESOLVED_REQUEST_TYPE_MARKER]
  return next
}
