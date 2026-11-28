import type { ExtractionResult } from './schemas.js'
import {
  sanitizeSystemName,
  SYSTEM_NAME_FIELD_KEYS,
} from './system-names.js'

/**
 * Deterministic post-extraction enrichment from natural language cues.
 * Does not invent platform, priority, or contacts.
 */
export function enrichExtractionFromUserMessage(
  userMessage: string,
  extraction: ExtractionResult,
): ExtractionResult {
  const message = userMessage.trim()
  if (!message) return sanitizeExtractionSystemFields(extraction)

  let next: ExtractionResult = {
    ...extraction,
    projectUpdates: [...extraction.projectUpdates],
    flowOperations: extraction.flowOperations.map((operation) => ({
      ...operation,
      fieldUpdates: [...operation.fieldUpdates],
    })),
    pendingFlowDiscoveries: extraction.pendingFlowDiscoveries.map((item) => ({
      ...item,
      otherFacts: [...item.otherFacts],
    })),
  }

  const schedule = detectSchedule(message)
  if (schedule) {
    next = appendFlowOrPendingFact(next, 'triggerMechanism', schedule)
  }

  const systems = detectSourceTarget(message)
  if (systems) {
    next = ensurePendingSystems(next, systems.source, systems.target)
  }

  if (
    /confirm acceptance criteria/i.test(message) ||
    /^confirm$/i.test(message.trim()) ||
    /these look right/i.test(message) ||
    /^(looks?\s+good|perfect|all\s+good|that'?s\s+correct|yes(?:[,.]?\s+that'?s\s+right)?)[.!]*$/i.test(
      message,
    )
  ) {
    next = appendFlowOrPendingFact(
      next,
      'acceptanceCriteriaConfirmation',
      'confirmed',
    )
  }

  if (/new and updated/i.test(message)) {
    next = appendFlowOrPendingFact(
      next,
      'syncScope',
      'new and updated records',
    )
  }

  const priority = detectPriority(message)
  if (priority) {
    const hasPriority = next.projectUpdates.some(
      (item) => item.fieldKey === 'priority',
    )
    if (!hasPriority) {
      next = {
        ...next,
        projectUpdates: [
          ...next.projectUpdates,
          {
            fieldKey: 'priority',
            value: priority,
            confidence: 'high',
            explicitCorrection: false,
          },
        ],
      }
    }
  }

  next = sanitizeExtractionSystemFields(next)
  if (/new and updated/i.test(message)) {
    next = ensureNewAndUpdatedInAcceptanceCriteria(next)
  }
  return next
}

function ensureNewAndUpdatedInAcceptanceCriteria(
  extraction: ExtractionResult,
): ExtractionResult {
  return {
    ...extraction,
    flowOperations: extraction.flowOperations.map((operation) => ({
      ...operation,
      fieldUpdates: operation.fieldUpdates.map((update) => {
        if (
          update.fieldKey === 'acceptanceCriteria' &&
          typeof update.value === 'string' &&
          !/new and updated/i.test(update.value)
        ) {
          return {
            ...update,
            value: update.value.replace(
              /^(Records|Asset records|Successful synchronization of asset records)/i,
              'New and updated records',
            ),
          }
        }
        if (
          update.fieldKey === 'integrationLogic' &&
          typeof update.value === 'string' &&
          !/new and updated/i.test(update.value)
        ) {
          return {
            ...update,
            value: /synchron/i.test(update.value)
              ? update.value.replace(
                  /synchroniz(?:e|es|ation)/i,
                  'synchronizes new and updated records',
                )
              : `Synchronize new and updated records. ${update.value}`,
          }
        }
        return update
      }),
    })),
  }
}

export function sanitizeExtractionSystemFields(
  extraction: ExtractionResult,
): ExtractionResult {
  return {
    ...extraction,
    flowOperations: extraction.flowOperations.map((operation) => ({
      ...operation,
      fieldUpdates: operation.fieldUpdates.map((update) => {
        if (
          SYSTEM_NAME_FIELD_KEYS.has(update.fieldKey) &&
          typeof update.value === 'string'
        ) {
          return { ...update, value: sanitizeSystemName(update.value) }
        }
        return update
      }),
    })),
    pendingFlowDiscoveries: extraction.pendingFlowDiscoveries.map((item) => ({
      ...item,
      sourceSystem: item.sourceSystem
        ? sanitizeSystemName(item.sourceSystem)
        : null,
      targetSystem: item.targetSystem
        ? sanitizeSystemName(item.targetSystem)
        : null,
      otherFacts: item.otherFacts.map((fact) =>
        SYSTEM_NAME_FIELD_KEYS.has(fact.label) ||
        /^(source|target)system$/i.test(fact.label.replace(/\s+/g, ''))
          ? { ...fact, value: sanitizeSystemName(fact.value) }
          : fact,
      ),
    })),
  }
}

function detectPriority(message: string): 'High' | 'Medium' | 'Low' | null {
  if (/high[- ]?priority|\bpriority\s*(is|:)?\s*high\b/i.test(message)) {
    return 'High'
  }
  if (/medium[- ]?priority|\bpriority\s*(is|:)?\s*medium\b/i.test(message)) {
    return 'Medium'
  }
  if (/low[- ]?priority|\bpriority\s*(is|:)?\s*low\b/i.test(message)) {
    return 'Low'
  }
  return null
}

function detectSchedule(message: string): string | null {
  if (
    /every\s+night/i.test(message) ||
    /nightly/i.test(message) ||
    /daily/i.test(message) ||
    /\b11\s*(pm|p\.m\.)\b/i.test(message) ||
    /on a schedule/i.test(message) ||
    /scheduled/i.test(message)
  ) {
    const time = message.match(
      /\b(\d{1,2}\s*(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.))\b/i,
    )
    if (/every\s+night/i.test(message) || /nightly/i.test(message)) {
      return time
        ? `Scheduled nightly at ${time[1]!.replace(/\s+/g, ' ')}`
        : 'Scheduled nightly'
    }
    if (/daily/i.test(message)) {
      return time
        ? `Scheduled daily at ${time[1]!.replace(/\s+/g, ' ')}`
        : 'Scheduled daily'
    }
    if (time) return `Scheduled at ${time[1]!.replace(/\s+/g, ' ')}`
    return 'Scheduled'
  }
  if (/on demand|manual(ly)?/i.test(message)) {
    return 'On-demand / Manual Trigger'
  }
  if (/whenever a record changes|event[- ]driven|real[- ]?time/i.test(message)) {
    return 'Event-driven'
  }
  return null
}

function detectSourceTarget(
  message: string,
): { source: string; target: string } | null {
  // Prefer "from X to Y" and stop before schedule/priority narrative.
  const fromTo = message.match(
    /\bfrom\s+([A-Za-z0-9][\w.&/-]*(?:\s+[A-Za-z0-9][\w.&/-]*){0,3}?)\s+to\s+([A-Za-z0-9][\w.&/-]*(?:\s+[A-Za-z0-9][\w.&/-]*){0,3}?)(?=\s+(?:every|nightly|daily|on\s|high|medium|low|so\s|which|using|,|\.|$))/i,
  )
  if (fromTo) {
    return {
      source: sanitizeSystemName(fromTo[1]!),
      target: sanitizeSystemName(fromTo[2]!),
    }
  }
  const explicit = message.match(
    /source\s+is\s+([^.;\n]+?)\s+and\s+target\s+is\s+([^.;\n]+)/i,
  )
  if (explicit) {
    return {
      source: sanitizeSystemName(explicit[1]!),
      target: sanitizeSystemName(explicit[2]!),
    }
  }
  return null
}

function appendFlowOrPendingFact(
  extraction: ExtractionResult,
  fieldKey: string,
  value: string,
): ExtractionResult {
  const alreadyInFlow = extraction.flowOperations.some((operation) =>
    operation.fieldUpdates.some((update) => update.fieldKey === fieldKey),
  )
  if (alreadyInFlow) return extraction

  if (extraction.flowOperations.length > 0) {
    const target =
      extraction.flowOperations.find((item) => item.operation === 'update_flow') ??
      extraction.flowOperations[0]!
    return {
      ...extraction,
      flowOperations: extraction.flowOperations.map((operation) =>
        operation === target
          ? {
              ...operation,
              fieldUpdates: [
                ...operation.fieldUpdates,
                {
                  fieldKey,
                  value,
                  confidence: 'high' as const,
                  explicitCorrection: false,
                },
              ],
            }
          : operation,
      ),
    }
  }

  if (extraction.pendingFlowDiscoveries.length > 0) {
    const first = extraction.pendingFlowDiscoveries[0]!
    if (first.otherFacts.some((fact) => fact.label === fieldKey)) {
      return extraction
    }
    return {
      ...extraction,
      pendingFlowDiscoveries: extraction.pendingFlowDiscoveries.map(
        (item, index) =>
          index === 0
            ? {
                ...item,
                otherFacts: [...item.otherFacts, { label: fieldKey, value }],
              }
            : item,
      ),
    }
  }

  return {
    ...extraction,
    pendingFlowDiscoveries: [
      {
        provisionalKey: 'enrichment-facts',
        name: null,
        sourceSystem: null,
        targetSystem: null,
        businessProblem: null,
        notes: null,
        platform: null,
        requestType: null,
        otherFacts: [{ label: fieldKey, value }],
      },
    ],
  }
}

function ensurePendingSystems(
  extraction: ExtractionResult,
  source: string,
  target: string,
): ExtractionResult {
  const cleanSource = sanitizeSystemName(source)
  const cleanTarget = sanitizeSystemName(target)
  if (extraction.pendingFlowDiscoveries.length === 0) {
    const hasFlowSystems = extraction.flowOperations.some((operation) =>
      operation.fieldUpdates.some(
        (update) =>
          update.fieldKey === 'providerSystems' ||
          update.fieldKey === 'sourceConnectionDetails',
      ),
    )
    if (hasFlowSystems) {
      return {
        ...extraction,
        flowOperations: extraction.flowOperations.map((operation) => ({
          ...operation,
          fieldUpdates: operation.fieldUpdates.map((update) => {
            if (
              update.fieldKey === 'providerSystems' &&
              typeof update.value === 'string'
            ) {
              return { ...update, value: sanitizeSystemName(update.value) || cleanSource }
            }
            if (
              update.fieldKey === 'consumerSystems' &&
              typeof update.value === 'string'
            ) {
              return { ...update, value: sanitizeSystemName(update.value) || cleanTarget }
            }
            return update
          }),
        })),
      }
    }
    return {
      ...extraction,
      pendingFlowDiscoveries: [
        {
          provisionalKey: 'enrichment-systems',
          name: null,
          sourceSystem: cleanSource,
          targetSystem: cleanTarget,
          businessProblem: null,
          notes: null,
          platform: null,
          requestType: null,
          otherFacts: [],
        },
      ],
    }
  }

  return {
    ...extraction,
    pendingFlowDiscoveries: extraction.pendingFlowDiscoveries.map(
      (item, index) =>
        index === 0
          ? {
              ...item,
              sourceSystem: sanitizeSystemName(item.sourceSystem ?? cleanSource),
              targetSystem: sanitizeSystemName(item.targetSystem ?? cleanTarget),
            }
          : item,
    ),
  }
}
