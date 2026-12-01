/** Matches server UNKNOWN_FIELD_VALUE sentinel. */
export const UNKNOWN_FIELD_VALUE = '__UNKNOWN__'

export type FieldResolutionState =
  | 'UNRESOLVED'
  | 'PROVIDED'
  | 'CONFIRMED_TBD'

export interface IntakeFieldResolution {
  technology: FieldResolutionState
  requestType: FieldResolutionState
  projectCode: FieldResolutionState
  expectedGoLiveDate: FieldResolutionState
  expectedBusinessLogic: FieldResolutionState
}

export interface IntakeReadinessSummary {
  fields: IntakeFieldResolution
  unresolvedFields: Array<keyof IntakeFieldResolution>
  addressedCount: number
  totalCount: number
  intakeReady: boolean
}

export function formatIntakeValue(value: unknown): string {
  if (value == null) return 'TBD'
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return 'TBD'
    if (trimmed === UNKNOWN_FIELD_VALUE) return 'TBD'
    return trimmed
  }
  if (Array.isArray(value)) {
    return value.length ? value.join(', ') : 'TBD'
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value)
}

export function formatTechnology(platform: string | null | undefined): string {
  if (!platform || platform === 'UNKNOWN') return 'TBD'
  if (platform === 'OIC') return 'Oracle Integration Cloud (OIC)'
  if (platform === 'OMFT') return 'Oracle Managed File Transfer (OMFT)'
  return platform
}

/** Compact technology label for dense tables and schedule rows. */
export function formatTechnologyAbbrev(
  platform: string | null | undefined,
): string {
  if (!platform || platform === 'UNKNOWN') return 'TBD'
  if (platform === 'OIC' || platform === 'OMFT') return platform
  return platform
}

export function formatRequestType(requestType: string | null | undefined): string {
  if (!requestType || requestType === 'UNKNOWN') return 'TBD'
  if (requestType === 'NEW') return 'New development'
  if (requestType === 'ENHANCEMENT') return 'Enhancement'
  return requestType
}

function hasUnresolvedMarker(
  values: Record<string, unknown> | undefined,
  marker: string,
): boolean {
  if (!values) return false
  return values[marker] === true || values[marker] === 'true'
}

function classifyOptional(value: unknown): FieldResolutionState {
  if (value == null) return 'UNRESOLVED'
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return 'UNRESOLVED'
    if (trimmed === UNKNOWN_FIELD_VALUE) return 'CONFIRMED_TBD'
    return 'PROVIDED'
  }
  return 'PROVIDED'
}

/** Mirrors server classifyBusinessLogicFieldState. */
function classifyBusinessLogic(
  projectValues: Record<string, unknown>,
): FieldResolutionState {
  const value = projectValues.expectedBusinessLogic
  const markerRaw = projectValues._businessLogicResolution
  const marker =
    typeof markerRaw === 'string' ? markerRaw.trim().toUpperCase() : ''

  if (marker === 'CONFIRMED_TBD') return 'CONFIRMED_TBD'
  if (marker === 'UNRESOLVED') return 'UNRESOLVED'
  if (marker === 'PROVIDED') {
    return classifyOptional(value) === 'UNRESOLVED' ? 'UNRESOLVED' : 'PROVIDED'
  }
  return classifyOptional(value)
}

function classifyIdentity(
  value: string | null | undefined,
  unresolved: boolean,
): FieldResolutionState {
  if (value && value !== 'UNKNOWN') return 'PROVIDED'
  if (value === 'UNKNOWN') return unresolved ? 'UNRESOLVED' : 'CONFIRMED_TBD'
  return 'UNRESOLVED'
}

/** Client-side mirror of server five-field readiness for summary progress. */
export function computeIntakeReadiness(input: {
  projectValues: Record<string, unknown>
  flows: Array<{
    platform: string
    requestType: string
    values?: Record<string, unknown>
  }>
}): IntakeReadinessSummary {
  const primary = input.flows[0]
  const values = primary?.values
  const fields: IntakeFieldResolution = {
    technology: classifyIdentity(
      primary?.platform,
      hasUnresolvedMarker(values, '_unresolvedPlatform'),
    ),
    requestType: classifyIdentity(
      primary?.requestType,
      hasUnresolvedMarker(values, '_unresolvedRequestType'),
    ),
    projectCode: classifyOptional(input.projectValues.projectCode),
    expectedGoLiveDate: classifyOptional(input.projectValues.expectedGoLiveDate),
    expectedBusinessLogic: classifyBusinessLogic(input.projectValues),
  }
  const keys = Object.keys(fields) as Array<keyof IntakeFieldResolution>
  const unresolvedFields = keys.filter((key) => fields[key] === 'UNRESOLVED')
  return {
    fields,
    unresolvedFields,
    addressedCount: keys.length - unresolvedFields.length,
    totalCount: keys.length,
    intakeReady: unresolvedFields.length === 0,
  }
}

/** Business-facing draft progress from five-field resolution (not template %). */
export function formatDraftProgress(input: {
  projectValues: Record<string, unknown>
  flows: Array<{
    platform: string
    requestType: string
    values?: Record<string, unknown>
  }>
}): string {
  const readiness = computeIntakeReadiness(input)
  if (readiness.addressedCount === 0) return 'Not started'
  return `${readiness.addressedCount} of ${readiness.totalCount} addressed`
}
