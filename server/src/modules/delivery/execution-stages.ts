import type { FlowExecutionStage } from '../../generated/prisma/client.js'

export type DeveloperExecutionAction =
  | 'startDevelopment'
  | 'startUnitTesting'
  | 'returnToDevelopment'
  | 'completeDevelopment'
  | 'reportBlocker'

export type OpsExecutionAction =
  | 'startSit'
  | 'completeSit'
  | 'startUat'
  | 'completeUat'
  | 'confirmProductionDeployed'
  | 'completeDelivery'
  | 'requestAssistance'

/** Ordered stage progression for rank comparisons. */
export const FLOW_EXECUTION_STAGE_ORDER: FlowExecutionStage[] = [
  'ASSIGNED_FOR_DELIVERY',
  'DEVELOPMENT_IN_PROGRESS',
  'UNIT_TESTING_IN_PROGRESS',
  'DEVELOPMENT_COMPLETE',
  'READY_FOR_SIT',
  'SIT_IN_PROGRESS',
  'SIT_COMPLETE',
  'UAT_IN_PROGRESS',
  'UAT_COMPLETE',
  'PRODUCTION_DEPLOYED',
  'DELIVERY_COMPLETE',
]

const DEVELOPER_TRANSITIONS: Partial<
  Record<FlowExecutionStage, Partial<Record<DeveloperExecutionAction, FlowExecutionStage>>>
> = {
  ASSIGNED_FOR_DELIVERY: {
    startDevelopment: 'DEVELOPMENT_IN_PROGRESS',
  },
  DEVELOPMENT_IN_PROGRESS: {
    startUnitTesting: 'UNIT_TESTING_IN_PROGRESS',
  },
  UNIT_TESTING_IN_PROGRESS: {
    returnToDevelopment: 'DEVELOPMENT_IN_PROGRESS',
    completeDevelopment: 'DEVELOPMENT_COMPLETE',
  },
}

const OPS_TRANSITIONS: Partial<
  Record<FlowExecutionStage, Partial<Record<OpsExecutionAction, FlowExecutionStage>>>
> = {
  READY_FOR_SIT: {
    startSit: 'SIT_IN_PROGRESS',
  },
  SIT_IN_PROGRESS: {
    completeSit: 'SIT_COMPLETE',
  },
  SIT_COMPLETE: {
    startUat: 'UAT_IN_PROGRESS',
  },
  UAT_IN_PROGRESS: {
    completeUat: 'UAT_COMPLETE',
  },
  UAT_COMPLETE: {
    confirmProductionDeployed: 'PRODUCTION_DEPLOYED',
  },
  PRODUCTION_DEPLOYED: {
    completeDelivery: 'DELIVERY_COMPLETE',
  },
}

/** Stages where a developer may report a blocker (without changing stage). */
const DEVELOPER_BLOCKER_STAGES: FlowExecutionStage[] = [
  'DEVELOPMENT_IN_PROGRESS',
  'UNIT_TESTING_IN_PROGRESS',
]

/** Stages where ops may request developer assistance. */
const OPS_ASSISTANCE_STAGES: FlowExecutionStage[] = [
  'READY_FOR_SIT',
  'SIT_IN_PROGRESS',
  'SIT_COMPLETE',
  'UAT_IN_PROGRESS',
  'UAT_COMPLETE',
  'PRODUCTION_DEPLOYED',
]

export function stageRank(stage: FlowExecutionStage): number {
  return FLOW_EXECUTION_STAGE_ORDER.indexOf(stage)
}

export function isDeveloperOwnedStage(stage: FlowExecutionStage): boolean {
  return (
    stage === 'ASSIGNED_FOR_DELIVERY' ||
    stage === 'DEVELOPMENT_IN_PROGRESS' ||
    stage === 'UNIT_TESTING_IN_PROGRESS' ||
    stage === 'DEVELOPMENT_COMPLETE'
  )
}

export function isOpsOwnedStage(stage: FlowExecutionStage): boolean {
  return !isDeveloperOwnedStage(stage) || stage === 'DEVELOPMENT_COMPLETE'
}

/** Forward/completion action for a developer-owned stage (UI primary). */
export function expectedDeveloperPrimaryAction(
  stage: FlowExecutionStage,
): Exclude<DeveloperExecutionAction, 'reportBlocker' | 'returnToDevelopment'> | null {
  switch (stage) {
    case 'ASSIGNED_FOR_DELIVERY':
      return 'startDevelopment'
    case 'DEVELOPMENT_IN_PROGRESS':
      return 'startUnitTesting'
    case 'UNIT_TESTING_IN_PROGRESS':
      return 'completeDevelopment'
    default:
      return null
  }
}

/** Backward / secondary developer actions for a stage. */
export function expectedDeveloperSecondaryActions(
  stage: FlowExecutionStage,
): DeveloperExecutionAction[] {
  switch (stage) {
    case 'DEVELOPMENT_IN_PROGRESS':
      return ['reportBlocker']
    case 'UNIT_TESTING_IN_PROGRESS':
      return ['returnToDevelopment', 'reportBlocker']
    default:
      return []
  }
}

export function expectedOpsPrimaryAction(
  stage: FlowExecutionStage,
): Exclude<OpsExecutionAction, 'requestAssistance'> | null {
  switch (stage) {
    case 'READY_FOR_SIT':
      return 'startSit'
    case 'SIT_IN_PROGRESS':
      return 'completeSit'
    case 'SIT_COMPLETE':
      return 'startUat'
    case 'UAT_IN_PROGRESS':
      return 'completeUat'
    case 'UAT_COMPLETE':
      return 'confirmProductionDeployed'
    case 'PRODUCTION_DEPLOYED':
      return 'completeDelivery'
    default:
      return null
  }
}

/**
 * Executable developer actions for the current stage.
 * Forward/completion actions are listed before backward/secondary actions.
 */
export function allowedDeveloperActions(
  stage: FlowExecutionStage,
  isBlocked: boolean,
): DeveloperExecutionAction[] {
  if (isBlocked) return []

  const actions: DeveloperExecutionAction[] = []
  const primary = expectedDeveloperPrimaryAction(stage)
  if (primary && DEVELOPER_TRANSITIONS[stage]?.[primary]) {
    actions.push(primary)
  }
  for (const secondary of expectedDeveloperSecondaryActions(stage)) {
    if (secondary === 'reportBlocker') {
      if (DEVELOPER_BLOCKER_STAGES.includes(stage)) actions.push(secondary)
      continue
    }
    if (DEVELOPER_TRANSITIONS[stage]?.[secondary]) {
      actions.push(secondary)
    }
  }
  return actions
}

export function allowedOpsActions(
  stage: FlowExecutionStage,
  isBlocked: boolean,
): OpsExecutionAction[] {
  if (isBlocked) return []

  const actions: OpsExecutionAction[] = []
  const primary = expectedOpsPrimaryAction(stage)
  if (primary && OPS_TRANSITIONS[stage]?.[primary]) {
    actions.push(primary)
  }
  if (OPS_ASSISTANCE_STAGES.includes(stage)) {
    actions.push('requestAssistance')
  }
  return actions
}

/** Human-readable reason when forward actions are unavailable due to a blocker. */
export function blockedActionReason(
  stage: FlowExecutionStage,
  isBlocked: boolean,
): string | null {
  if (!isBlocked) return null
  if (
    stage === 'DEVELOPMENT_IN_PROGRESS' ||
    stage === 'UNIT_TESTING_IN_PROGRESS'
  ) {
    return 'Resolve the open technical escalation before continuing this stage.'
  }
  if (isOpsOwnedStage(stage) || stage === 'READY_FOR_SIT') {
    return 'Resolve the open technical assistance request before continuing this stage.'
  }
  return 'An unresolved technical escalation is blocking this stage.'
}

export function nextStageForDeveloperAction(
  stage: FlowExecutionStage,
  action: DeveloperExecutionAction,
): FlowExecutionStage | null {
  if (action === 'reportBlocker') return null
  return DEVELOPER_TRANSITIONS[stage]?.[action] ?? null
}

export function nextStageForOpsAction(
  stage: FlowExecutionStage,
  action: OpsExecutionAction,
): FlowExecutionStage | null {
  if (action === 'requestAssistance') return null
  return OPS_TRANSITIONS[stage]?.[action] ?? null
}

export function assertDeveloperTransition(
  stage: FlowExecutionStage,
  action: Exclude<DeveloperExecutionAction, 'reportBlocker'>,
): FlowExecutionStage {
  const next = nextStageForDeveloperAction(stage, action)
  if (!next) {
    throw Object.assign(
      new Error(`Developer action ${action} is not allowed from stage ${stage}`),
      { statusCode: 409, code: 'INVALID_STAGE_TRANSITION' },
    )
  }
  return next
}

export function assertOpsTransition(
  stage: FlowExecutionStage,
  action: Exclude<OpsExecutionAction, 'requestAssistance'>,
): FlowExecutionStage {
  const next = nextStageForOpsAction(stage, action)
  if (!next) {
    throw Object.assign(
      new Error(`Operations action ${action} is not allowed from stage ${stage}`),
      { statusCode: 409, code: 'INVALID_STAGE_TRANSITION' },
    )
  }
  return next
}

/** After development complete, auto-handover lands at READY_FOR_SIT. */
export const POST_HANDOVER_STAGE: FlowExecutionStage = 'READY_FOR_SIT'

export function canReportDeveloperBlocker(stage: FlowExecutionStage): boolean {
  return DEVELOPER_BLOCKER_STAGES.includes(stage)
}

export function canRequestOpsAssistance(stage: FlowExecutionStage): boolean {
  return OPS_ASSISTANCE_STAGES.includes(stage)
}
