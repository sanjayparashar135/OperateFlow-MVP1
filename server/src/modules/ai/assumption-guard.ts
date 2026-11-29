import type { ExtractionResult, PendingFlowDiscovery } from './schemas.js'

export function mentionsPlatform(
  message: string,
  platform: 'OIC' | 'OMFT' | 'UNKNOWN',
): boolean {
  if (platform === 'UNKNOWN') {
    return mentionsUnknownChoice(message)
  }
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
  requestType: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN',
): boolean {
  if (requestType === 'UNKNOWN') {
    return mentionsUnknownChoice(message)
  }
  if (requestType === 'ENHANCEMENT') {
    return /\benhanc/i.test(message) || /\bupdat(e|ing)\s+(an\s+)?existing\b/i.test(message)
  }
  return /\bnew\b/i.test(message)
}

function mentionsUnknownChoice(message: string): boolean {
  return (
    /\b(don'?t know|do not know|not sure|unknown|not available|to be decided|not yet|skip( this)?|provide (it|that) later|tbd)\b/i.test(
      message,
    ) || /\bN\/A\b/i.test(message)
  )
}

/**
 * Prevents unsupported platform/request-type assumptions from becoming flows.
 * Demotes unconfirmed add_flow operations into pending discoveries.
 * Explicit UNKNOWN is allowed when the requester indicated uncertainty.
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

    // Allow add_flow when both are explicitly UNKNOWN (requester skipped both).
    if (
      operation.platform === 'UNKNOWN' &&
      operation.requestType === 'UNKNOWN' &&
      (operation.name || mentionsUnknownChoice(userMessage))
    ) {
      flowOperations.push({
        ...operation,
        name: operation.name ?? 'Integration requirement',
        platform: 'UNKNOWN',
        requestType: 'UNKNOWN',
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

  // Strip obsolete questionnaire fields if a model still emits them.
  const obsoleteProjectKeys = new Set([
    'functionalContact',
    'priority',
    'businessOwner',
    'technicalContact',
    'domainTeamContact',
    'businessPriorityDriver',
    'deadlineType',
    'dependencies',
    'projectRequestType',
    'valueStatement',
  ])

  const projectUpdates = extraction.projectUpdates
    .map((update) => {
      if (update.fieldKey === 'valueStatement') {
        return {
          ...update,
          fieldKey: 'expectedBusinessLogic',
        }
      }
      return update
    })
    .filter((update) => !obsoleteProjectKeys.has(update.fieldKey))

  return {
    ...extraction,
    projectUpdates,
    flowOperations,
    pendingFlowDiscoveries: cleanedPending,
  }
}
