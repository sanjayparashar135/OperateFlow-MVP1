import type { ExtractionResult, PendingFlowDiscovery } from './schemas.js'

const STRUCTURAL_FLOW_KEYS = new Set([
  'requestType',
  'flowRequestType',
  'platform',
  'flowName',
  'name',
  'flowKey',
])

/** Common FLOW-scoped keys that the model sometimes emits as projectUpdates. */
const FLOW_SCOPED_FIELD_KEYS = new Set([
  'integrationLogic',
  'triggerMechanism',
  'providerSystems',
  'consumerSystems',
  'businessProcessContext',
  'serviceType',
  'acceptanceCriteria',
  'sourceConnectionDetails',
  'targetConnectionDetails',
  'filePattern',
  'transferSchedule',
  'encryptionRequirements',
])

function normalizeRequestType(
  value: unknown,
): 'NEW' | 'ENHANCEMENT' | 'UNKNOWN' | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().toLowerCase()
  if (
    trimmed === 'unknown' ||
    trimmed === 'not sure' ||
    trimmed === '__unknown__' ||
    trimmed === 'n/a' ||
    trimmed === 'tbd'
  ) {
    return 'UNKNOWN'
  }
  if (
    trimmed === 'new' ||
    trimmed === 'new development' ||
    trimmed === 'new integration' ||
    trimmed === 'new_integration'
  ) {
    return 'NEW'
  }
  if (
    trimmed === 'enhancement' ||
    trimmed === 'enhance' ||
    trimmed === 'update'
  ) {
    return 'ENHANCEMENT'
  }
  if (value === 'NEW' || value === 'ENHANCEMENT' || value === 'UNKNOWN') {
    return value
  }
  return null
}

function normalizePlatform(value: unknown): 'OIC' | 'OMFT' | 'UNKNOWN' | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().toUpperCase()
  if (
    trimmed === 'UNKNOWN' ||
    trimmed === 'NOT SURE' ||
    trimmed === '__UNKNOWN__' ||
    trimmed === 'N/A' ||
    trimmed === 'TBD'
  ) {
    return 'UNKNOWN'
  }
  if (trimmed === 'OIC' || /ORACLE INTEGRATION CLOUD/i.test(value)) return 'OIC'
  if (
    trimmed === 'OMFT' ||
    trimmed === 'MFT' ||
    /MANAGED FILE TRANSFER/i.test(value)
  ) {
    return 'OMFT'
  }
  return null
}

/**
 * Rewrites AI field aliases so structural flow properties are not applied
 * as generic template values (which causes "Unknown field: requestType").
 */
export function normalizeExtractionFieldAliases(
  extraction: ExtractionResult,
): {
  extraction: ExtractionResult
  remapped: string[]
  invalid: string[]
} {
  const remapped: string[] = []
  const invalid: string[] = []

  const projectUpdates = []
  let pendingExtras: PendingFlowDiscovery[] = [...extraction.pendingFlowDiscoveries]
  const structuralFromProject: {
    requestType?: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
    platform?: 'OIC' | 'OMFT' | 'UNKNOWN'
    name?: string
  } = {}

  for (const update of extraction.projectUpdates) {
    if (update.fieldKey === 'valueStatement' || update.fieldKey === 'integrationLogic') {
      projectUpdates.push({
        ...update,
        fieldKey: 'expectedBusinessLogic',
      })
      remapped.push(`project.${update.fieldKey}->expectedBusinessLogic`)
      continue
    }
    if (update.fieldKey === 'requestType' || update.fieldKey === 'flowRequestType') {
      const normalized = normalizeRequestType(update.value)
      if (normalized) {
        structuralFromProject.requestType = normalized
        remapped.push(`project.${update.fieldKey}->flow.requestType`)
      } else {
        invalid.push(update.fieldKey)
      }
      continue
    }
    if (update.fieldKey === 'platform') {
      const platform = normalizePlatform(update.value)
      if (platform) {
        structuralFromProject.platform = platform
        remapped.push('project.platform->flow.platform')
      } else {
        invalid.push(update.fieldKey)
      }
      continue
    }
    if (update.fieldKey === 'flowName' || update.fieldKey === 'name') {
      if (typeof update.value === 'string' && update.value.trim()) {
        structuralFromProject.name = update.value.trim()
        remapped.push(`project.${update.fieldKey}->flow.name`)
      }
      continue
    }
    if (FLOW_SCOPED_FIELD_KEYS.has(update.fieldKey)) {
      remapped.push(`project.${update.fieldKey}->pending.otherFacts`)
      const factValue =
        typeof update.value === 'string'
          ? update.value
          : JSON.stringify(update.value)
      if (pendingExtras.length === 0) {
        pendingExtras = [
          {
            provisionalKey: 'alias-flow-fields',
            name: null,
            sourceSystem: null,
            targetSystem: null,
            businessProblem: null,
            notes: null,
            platform: null,
            requestType: null,
            otherFacts: [{ label: update.fieldKey, value: factValue }],
          },
        ]
      } else {
        pendingExtras = pendingExtras.map((item, index) =>
          index === 0
            ? {
                ...item,
                otherFacts: [
                  ...item.otherFacts,
                  { label: update.fieldKey, value: factValue },
                ],
              }
            : item,
        )
      }
      continue
    }
    projectUpdates.push(update)
  }

  if (
    structuralFromProject.platform ||
    structuralFromProject.requestType ||
    structuralFromProject.name
  ) {
    if (pendingExtras.length === 0) {
      pendingExtras = [
        {
          provisionalKey: 'alias-structural',
          name: structuralFromProject.name ?? null,
          sourceSystem: null,
          targetSystem: null,
          businessProblem: null,
          notes: null,
          platform: structuralFromProject.platform ?? null,
          requestType: structuralFromProject.requestType ?? null,
          otherFacts: [],
        },
      ]
    } else {
      pendingExtras = pendingExtras.map((item, index) =>
        index === 0
          ? {
              ...item,
              name: item.name ?? structuralFromProject.name ?? null,
              platform: item.platform ?? structuralFromProject.platform ?? null,
              requestType:
                item.requestType ?? structuralFromProject.requestType ?? null,
            }
          : item,
      )
    }
  }

  const flowOperations = extraction.flowOperations.map((operation) => {
    let requestType = operation.requestType
    let platform = operation.platform
    let name = operation.name
    const fieldUpdates = []

    for (const update of operation.fieldUpdates) {
      if (
        update.fieldKey === 'requestType' ||
        update.fieldKey === 'flowRequestType'
      ) {
        const normalized = normalizeRequestType(update.value)
        if (normalized) {
          requestType = requestType ?? normalized
          remapped.push(`flow.field.${update.fieldKey}->operation.requestType`)
        } else {
          invalid.push(update.fieldKey)
        }
        continue
      }
      if (update.fieldKey === 'platform') {
        const normalized = normalizePlatform(update.value)
        if (normalized) {
          platform = platform ?? normalized
          remapped.push('flow.field.platform->operation.platform')
        } else {
          invalid.push(update.fieldKey)
        }
        continue
      }
      if (update.fieldKey === 'flowName' || update.fieldKey === 'name') {
        if (typeof update.value === 'string' && update.value.trim()) {
          name = name ?? update.value.trim()
          remapped.push(`flow.field.${update.fieldKey}->operation.name`)
        }
        continue
      }
      if (STRUCTURAL_FLOW_KEYS.has(update.fieldKey)) {
        remapped.push(`flow.field.${update.fieldKey}->skipped_structural`)
        continue
      }
      fieldUpdates.push(update)
    }

    return {
      ...operation,
      requestType,
      platform,
      name,
      fieldUpdates,
    }
  })

  // Also strip structural aliases from pending otherFacts.
  pendingExtras = pendingExtras.map((item) => {
    let requestType = item.requestType
    let platform = item.platform
    let name = item.name
    const otherFacts = []
    for (const fact of item.otherFacts) {
      const key = fact.label.trim()
      if (key === 'requestType' || key === 'flowRequestType') {
        requestType = requestType ?? normalizeRequestType(fact.value)
        remapped.push('pending.otherFacts.requestType->pending.requestType')
        continue
      }
      if (key === 'platform') {
        platform = platform ?? normalizePlatform(fact.value)
        remapped.push('pending.otherFacts.platform->pending.platform')
        continue
      }
      if (key === 'flowName' || key === 'name') {
        name = name ?? fact.value
        continue
      }
      if (STRUCTURAL_FLOW_KEYS.has(key)) continue
      otherFacts.push(fact)
    }
    return { ...item, requestType, platform, name, otherFacts }
  })

  return {
    extraction: {
      ...extraction,
      projectUpdates,
      flowOperations,
      pendingFlowDiscoveries: pendingExtras,
    },
    remapped,
    invalid,
  }
}

export function toBusinessApplyMessage(errors: string[]): string | null {
  if (errors.length === 0) return null
  // Do not push internal mapping/validation defects onto the requester.
  // Diagnostics remain in Observability / AI Debugger.
  const onlyUnknown = errors.every((item) => /unknown field/i.test(item))
  if (onlyUnknown) return null
  return null
}
