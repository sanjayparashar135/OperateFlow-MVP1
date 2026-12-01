import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import type { AuthUser } from '../auth/permissions.js'
import { recordRequestHistory } from '../lifecycle/history.js'
import {
  formatDecisionComment,
  syncStagingStatusesForRequest,
} from '../lifecycle/staging-sync.js'
import {
  buildResourceMatchInputs,
  loadBlockedRangesForResources,
  loadFlowPlanningInputs,
} from './planning-context.js'
import { matchDeliveryResources } from './matching.js'
import {
  findEarliestFeasibleSchedule,
  scheduleOverlapsBlocked,
} from './scheduling.js'
import { ensureExecutionCycleOnAssignment } from './execution-service.js'
import {
  formatDateOnly,
  nextWorkingDay,
  toDateOnly,
} from './working-calendar.js'

function meaningfulJustification(value: string | undefined | null): string {
  const trimmed = (value ?? '').trim()
  if (trimmed.length < 8) {
    throw Object.assign(
      new Error(
        'planningJustification is required when selecting a non-recommended resource or when go-live is not feasible',
      ),
      { statusCode: 400, code: 'JUSTIFICATION_REQUIRED' },
    )
  }
  return trimmed
}

/**
 * Confirm delivery assignment for a single flow (transactional).
 * Caller must enforce canPlanDelivery.
 */
export async function confirmAssignment(
  prisma: PrismaClient,
  input: {
    flowId: string
    user: AuthUser
    resourceId: string
    plannedStartDate: string
    planningJustification?: string | null
    estimationVersion: number
    /** Mark assignment as demo-reset eligible (AUTH_MODE=demo). */
    isDemoResetEligible?: boolean
  },
) {
  const planning = await loadFlowPlanningInputs(prisma, input.flowId)

  if (
    planning.requestStatus !== 'READY_FOR_DELIVERY_PLANNING' &&
    planning.requestStatus !== 'ASSIGNED_FOR_DELIVERY'
  ) {
    throw Object.assign(
      new Error('Request is not eligible for delivery assignment'),
      { statusCode: 409, code: 'INVALID_STATE' },
    )
  }

  if (planning.approvedEstimationVersion !== input.estimationVersion) {
    throw Object.assign(
      new Error(
        'Approved estimation version mismatch. Refresh planning context.',
      ),
      { statusCode: 409, code: 'STALE_ESTIMATE_VERSION' },
    )
  }

  if (
    planning.deliveryPlan &&
    planning.deliveryPlan.status === 'ASSIGNED'
  ) {
    throw Object.assign(new Error('This flow is already assigned'), {
      statusCode: 409,
      code: 'ALREADY_ASSIGNED',
    })
  }

  const resource = await prisma.deliveryResource.findUnique({
    where: { id: input.resourceId },
    include: { skills: true },
  })
  if (!resource || !resource.isActive) {
    throw Object.assign(new Error('Resource is not available'), {
      statusCode: 409,
      code: 'RESOURCE_INELIGIBLE',
    })
  }
  const skill = resource.skills.find((s) => s.technology === planning.technology)
  if (!skill) {
    throw Object.assign(
      new Error('Resource lacks the required technology skill'),
      { statusCode: 409, code: 'RESOURCE_INELIGIBLE' },
    )
  }

  const blocked = await loadBlockedRangesForResources(prisma, [resource.id])
  const matchInputs = buildResourceMatchInputs(
    [resource],
    blocked.allocations,
    blocked.unavailability,
  )
  const candidates = matchDeliveryResources({
    technology: planning.technology,
    effortHours: planning.approvedEffortHours,
    targetGoLiveDate: planning.targetGoLiveDate,
    earliestStart: nextWorkingDay(input.plannedStartDate),
    resources: matchInputs,
  })
  const selected = candidates.find((c) => c.resourceId === input.resourceId)
  if (!selected) {
    throw Object.assign(
      new Error('Selected resource has no feasible schedule from the planned start'),
      { statusCode: 409, code: 'SCHEDULE_INFEASIBLE' },
    )
  }

  // Recompute exact schedule from requested start (may be later than earliest).
  const schedule = findEarliestFeasibleSchedule({
    effortHours: planning.approvedEffortHours,
    dailyCapacityHours: resource.dailyCapacityHours,
    earliestStart: nextWorkingDay(input.plannedStartDate),
    blockedRanges: matchInputs[0]!.blockedRanges,
  })
  if (!schedule) {
    throw Object.assign(new Error('Schedule is no longer feasible'), {
      statusCode: 409,
      code: 'SCHEDULE_INFEASIBLE',
    })
  }

  if (
    scheduleOverlapsBlocked(
      schedule.startDate,
      schedule.endDate,
      matchInputs[0]!.blockedRanges,
    )
  ) {
    throw Object.assign(new Error('Schedule overlaps existing allocations'), {
      statusCode: 409,
      code: 'ALLOCATION_CONFLICT',
    })
  }

  const recommendation =
    await prisma.deliveryPlanningRecommendation.findUnique({
      where: { flowId: input.flowId },
    })
  const recommendedId =
    recommendation?.recommendedResourceId ?? candidates[0]?.resourceId ?? null
  const needsJustification =
    (recommendedId != null && recommendedId !== input.resourceId) ||
    selected.goLiveFeasible === false

  let justification: string | null = null
  if (needsJustification) {
    justification = meaningfulJustification(input.planningJustification)
  } else if (input.planningJustification?.trim()) {
    justification = input.planningJustification.trim()
  }

  const goLiveDate = planning.targetGoLiveDate
    ? (() => {
        try {
          const v = planning.targetGoLiveDate.trim()
          if (
            !v ||
            v.toUpperCase() === 'TBD' ||
            v === '__UNKNOWN__' ||
            v.toUpperCase() === 'UNKNOWN'
          ) {
            return null
          }
          return toDateOnly(v)
        } catch {
          return null
        }
      })()
    : null

  const assignedAt = new Date()
  const title = `${planning.publicId} / ${planning.flowKey}`

  return prisma.$transaction(async (tx) => {
    // Re-check overlapping allocations inside the transaction.
    const liveAllocations = await tx.resourceAllocation.findMany({
      where: {
        resourceId: input.resourceId,
        startDate: { lte: schedule.endDate },
        endDate: { gte: schedule.startDate },
      },
    })
    if (liveAllocations.length > 0) {
      throw Object.assign(
        new Error('Resource allocation conflict detected'),
        { statusCode: 409, code: 'ALLOCATION_CONFLICT' },
      )
    }

    const liveLeave = await tx.resourceUnavailability.findMany({
      where: {
        resourceId: input.resourceId,
        startDate: { lte: schedule.endDate },
        endDate: { gte: schedule.startDate },
      },
    })
    if (liveLeave.length > 0) {
      throw Object.assign(
        new Error('Resource is unavailable during the planned window'),
        { statusCode: 409, code: 'ALLOCATION_CONFLICT' },
      )
    }

    const existingPlan = await tx.deliveryPlan.findUnique({
      where: { flowId: input.flowId },
    })
    if (existingPlan?.status === 'ASSIGNED') {
      throw Object.assign(new Error('This flow is already assigned'), {
        statusCode: 409,
        code: 'ALREADY_ASSIGNED',
      })
    }

    const plan = existingPlan
      ? await tx.deliveryPlan.update({
          where: { id: existingPlan.id },
          data: {
            status: 'ASSIGNED',
            approvedEstimationVersion: planning.approvedEstimationVersion,
            approvedEffortHours: planning.approvedEffortHours,
            resourceId: input.resourceId,
            plannedStartDate: schedule.startDate,
            plannedCompletionDate: schedule.endDate,
            targetGoLiveDate: goLiveDate,
            goLiveFeasible: selected.goLiveFeasible,
            planningJustification: justification,
            recommendationId: recommendation?.id ?? null,
            assignedById: input.user.id,
            assignedAt,
          },
        })
      : await tx.deliveryPlan.create({
          data: {
            requestId: planning.requestId,
            flowId: input.flowId,
            status: 'ASSIGNED',
            approvedEstimationVersion: planning.approvedEstimationVersion,
            approvedEffortHours: planning.approvedEffortHours,
            resourceId: input.resourceId,
            plannedStartDate: schedule.startDate,
            plannedCompletionDate: schedule.endDate,
            targetGoLiveDate: goLiveDate,
            goLiveFeasible: selected.goLiveFeasible,
            planningJustification: justification,
            recommendationId: recommendation?.id ?? null,
            assignedById: input.user.id,
            assignedAt,
          },
        })

    try {
      await tx.resourceAllocation.create({
        data: {
          resourceId: input.resourceId,
          kind: 'DELIVERY_ASSIGNMENT',
          title,
          startDate: schedule.startDate,
          endDate: schedule.endDate,
          allocatedHours: schedule.allocatedHours,
          technology: planning.technology,
          requestId: planning.requestId,
          flowId: input.flowId,
          deliveryPlanId: plan.id,
          isDemoBaseline: false,
          isDemoResetEligible: input.isDemoResetEligible === true,
          createdById: input.user.id,
          notes: justification,
        },
      })
    } catch (error) {
      const prismaError = error as { code?: string }
      if (prismaError.code === 'P2002') {
        throw Object.assign(new Error('Delivery plan already has an allocation'), {
          statusCode: 409,
          code: 'ALREADY_ASSIGNED',
        })
      }
      throw error
    }

    await ensureExecutionCycleOnAssignment(tx, {
      requestId: planning.requestId,
      flowId: input.flowId,
      deliveryPlanId: plan.id,
      developerResourceId: input.resourceId,
      isDemoResetEligible: input.isDemoResetEligible === true,
      startedAt: assignedAt,
    })

    if (recommendation) {
      await tx.deliveryPlanningRecommendation.update({
        where: { id: recommendation.id },
        data: {
          resourceId: input.resourceId,
        },
      })
    }

    const allPlans = await tx.deliveryPlan.findMany({
      where: { requestId: planning.requestId },
    })
    const allFlows = await tx.intakeFlow.findMany({
      where: { requestId: planning.requestId },
      select: { id: true },
    })
    const assignedFlowIds = new Set(
      allPlans.filter((p) => p.status === 'ASSIGNED').map((p) => p.flowId),
    )
    // Include the plan we just wrote.
    assignedFlowIds.add(input.flowId)
    const allAssigned = allFlows.every((f) => assignedFlowIds.has(f.id))

    const previousStatus = planning.requestStatus
    const nextStatus = allAssigned
      ? 'ASSIGNED_FOR_DELIVERY'
      : 'READY_FOR_DELIVERY_PLANNING'

    if (nextStatus !== previousStatus) {
      const locked = await tx.intakeRequest.updateMany({
        where: {
          id: planning.requestId,
          status: {
            in: ['READY_FOR_DELIVERY_PLANNING', 'ASSIGNED_FOR_DELIVERY'],
          },
        },
        data: { status: nextStatus },
      })
      if (locked.count !== 1) {
        throw Object.assign(
          new Error('Request status changed concurrently'),
          { statusCode: 409, code: 'CONFLICT' },
        )
      }
    }

    await recordRequestHistory(tx, {
      requestId: planning.requestId,
      flowId: input.flowId,
      eventType: 'DELIVERY_ASSIGNED',
      actorId: input.user.id,
      actorRole: input.user.role,
      previousStatus,
      newStatus: nextStatus,
      estimationVersion: planning.approvedEstimationVersion,
      effortHours: planning.approvedEffortHours,
      detail: `Assigned ${resource.displayName} (${formatDateOnly(schedule.startDate)} → ${formatDateOnly(schedule.endDate)})`,
      payload: {
        resourceId: input.resourceId,
        resourceName: resource.displayName,
        plannedStartDate: formatDateOnly(schedule.startDate),
        plannedCompletionDate: formatDateOnly(schedule.endDate),
        goLiveFeasible: selected.goLiveFeasible,
      } as Prisma.InputJsonValue,
      createdAt: assignedAt,
    })

    const comment = formatDecisionComment({
      headline: `Delivery assignment confirmed for flow ${planning.flowKey}.`,
      reason: justification,
      publicId: planning.publicId,
      actorName: input.user.name,
      at: assignedAt,
    })

    await syncStagingStatusesForRequest(tx, {
      requestId: planning.requestId,
      status: nextStatus,
      comment,
      authorId: input.user.id,
    })

    return tx.deliveryPlan.findUniqueOrThrow({
      where: { id: plan.id },
      include: {
        resource: {
          include: { skills: true, user: { select: { id: true, name: true, email: true } } },
        },
        allocation: true,
        recommendation: true,
        flow: true,
        request: {
          select: {
            id: true,
            publicId: true,
            status: true,
            approvedEstimationVersion: true,
          },
        },
      },
    })
  })
}
