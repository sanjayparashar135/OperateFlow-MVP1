import type {
  FieldDataType,
  FlowRequestType,
  IntegrationPlatform,
} from '../../generated/prisma/client.js'
import type { CompletenessField } from './completeness.js'
import { UNKNOWN_FIELD_VALUE } from './template-fields.js'

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim().length === 0
  if (Array.isArray(value)) return value.length === 0
  return false
}

export function normalizeIncomingValues(
  fields: CompletenessField[],
  incoming: Record<string, unknown>,
  options: {
    scope: 'PROJECT' | 'FLOW'
    platform?: IntegrationPlatform
    requestType?: FlowRequestType
    allowSystemManaged?: boolean
  },
): { values: Record<string, unknown>; errors: string[] } {
  const errors: string[] = []
  const values: Record<string, unknown> = {}

  const applicable = fields.filter((field) => {
    if (field.scope !== options.scope) return false
    if (options.scope === 'FLOW') {
      if (field.platform && options.platform && field.platform !== options.platform) {
        return false
      }
      if (
        field.requestType &&
        options.requestType &&
        field.requestType !== options.requestType
      ) {
        return false
      }
    }
    return true
  })

  const byKey = new Map(applicable.map((field) => [field.fieldKey, field]))

  for (const [key, raw] of Object.entries(incoming)) {
    const field = byKey.get(key)
    if (!field) {
      errors.push(`Unknown field: ${key}`)
      continue
    }
    if (field.systemManaged && !options.allowSystemManaged) {
      errors.push(`Field is system-managed and not client-editable: ${key}`)
      continue
    }

    const validated = validateFieldValue(field.dataType, raw, field)
    if (validated.error) {
      errors.push(`${key}: ${validated.error}`)
      continue
    }
    values[key] = validated.value
  }

  return { values, errors }
}

function validateFieldValue(
  dataType: FieldDataType,
  raw: unknown,
  field: CompletenessField & { allowedValues?: unknown },
): { value?: unknown; error?: string } {
  if (isEmpty(raw)) {
    return { value: dataType === 'MULTI_ENUM' ? [] : '' }
  }

  switch (dataType) {
    case 'STRING':
    case 'TEXT':
      if (typeof raw !== 'string') return { error: 'must be a string' }
      return { value: raw.trim() }
    case 'DATE':
      if (typeof raw !== 'string') {
        return { error: 'must be a date in YYYY-MM-DD format' }
      }
      if (raw === UNKNOWN_FIELD_VALUE) {
        return { value: UNKNOWN_FIELD_VALUE }
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        return { error: 'must be a date in YYYY-MM-DD format' }
      }
      return { value: raw }
    case 'BOOLEAN':
      if (typeof raw !== 'boolean') return { error: 'must be a boolean' }
      return { value: raw }
    case 'ENUM': {
      if (typeof raw !== 'string') return { error: 'must be a string enum value' }
      const allowed = Array.isArray((field as { allowedValues?: unknown }).allowedValues)
        ? ((field as { allowedValues: string[] }).allowedValues)
        : null
      // allowedValues may come from DB JSON
      const fromDb = (field as { allowedValues?: unknown }).allowedValues
      const list = Array.isArray(fromDb) ? (fromDb as string[]) : allowed
      if (list && !list.includes(raw)) {
        return { error: `must be one of: ${list.join(', ')}` }
      }
      return { value: raw }
    }
    case 'MULTI_ENUM': {
      if (!Array.isArray(raw) || raw.some((item) => typeof item !== 'string')) {
        return { error: 'must be an array of strings' }
      }
      const fromDb = (field as { allowedValues?: unknown }).allowedValues
      const list = Array.isArray(fromDb) ? (fromDb as string[]) : null
      if (list) {
        for (const item of raw) {
          if (!list.includes(item)) {
            return { error: `contains invalid value: ${item}` }
          }
        }
      }
      return { value: raw }
    }
    default:
      return { error: 'unsupported data type' }
  }
}

export function mergeValues(
  existing: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return { ...existing, ...patch }
}

export function stripIncompatibleFlowValues(
  values: Record<string, unknown>,
  fields: CompletenessField[],
  platform: IntegrationPlatform,
  requestType: FlowRequestType,
): Record<string, unknown> {
  const allowed = new Set(
    fields
      .filter((field) => {
        if (field.scope !== 'FLOW') return false
        if (!field.platform && !field.requestType) return true
        if (field.platform && field.platform !== platform) return false
        if (field.requestType && field.requestType !== requestType) return false
        return true
      })
      .map((field) => field.fieldKey),
  )

  const next: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(values)) {
    // Preserve internal identity-resolution markers across platform/type changes.
    if (allowed.has(key) || key.startsWith('_unresolved')) next[key] = value
  }
  return next
}
