import type {
  FieldDataType,
  FlowRequestType,
  IntegrationPlatform,
  RequiredMode,
} from '../../generated/prisma/client.js'

export interface CompletenessField {
  fieldKey: string
  scope: 'PROJECT' | 'FLOW'
  platform: IntegrationPlatform | null
  requestType: FlowRequestType | null
  requiredMode: RequiredMode
  condition: unknown
  systemManaged: boolean
  dataType: FieldDataType
}

export interface CompletenessFlow {
  platform: IntegrationPlatform
  requestType: FlowRequestType
  values: Record<string, unknown>
}

function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim().length === 0
  if (Array.isArray(value)) {
    return value.length === 0 || value.every((item) => isEmptyValue(item))
  }
  return false
}

function conditionMet(
  condition: unknown,
  values: Record<string, unknown>,
): boolean {
  if (!condition || typeof condition !== 'object') return true
  const rule = condition as {
    fieldKey?: string
    equals?: string
    notEmpty?: boolean
  }
  if (!rule.fieldKey) return true
  const current = values[rule.fieldKey]
  if (rule.equals !== undefined) {
    return String(current ?? '') === rule.equals
  }
  if (rule.notEmpty) {
    return !isEmptyValue(current)
  }
  return true
}

function fieldAppliesToFlow(
  field: CompletenessField,
  flow: CompletenessFlow,
): boolean {
  if (field.scope !== 'FLOW') return false
  if (field.platform && field.platform !== flow.platform) return false
  if (field.requestType && field.requestType !== flow.requestType) return false
  // Common flow fields have null platform/requestType
  if (!field.platform && !field.requestType) return true
  return Boolean(field.platform || field.requestType)
}

export function isFieldApplicable(
  field: CompletenessField,
  projectValues: Record<string, unknown>,
  flow?: CompletenessFlow,
): boolean {
  if (field.scope === 'PROJECT') {
    if (field.requiredMode === 'CONDITIONAL') {
      return conditionMet(field.condition, projectValues)
    }
    return field.requiredMode === 'MANDATORY' || field.requiredMode === 'OPTIONAL'
  }

  if (!flow) return false
  if (!fieldAppliesToFlow(field, flow)) return false
  if (field.requiredMode === 'CONDITIONAL') {
    return conditionMet(field.condition, {
      ...projectValues,
      ...flow.values,
    })
  }
  return true
}

export function isFieldRequiredForCompleteness(
  field: CompletenessField,
  projectValues: Record<string, unknown>,
  flow?: CompletenessFlow,
): boolean {
  // System-managed fields (requestorName, requestDate, flowKey, etc.) are
  // excluded from user-facing completeness progress.
  if (field.systemManaged) return false
  if (!isFieldApplicable(field, projectValues, flow)) return false
  if (field.requiredMode === 'OPTIONAL') return false
  if (field.requiredMode === 'MANDATORY') return true
  // CONDITIONAL and applicable => required
  return field.requiredMode === 'CONDITIONAL'
}

export function calculateCompleteness(input: {
  fields: CompletenessField[]
  projectValues: Record<string, unknown>
  flows: CompletenessFlow[]
}): {
  percent: number
  requiredCount: number
  completedCount: number
  missing: Array<{ scope: string; fieldKey: string; flowIndex?: number }>
} {
  const missing: Array<{
    scope: string
    fieldKey: string
    flowIndex?: number
  }> = []
  let requiredCount = 0
  let completedCount = 0

  // Build 8: all business fields are optional. Zero required fields ⇒ 100%.
  // A flow is still created at submission when needed for staging; drafts may
  // have zero flows while pending discoveries are unresolved.
  if (input.flows.length === 0) {
    const projectRequired = input.fields.filter(
      (field) =>
        field.scope === 'PROJECT' &&
        isFieldRequiredForCompleteness(field, input.projectValues),
    )
    for (const field of projectRequired) {
      requiredCount += 1
      const value = input.projectValues[field.fieldKey]
      if (!isEmptyValue(value)) {
        completedCount += 1
      } else {
        missing.push({ scope: 'PROJECT', fieldKey: field.fieldKey })
      }
    }
    const percent =
      requiredCount === 0
        ? 100
        : Math.floor((completedCount / requiredCount) * 100)
    return { percent, requiredCount, completedCount, missing }
  }

  for (const field of input.fields) {
    if (field.scope === 'PROJECT') {
      if (!isFieldRequiredForCompleteness(field, input.projectValues)) continue
      requiredCount += 1
      if (!isEmptyValue(input.projectValues[field.fieldKey])) {
        completedCount += 1
      } else {
        missing.push({ scope: 'PROJECT', fieldKey: field.fieldKey })
      }
      continue
    }

    input.flows.forEach((flow, flowIndex) => {
      if (!isFieldRequiredForCompleteness(field, input.projectValues, flow)) {
        return
      }
      requiredCount += 1
      if (!isEmptyValue(flow.values[field.fieldKey])) {
        completedCount += 1
      } else {
        missing.push({
          scope: 'FLOW',
          fieldKey: field.fieldKey,
          flowIndex,
        })
      }
    })
  }

  const percent =
    requiredCount === 0
      ? 100
      : Math.floor((completedCount / requiredCount) * 100)

  return { percent, requiredCount, completedCount, missing }
}

export function assertKnownFieldKeys(
  fields: CompletenessField[],
  incomingKeys: string[],
  scope: 'PROJECT' | 'FLOW',
  platform?: IntegrationPlatform,
  requestType?: FlowRequestType,
): string[] {
  const allowed = new Set(
    fields
      .filter((field) => {
        if (field.scope !== scope) return false
        if (scope === 'PROJECT') return true
        if (field.platform && platform && field.platform !== platform) return false
        if (field.requestType && requestType && field.requestType !== requestType) {
          return false
        }
        return true
      })
      .map((field) => field.fieldKey),
  )
  return incomingKeys.filter((key) => !allowed.has(key))
}
