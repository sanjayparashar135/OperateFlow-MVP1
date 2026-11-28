import type { ExtractionResult, PendingFlowDiscovery } from './schemas.js'

export function mentionsPlatform(
  message: string,
  platform: 'OIC' | 'OMFT',
): boolean {
  if (platform === 'OIC') {
    return /\bOIC\b/i.test(message) || /oracle\s+integration\s+cloud/i.test(message)
  }
  return (
    /\bOMFT\b/i.test(message) ||
    /managed\s+file\s+transfer/i.test(message) ||
    /\bMFT\b/i.test(message)
  )
}

export function mentionsRequestType(
  message: string,
  requestType: 'NEW' | 'ENHANCEMENT',
): boolean {
  if (requestType === 'ENHANCEMENT') {
    return /\benhanc/i.test(message) || /\bupdat(e|ing)\s+(an\s+)?existing\b/i.test(message)
  }
  return /\bnew\b/i.test(message)
}

/**
 * Prevents unsupported platform/request-type assumptions from becoming flows.
 * Demotes unconfirmed add_flow operations into pending discoveries.
 */
export function sanitizeExtractionAssumptions(
  userMessage: string,
  extraction: ExtractionResult,
): ExtractionResult {
  const pending: PendingFlowDiscovery[] = [...extraction.pendingFlowDiscoveries]
  const flowOperations: ExtractionResult['flowOperations'] = []

  for (const operation of extraction.flowOperations) {
    if (operation.operation !== 'add_flow') {
      flowOperations.push(operation)
      continue
    }

    const platformOk =
      operation.platform != null &&
      mentionsPlatform(userMessage, operation.platform)
    const requestTypeOk =
      operation.requestType != null &&
      mentionsRequestType(userMessage, operation.requestType)

    if (platformOk && requestTypeOk && operation.name) {
      flowOperations.push({
        ...operation,
        platform: operation.platform,
        requestType: operation.requestType,
      })
      continue
    }

    pending.push({
      provisionalKey:
        operation.flowKey?.trim() ||
        `pending-${(operation.name ?? 'flow').toLowerCase().replace(/\s+/g, '-') || 'integration'}`,
      name: operation.name,
      sourceSystem: null,
      targetSystem: null,
      businessProblem: null,
      notes: null,
      platform: platformOk ? operation.platform : null,
      requestType: requestTypeOk ? operation.requestType : null,
      otherFacts: operation.fieldUpdates.map((update) => ({
        label: update.fieldKey,
        value: Array.isArray(update.value)
          ? update.value.join(', ')
          : String(update.value),
      })),
    })
  }

  const cleanedPending = pending.map((item) => ({
    ...item,
    platform:
      item.platform == null || mentionsPlatform(userMessage, item.platform)
        ? item.platform
        : null,
    requestType:
      item.requestType == null ||
      mentionsRequestType(userMessage, item.requestType)
        ? item.requestType
        : null,
  }))

  // Never invent functional contact / priority / business owner from silence.
  const projectUpdates = extraction.projectUpdates.filter((update) => {
    if (update.fieldKey === 'functionalContact') {
      return mentionsFunctionalContact(userMessage, update.value)
    }
    if (update.fieldKey === 'priority') {
      return /\b(high|medium|low|critical|urgent)\b/i.test(userMessage)
    }
    if (update.fieldKey === 'businessOwner') {
      return /business owner|owner is/i.test(userMessage)
    }
    return true
  })

  return {
    ...extraction,
    projectUpdates,
    flowOperations,
    pendingFlowDiscoveries: cleanedPending,
  }
}

function mentionsFunctionalContact(message: string, value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) return false
  // Require an explicit contact cue — do not copy the signed-in requester name.
  if (
    !/functional contact|business contact|point of contact|contact is|contact:/i.test(
      message,
    ) &&
    !/@/.test(message)
  ) {
    return false
  }
  const namePart = value.split(',')[0]?.trim() ?? value.trim()
  if (namePart.length < 2) return false
  return message.toLowerCase().includes(namePart.toLowerCase().split(/\s+/)[0]!)
}
