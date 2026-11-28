import type { Prisma } from '../../generated/prisma/client.js'
import { getTemplateFieldDefinitions } from '../intake/template-fields.js'
import type { PendingFlowDiscovery } from './schemas.js'
import { pendingFlowDiscoverySchema } from './schemas.js'
import { sanitizeSystemName, SYSTEM_NAME_FIELD_KEYS } from './system-names.js'

const KNOWN_FLOW_FIELD_KEYS = new Set(
  getTemplateFieldDefinitions()
    .filter((field) => field.scope === 'FLOW' && !field.systemManaged)
    .map((field) => field.fieldKey),
)

const PENDING_ALIAS_TO_FIELD: Record<string, string> = {
  sourcesystem: 'sourceSystem',
  targetsystem: 'targetSystem',
  businessproblem: 'businessProblem',
  source: 'sourceSystem',
  target: 'targetSystem',
  destination: 'targetSystem',
}

const PENDING_META_KEY = 'pendingFlowDiscoveries'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

export function parsePendingFlowDiscoveries(
  value: unknown,
): PendingFlowDiscovery[] {
  if (!Array.isArray(value)) return []
  const parsed: PendingFlowDiscovery[] = []
  for (const item of value) {
    const result = pendingFlowDiscoverySchema.safeParse(item)
    if (result.success) parsed.push(result.data)
  }
  return parsed
}

/**
 * Reads the latest pending flow discoveries from conversation message metadata.
 * Callers should pass messages newest-first (as loaded for AI context).
 */
export function loadPendingFlowDiscoveries(
  messages: Array<{ metadata: unknown }>,
): PendingFlowDiscovery[] {
  for (const message of messages) {
    const meta = asRecord(message.metadata)
    if (PENDING_META_KEY in meta) {
      return parsePendingFlowDiscoveries(meta[PENDING_META_KEY])
    }
  }
  return []
}

export function mergePendingFlowDiscoveries(
  existing: PendingFlowDiscovery[],
  incoming: PendingFlowDiscovery[],
): PendingFlowDiscovery[] {
  const byKey = new Map<string, PendingFlowDiscovery>()

  for (const item of existing) {
    byKey.set(normalizeKey(item), item)
  }

  for (const item of incoming) {
    let key = normalizeKey(item)
    let prior = byKey.get(key)

    // Single-flow conversations often emit a new provisionalKey when the
    // requester later confirms platform/request type. Coalesce into the
    // sole existing pending discovery so source/target are not stranded.
    if (!prior && byKey.size === 1) {
      const onlyKey = [...byKey.keys()][0]!
      const only = byKey.get(onlyKey)!
      const incomingLooksLikeConfirmation =
        Boolean(item.platform || item.requestType) &&
        !item.sourceSystem &&
        !item.targetSystem &&
        (!item.name ||
          !only.name ||
          item.name.trim().toLowerCase() === only.name.trim().toLowerCase())
      const onlyNeedsIdentity = !only.platform || !only.requestType
      if (incomingLooksLikeConfirmation && onlyNeedsIdentity) {
        prior = only
        key = onlyKey
      }
    }

    if (!prior) {
      byKey.set(key, item)
      continue
    }
    byKey.set(key, {
      provisionalKey: prior.provisionalKey || item.provisionalKey,
      name: coalesceText(item.name, prior.name),
      sourceSystem: coalesceText(item.sourceSystem, prior.sourceSystem),
      targetSystem: coalesceText(item.targetSystem, prior.targetSystem),
      businessProblem: coalesceText(item.businessProblem, prior.businessProblem),
      notes: coalesceText(item.notes, prior.notes),
      platform: item.platform ?? prior.platform,
      requestType: item.requestType ?? prior.requestType,
      otherFacts: mergeOtherFacts(prior.otherFacts, item.otherFacts),
    })
  }

  return [...byKey.values()]
}

function normalizeKey(item: PendingFlowDiscovery): string {
  if (item.provisionalKey.trim()) return item.provisionalKey.trim().toLowerCase()
  if (item.name?.trim()) return `name:${item.name.trim().toLowerCase()}`
  const endpoints = [item.sourceSystem, item.targetSystem]
    .filter(Boolean)
    .join('→')
    .toLowerCase()
  if (endpoints) return `endpoints:${endpoints}`
  return `anon-${JSON.stringify(item).slice(0, 40)}`
}

function coalesceText(
  next: string | null,
  prior: string | null,
): string | null {
  const n = next?.trim()
  if (n) return n
  const p = prior?.trim()
  return p || null
}

function mergeOtherFacts(
  prior: PendingFlowDiscovery['otherFacts'],
  incoming: PendingFlowDiscovery['otherFacts'],
): PendingFlowDiscovery['otherFacts'] {
  const map = new Map<string, string>()
  for (const fact of prior) {
    map.set(fact.label.trim().toLowerCase(), fact.value)
  }
  for (const fact of incoming) {
    map.set(fact.label.trim().toLowerCase(), fact.value)
  }
  return [...map.entries()].map(([label, value]) => ({ label, value }))
}

/**
 * Maps pending discovery facts onto platform-specific flow field updates
 * once platform and requestType are confirmed.
 */
export function materializePendingToFieldUpdates(
  pending: PendingFlowDiscovery,
): Array<{
  fieldKey: string
  value: string
  confidence: 'high' | 'medium' | 'low'
  explicitCorrection: boolean
}> {
  const updates: Array<{
    fieldKey: string
    value: string
    confidence: 'high' | 'medium' | 'low'
    explicitCorrection: boolean
  }> = []

  const push = (fieldKey: string, value: string | null) => {
    if (!value?.trim()) return
    const cleaned = SYSTEM_NAME_FIELD_KEYS.has(fieldKey)
      ? sanitizeSystemName(value)
      : value.trim()
    if (!cleaned) return
    updates.push({
      fieldKey,
      value: cleaned,
      confidence: 'high',
      explicitCorrection: false,
    })
  }

  // Fold alias otherFacts back into pending-shaped values before mapping.
  let sourceSystem = pending.sourceSystem
  let targetSystem = pending.targetSystem
  let businessProblem = pending.businessProblem
  let notes = pending.notes
  let syncScope: string | null = null
  const leftoverFacts: PendingFlowDiscovery['otherFacts'] = []

  for (const fact of pending.otherFacts) {
    const raw = fact.label.trim()
    const alias = PENDING_ALIAS_TO_FIELD[raw.toLowerCase()]
    if (alias === 'sourceSystem' && !sourceSystem) sourceSystem = fact.value
    else if (alias === 'targetSystem' && !targetSystem) targetSystem = fact.value
    else if (alias === 'businessProblem' && !businessProblem) {
      businessProblem = fact.value
    } else if (raw === 'syncScope') {
      syncScope = fact.value
    } else if (KNOWN_FLOW_FIELD_KEYS.has(raw)) {
      leftoverFacts.push(fact)
    }
    // Drop unknown labels so they cannot poison flow value patches.
  }

  if (pending.platform === 'OIC' && pending.requestType === 'NEW') {
    push('providerSystems', sourceSystem)
    push('consumerSystems', targetSystem)
    push('businessProcessContext', businessProblem)
    push('notes', notes)
    if (!updates.some((item) => item.fieldKey === 'integrationLogic')) {
      push(
        'integrationLogic',
        proposeIntegrationLogic({
          sourceSystem,
          targetSystem,
          businessProblem,
          syncScope,
        }),
      )
    }
    if (!updates.some((item) => item.fieldKey === 'acceptanceCriteria')) {
      const proposed = proposeAcceptanceCriteria({
        sourceSystem,
        targetSystem,
        businessProblem,
        syncScope,
      })
      push('acceptanceCriteria', proposed)
    }
  } else if (pending.platform === 'OMFT' && pending.requestType === 'NEW') {
    push('sourceConnectionDetails', sourceSystem)
    push('targetConnectionDetails', targetSystem)
    push('notes', combineNotes(businessProblem, notes))
    if (!updates.some((item) => item.fieldKey === 'acceptanceCriteria')) {
      push(
        'acceptanceCriteria',
        proposeAcceptanceCriteria({
          sourceSystem,
          targetSystem,
          businessProblem,
          syncScope,
        }),
      )
    }
  } else if (pending.platform === 'OIC' && pending.requestType === 'ENHANCEMENT') {
    push('changeDescription', businessProblem ?? notes)
    push('notes', notes)
  } else if (pending.platform === 'OMFT' && pending.requestType === 'ENHANCEMENT') {
    push('updateDescription', businessProblem ?? notes)
    push('notes', notes)
  } else {
    push('notes', combineNotes(businessProblem, notes))
  }

  for (const fact of leftoverFacts) {
    if (fact.value.trim() && KNOWN_FLOW_FIELD_KEYS.has(fact.label.trim())) {
      push(fact.label.trim(), fact.value)
    }
  }

  return updates
}

function proposeIntegrationLogic(input: {
  sourceSystem: string | null
  targetSystem: string | null
  businessProblem: string | null
  syncScope?: string | null
}): string | null {
  const source = input.sourceSystem?.trim()
  const target = input.targetSystem?.trim()
  if (!source || !target) return null
  const problem = input.businessProblem?.trim()
  const scope = /new and updated/i.test(input.syncScope ?? '')
    ? 'new and updated records'
    : 'information'
  if (problem) {
    return `Synchronize ${scope} from ${source} to ${target} so the business no longer relies on the manual process (${problem}).`
  }
  return `Synchronize ${scope} from ${source} to ${target} so receiving teams have accurate, up-to-date records.`
}

function proposeAcceptanceCriteria(input: {
  sourceSystem: string | null
  targetSystem: string | null
  businessProblem: string | null
  syncScope?: string | null
}): string | null {
  const source = input.sourceSystem?.trim()
  const target = input.targetSystem?.trim()
  if (!source || !target) return null
  const problem = input.businessProblem?.trim()
  const syncScope = input.syncScope?.trim()
  const recordPhrase = /new and updated/i.test(syncScope ?? '')
    ? 'New and updated records'
    : 'Records'
  const lines = [
    `${recordPhrase} from ${source} are synchronized to ${target} according to the agreed schedule.`,
    `Business users can rely on ${target} without the existing manual synchronization process.`,
  ]
  if (problem) {
    lines.push(
      `The business issue (${problem}) is addressed by the automated sync.`,
    )
  }
  return lines.join('\n')
}

function combineNotes(
  businessProblem: string | null,
  notes: string | null,
): string | null {
  const parts = [businessProblem, notes].filter(
    (part): part is string => Boolean(part?.trim()),
  )
  if (parts.length === 0) return null
  return parts.join('\n')
}

export function pendingMetadata(
  pending: PendingFlowDiscovery[],
): Prisma.InputJsonValue {
  return { [PENDING_META_KEY]: pending } as Prisma.InputJsonValue
}

export function isPendingReadyToMaterialize(
  pending: PendingFlowDiscovery,
): pending is PendingFlowDiscovery & {
  platform: 'OIC' | 'OMFT'
  requestType: 'NEW' | 'ENHANCEMENT'
} {
  return Boolean(pending.platform && pending.requestType)
}
