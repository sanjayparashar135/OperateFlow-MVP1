import type { Prisma } from '../../generated/prisma/client.js'
import type {
  FlowExecutionStage,
  IntakeRequestStatus,
  RequestHistoryEventType,
} from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import type { AuthUser } from '../auth/permissions.js'
import { recordRequestHistory } from '../lifecycle/history.js'
import {
  formatDecisionComment,
  syncStagingStatusesForRequest,
} from '../lifecycle/staging-sync.js'
import {
  deriveRequestStatusFromExecutionStages,
  flowExecutionStageLabel,
} from '../lifecycle/status.js'
import {
  assertDeveloperTransition,
  assertOpsTransition,
  POST_HANDOVER_STAGE,
  type DeveloperExecutionAction,
  type OpsExecutionAction,
} from './execution-stages.js'
import { formatDateOnly, toDateOnly } from './working-calendar.js'

type Db = PrismaClient | Prisma.TransactionClient

function httpError(
  message: string,
  statusCode: number,
  code: string,
): Error {
  return Object.assign(new Error(message), { statusCode, code })
}

async function findOperationsLeadUserId(prisma: Db): Promise<string | null> {
  const ops = await prisma.user.findFirst({
    where: { role: 'OPERATIONS_LEAD', isActive: true },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  })
  return ops?.id ?? null
}

export async function ensureExecutionCycleOnAssignment(
  prisma: Db,
  input: {
    requestId: string
    flowId: string
    deliveryPlanId: string
    developerResourceId: string
    isDemoResetEligible?: boolean
    startedAt?: Date
  },
) {
  const existing = await prisma.deliveryExecutionCycle.findFirst({
    where: {
      deliveryPlanId: input.deliveryPlanId,
      status: 'ACTIVE',
    },
  })
  if (existing) return existing

  const maxCycle = await prisma.deliveryExecutionCycle.aggregate({
    where: { flowId: input.flowId },
    _max: { cycleNumber: true },
  })
  const cycleNumber = (maxCycle._max.cycleNumber ?? 0) + 1

  return prisma.deliveryExecutionCycle.create({
    data: {
      requestId: input.requestId,
      flowId: input.flowId,
      deliveryPlanId: input.deliveryPlanId,
      cycleNumber,
      status: 'ACTIVE',
      stage: 'ASSIGNED_FOR_DELIVERY',
      version: 1,
      developerResourceId: input.developerResourceId,
      isDemoResetEligible: input.isDemoResetEligible === true,
      startedAt: input.startedAt ?? new Date(),
    },
  })
}

async function loadActiveCycleOrThrow(prisma: Db, cycleId: string) {
  const cycle = await prisma.deliveryExecutionCycle.findUnique({
    where: { id: cycleId },
    include: {
      deliveryPlan: {
        include: {
          allocation: true,
          flow: { select: { id: true, flowKey: true, name: true } },
          request: {
            select: {
              id: true,
              publicId: true,
              status: true,
              projectValues: true,
            },
          },
        },
      },
      escalations: {
        where: { isActive: true },
        select: { id: true, status: true },
      },
    },
  })
  if (!cycle) {
    throw httpError('Execution cycle not found', 404, 'NOT_FOUND')
  }
  if (cycle.status !== 'ACTIVE') {
    throw httpError(
      'Execution cycle is no longer active',
      409,
      'STALE_CYCLE',
    )
  }
  return cycle
}

async function assertNoActiveEscalation(prisma: Db, cycleId: string) {
  const open = await prisma.deliveryEscalation.findFirst({
    where: {
      executionCycleId: cycleId,
      isActive: true,
      status: { not: 'RESOLVED' },
    },
    select: { id: true },
  })
  if (open) {
    throw httpError(
      'Cannot advance stage while an unresolved escalation is active',
      409,
      'ACTIVE_ESCALATION',
    )
  }
}

async function applyOptimisticLock(
  prisma: Db,
  cycleId: string,
  expectedVersion: number,
  data: {
    stage?: FlowExecutionStage
    status?: 'ACTIVE' | 'COMPLETED' | 'RESET'
    operationsOwnerId?: string | null
    developmentCompletedAt?: Date | null
    handedOverAt?: Date | null
    productionDeployedAt?: Date | null
    deliveryCompletedAt?: Date | null
    completedAt?: Date | null
    completionNotes?: string | null
    isBlocked?: boolean
    interruptedStage?: FlowExecutionStage | null
  },
) {
  const result = await prisma.deliveryExecutionCycle.updateMany({
    where: { id: cycleId, version: expectedVersion, status: 'ACTIVE' },
    data: {
      ...data,
      version: expectedVersion + 1,
    },
  })
  if (result.count !== 1) {
    throw httpError(
      'Execution cycle was updated concurrently. Refresh and retry.',
      409,
      'VERSION_CONFLICT',
    )
  }
}

async function rollUpAndSync(
  prisma: Db,
  input: {
    requestId: string
    flowId: string
    actor: AuthUser
    previousRequestStatus: IntakeRequestStatus
    commentHeadline: string
    commentReason?: string | null
    at: Date
    closeJiraForFlow?: boolean
  },
) {
  const cycles = await prisma.deliveryExecutionCycle.findMany({
    where: { requestId: input.requestId, status: 'ACTIVE' },
    select: { flowId: true, stage: true, isBlocked: true },
  })
  // Also include just-completed cycle for this flow when marking complete.
  const completedThisFlow = await prisma.deliveryExecutionCycle.findFirst({
    where: {
      requestId: input.requestId,
      flowId: input.flowId,
      status: 'COMPLETED',
    },
    orderBy: { completedAt: 'desc' },
    select: { flowId: true, stage: true, isBlocked: true },
  })

  const stages: FlowExecutionStage[] = cycles.map((c) => c.stage)
  if (
    completedThisFlow &&
    !cycles.some((c) => c.flowId === input.flowId)
  ) {
    stages.push(completedThisFlow.stage)
  }

  // Include other completed flows so all-complete roll-up works.
  const otherCompleted = await prisma.deliveryExecutionCycle.findMany({
    where: {
      requestId: input.requestId,
      status: 'COMPLETED',
      flowId: { notIn: cycles.map((c) => c.flowId) },
    },
    distinct: ['flowId'],
    orderBy: { completedAt: 'desc' },
    select: { flowId: true, stage: true },
  })
  for (const row of otherCompleted) {
    if (!stages.some((_, i) => cycles[i]?.flowId === row.flowId)) {
      // Only add if this flow isn't already represented by an ACTIVE cycle.
      if (!cycles.some((c) => c.flowId === row.flowId)) {
        stages.push(row.stage)
      }
    }
  }

  // Prefer ACTIVE stages only for incomplete flows; for completed use DELIVERY_COMPLETE.
  const allFlows = await prisma.intakeFlow.findMany({
    where: { requestId: input.requestId },
    select: { id: true },
  })
  const stageByFlow = new Map<string, FlowExecutionStage>()
  for (const c of cycles) stageByFlow.set(c.flowId, c.stage)
  for (const row of otherCompleted) {
    if (!stageByFlow.has(row.flowId)) stageByFlow.set(row.flowId, row.stage)
  }
  if (
    completedThisFlow &&
    !stageByFlow.has(input.flowId)
  ) {
    stageByFlow.set(input.flowId, completedThisFlow.stage)
  }

  const rolledStages = allFlows.map(
    (f) => stageByFlow.get(f.id) ?? ('ASSIGNED_FOR_DELIVERY' as FlowExecutionStage),
  )
  const nextStatus = deriveRequestStatusFromExecutionStages(rolledStages)
  const anyBlocked = cycles.some((c) => c.isBlocked)

  if (nextStatus !== input.previousRequestStatus) {
    await prisma.intakeRequest.update({
      where: { id: input.requestId },
      data: { status: nextStatus },
    })
  }

  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: input.requestId },
    select: { publicId: true },
  })

  const comment = formatDecisionComment({
    headline: input.commentHeadline,
    reason: input.commentReason,
    publicId: request.publicId,
    actorName: input.actor.name,
    at: input.at,
  })

  const allComplete = nextStatus === 'DELIVERY_COMPLETE'
  const flowExecution = allFlows.map((f) => {
    const stage = stageByFlow.get(f.id) ?? ('ASSIGNED_FOR_DELIVERY' as FlowExecutionStage)
    const active = cycles.find((c) => c.flowId === f.id)
    return {
      flowId: f.id,
      stage,
      isBlocked: active?.isBlocked === true,
      closeJira:
        stage === 'DELIVERY_COMPLETE' ||
        (input.closeJiraForFlow === true && f.id === input.flowId),
    }
  })

  await syncStagingStatusesForRequest(prisma, {
    requestId: input.requestId,
    status: nextStatus,
    comment,
    authorId: input.actor.id,
    closeServiceNow: allComplete,
    isBlocked: anyBlocked,
    flowExecution,
  })

  return { nextStatus, anyBlocked }
}

async function transitionDeveloper(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    action: Exclude<DeveloperExecutionAction, 'reportBlocker'>
    historyEvent: RequestHistoryEventType
    detail: string
    notes?: string | null
  },
) {
  const cycle = await loadActiveCycleOrThrow(prisma, input.cycleId)
  if (cycle.version !== input.expectedVersion) {
    throw httpError(
      'Execution cycle was updated concurrently. Refresh and retry.',
      409,
      'VERSION_CONFLICT',
    )
  }
  if (cycle.isBlocked) {
    throw httpError(
      'Cannot advance stage while the flow is blocked',
      409,
      'FLOW_BLOCKED',
    )
  }
  await assertNoActiveEscalation(prisma, cycle.id)

  const nextStage = assertDeveloperTransition(cycle.stage, input.action)
  const at = new Date()
  const previousRequestStatus = cycle.deliveryPlan.request
    .status as IntakeRequestStatus

  return prisma.$transaction(async (tx) => {
    const updateData: {
      stage: FlowExecutionStage
      operationsOwnerId?: string | null
      developmentCompletedAt?: Date | null
      handedOverAt?: Date | null
    } = {
      stage: nextStage,
    }

    // completeDevelopment → DEVELOPMENT_COMPLETE then auto handover to READY_FOR_SIT
    if (input.action === 'completeDevelopment') {
      const opsOwnerId = await findOperationsLeadUserId(tx)
      updateData.stage = POST_HANDOVER_STAGE
      updateData.developmentCompletedAt = at
      updateData.handedOverAt = at
      if (opsOwnerId) {
        updateData.operationsOwnerId = opsOwnerId
      }

      // Release future developer capacity after handover date.
      const allocation = cycle.deliveryPlan.allocation
      if (allocation) {
        const handoverDate = toDateOnly(at)
        const currentEnd = toDateOnly(allocation.endDate)
        if (currentEnd.getTime() > handoverDate.getTime()) {
          const start = toDateOnly(allocation.startDate)
          const newEnd =
            handoverDate.getTime() < start.getTime() ? start : handoverDate
          await tx.resourceAllocation.update({
            where: { id: allocation.id },
            data: { endDate: newEnd },
          })
        }
      }
    }

    await applyOptimisticLock(tx, cycle.id, input.expectedVersion, updateData)

    const finalStage =
      input.action === 'completeDevelopment' ? POST_HANDOVER_STAGE : nextStage

    await recordRequestHistory(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      eventType: input.historyEvent,
      actorId: input.actor.id,
      actorRole: input.actor.role,
      previousStatus: previousRequestStatus,
      newStatus: previousRequestStatus,
      detail: input.detail,
      payload: {
        cycleId: cycle.id,
        fromStage: cycle.stage,
        toStage: finalStage,
        notes: input.notes ?? null,
      } as Prisma.InputJsonValue,
      createdAt: at,
    })

    if (input.action === 'completeDevelopment') {
      await recordRequestHistory(tx, {
        requestId: cycle.requestId,
        flowId: cycle.flowId,
        eventType: 'OPERATIONS_HANDOVER',
        actorId: input.actor.id,
        actorRole: input.actor.role,
        previousStatus: previousRequestStatus,
        newStatus: previousRequestStatus,
        detail: `Handed over to Operations for SIT (${cycle.deliveryPlan.flow.flowKey}).`,
        payload: {
          cycleId: cycle.id,
          stage: POST_HANDOVER_STAGE,
        } as Prisma.InputJsonValue,
        createdAt: at,
      })
    }

    const { nextStatus } = await rollUpAndSync(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      actor: input.actor,
      previousRequestStatus,
      commentHeadline: input.detail,
      commentReason: input.notes,
      at,
    })

    // Patch history newStatus after roll-up when it changed.
    if (nextStatus !== previousRequestStatus) {
      await tx.requestHistoryEvent.updateMany({
        where: {
          requestId: cycle.requestId,
          flowId: cycle.flowId,
          eventType: input.historyEvent,
          createdAt: at,
        },
        data: { newStatus: nextStatus },
      })
    }

    return tx.deliveryExecutionCycle.findUniqueOrThrow({
      where: { id: cycle.id },
      include: {
        deliveryPlan: {
          include: {
            flow: true,
            resource: { select: { id: true, displayName: true, userId: true } },
          },
        },
        operationsOwner: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
    })
  })
}

async function transitionOps(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    action: Exclude<OpsExecutionAction, 'requestAssistance'>
    historyEvent: RequestHistoryEventType
    detail: string
    notes?: string | null
  },
) {
  const cycle = await loadActiveCycleOrThrow(prisma, input.cycleId)
  if (cycle.version !== input.expectedVersion) {
    throw httpError(
      'Execution cycle was updated concurrently. Refresh and retry.',
      409,
      'VERSION_CONFLICT',
    )
  }
  if (cycle.isBlocked) {
    throw httpError(
      'Cannot advance stage while the flow is blocked',
      409,
      'FLOW_BLOCKED',
    )
  }
  await assertNoActiveEscalation(prisma, cycle.id)

  const nextStage = assertOpsTransition(cycle.stage, input.action)
  const at = new Date()
  const previousRequestStatus = cycle.deliveryPlan.request
    .status as IntakeRequestStatus

  return prisma.$transaction(async (tx) => {
    const updateData: {
      stage: FlowExecutionStage
      status?: 'ACTIVE' | 'COMPLETED' | 'RESET'
      productionDeployedAt?: Date | null
      deliveryCompletedAt?: Date | null
      completedAt?: Date | null
      completionNotes?: string | null
    } = {
      stage: nextStage,
    }

    if (input.action === 'confirmProductionDeployed') {
      updateData.productionDeployedAt = at
    }

    if (input.action === 'completeDelivery') {
      updateData.deliveryCompletedAt = at
      updateData.completedAt = at
      updateData.status = 'COMPLETED'
      updateData.completionNotes = input.notes?.trim() || null
      await tx.deliveryPlan.update({
        where: { id: cycle.deliveryPlanId },
        data: { status: 'COMPLETED' },
      })

      // Release any remaining future capacity for the completed flow.
      const allocation = cycle.deliveryPlan.allocation
      if (allocation) {
        const completeDate = toDateOnly(at)
        const currentEnd = toDateOnly(allocation.endDate)
        if (currentEnd.getTime() > completeDate.getTime()) {
          const start = toDateOnly(allocation.startDate)
          const newEnd =
            completeDate.getTime() < start.getTime() ? start : completeDate
          await tx.resourceAllocation.update({
            where: { id: allocation.id },
            data: { endDate: newEnd },
          })
        }
      }
    }

    await applyOptimisticLock(tx, cycle.id, input.expectedVersion, updateData)

    await recordRequestHistory(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      eventType: input.historyEvent,
      actorId: input.actor.id,
      actorRole: input.actor.role,
      previousStatus: previousRequestStatus,
      newStatus: previousRequestStatus,
      detail: input.detail,
      payload: {
        cycleId: cycle.id,
        fromStage: cycle.stage,
        toStage: nextStage,
        notes: input.notes ?? null,
      } as Prisma.InputJsonValue,
      createdAt: at,
    })

    const { nextStatus } = await rollUpAndSync(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      actor: input.actor,
      previousRequestStatus,
      commentHeadline: input.detail,
      commentReason: input.notes,
      at,
      closeJiraForFlow: input.action === 'completeDelivery',
    })

    if (nextStatus !== previousRequestStatus) {
      await tx.requestHistoryEvent.updateMany({
        where: {
          requestId: cycle.requestId,
          flowId: cycle.flowId,
          eventType: input.historyEvent,
          createdAt: at,
        },
        data: { newStatus: nextStatus },
      })
    }

    return tx.deliveryExecutionCycle.findUniqueOrThrow({
      where: { id: cycle.id },
      include: {
        deliveryPlan: {
          include: {
            flow: true,
            resource: { select: { id: true, displayName: true, userId: true } },
          },
        },
        operationsOwner: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
    })
  })
}

export async function startDevelopment(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionDeveloper(prisma, {
    ...input,
    action: 'startDevelopment',
    historyEvent: 'DEVELOPMENT_STARTED',
    detail: 'Development started.',
  })
}

export async function startUnitTesting(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionDeveloper(prisma, {
    ...input,
    action: 'startUnitTesting',
    historyEvent: 'UNIT_TESTING_STARTED',
    detail: 'Unit testing started.',
  })
}

export async function returnToDevelopment(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionDeveloper(prisma, {
    ...input,
    action: 'returnToDevelopment',
    historyEvent: 'RETURNED_TO_DEVELOPMENT',
    detail: 'Returned to development from unit testing.',
    notes: input.notes,
  })
}

export async function completeDevelopment(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionDeveloper(prisma, {
    ...input,
    action: 'completeDevelopment',
    historyEvent: 'DEVELOPMENT_COMPLETED',
    detail: 'Development completed; handed over to Operations for SIT.',
    notes: input.notes,
  })
}

export async function startSit(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionOps(prisma, {
    ...input,
    action: 'startSit',
    historyEvent: 'SIT_STARTED',
    detail: 'System Integration Testing started.',
  })
}

export async function completeSit(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionOps(prisma, {
    ...input,
    action: 'completeSit',
    historyEvent: 'SIT_COMPLETED',
    detail: 'System Integration Testing completed.',
    notes: input.notes,
  })
}

export async function startUat(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionOps(prisma, {
    ...input,
    action: 'startUat',
    historyEvent: 'UAT_STARTED',
    detail: 'User Acceptance Testing started.',
  })
}

export async function completeUat(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionOps(prisma, {
    ...input,
    action: 'completeUat',
    historyEvent: 'UAT_COMPLETED',
    detail: 'User Acceptance Testing completed.',
    notes: input.notes,
  })
}

export async function confirmProductionDeployed(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionOps(prisma, {
    ...input,
    action: 'confirmProductionDeployed',
    historyEvent: 'PRODUCTION_DEPLOYMENT_CONFIRMED',
    detail:
      'Production deployment confirmed (coordination record — OperateFlow does not execute deployments).',
    notes: input.notes,
  })
}

export async function completeDelivery(
  prisma: PrismaClient,
  input: {
    cycleId: string
    expectedVersion: number
    actor: AuthUser
    notes?: string | null
  },
) {
  return transitionOps(prisma, {
    ...input,
    action: 'completeDelivery',
    historyEvent: 'DELIVERY_COMPLETED',
    detail: 'Delivery completed for this flow.',
    notes: input.notes,
  })
}

const executionDetailInclude = {
  deliveryPlan: {
    include: {
      allocation: true,
      resource: {
        select: {
          id: true,
          displayName: true,
          userId: true,
          user: { select: { id: true, name: true, email: true } },
        },
      },
      flow: {
        select: {
          id: true,
          flowKey: true,
          name: true,
          platform: true,
          requestType: true,
          jiraRecord: {
            select: { id: true, issueKey: true, status: true },
          },
        },
      },
      request: {
        select: {
          id: true,
          publicId: true,
          status: true,
          projectValues: true,
          serviceNowRecord: {
            select: { id: true, snowNumber: true, status: true },
          },
        },
      },
    },
  },
  operationsOwner: {
    select: { id: true, name: true, email: true, role: true },
  },
  escalations: {
    where: { isActive: true },
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    include: {
      events: { orderBy: { createdAt: 'asc' as const } },
      aiCommunications: { orderBy: { createdAt: 'asc' as const } },
    },
  },
} satisfies Prisma.DeliveryExecutionCycleInclude

export async function getExecutionDetail(
  prisma: PrismaClient,
  cycleId: string,
) {
  const cycle = await prisma.deliveryExecutionCycle.findUnique({
    where: { id: cycleId },
    include: executionDetailInclude,
  })
  if (!cycle) {
    throw httpError('Execution cycle not found', 404, 'NOT_FOUND')
  }
  return cycle
}

export async function listOpsWorkQueue(prisma: PrismaClient, opsUserId: string) {
  const cycles = await prisma.deliveryExecutionCycle.findMany({
    where: {
      status: 'ACTIVE',
      OR: [
        { operationsOwnerId: opsUserId },
        {
          operationsOwnerId: null,
          stage: {
            in: [
              'READY_FOR_SIT',
              'SIT_IN_PROGRESS',
              'SIT_COMPLETE',
              'UAT_IN_PROGRESS',
              'UAT_COMPLETE',
              'PRODUCTION_DEPLOYED',
            ],
          },
        },
      ],
    },
    include: {
      deliveryPlan: {
        include: {
          flow: {
            select: {
              id: true,
              flowKey: true,
              name: true,
              platform: true,
              jiraRecord: { select: { issueKey: true, status: true } },
            },
          },
          request: {
            select: {
              id: true,
              publicId: true,
              status: true,
              projectValues: true,
            },
          },
          resource: { select: { id: true, displayName: true } },
        },
      },
      escalations: {
        where: { isActive: true, status: { not: 'RESOLVED' } },
        select: { id: true, status: true, origin: true },
      },
    },
    orderBy: [{ handedOverAt: 'asc' }, { updatedAt: 'asc' }],
  })
  return cycles
}

/** Re-export helpers used by routes/tests. */
export { flowExecutionStageLabel, formatDateOnly }
