import { Prisma } from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { recordAdminAudit } from '../ai-admin/audit.js'
import { assertDemoDataManagementAllowed } from '../demo-data/safety.js'
import { createLocalDatabaseBackup } from '../demo-data/service.js'
import {
  jiraStatusForRequest,
  serviceNowStatusForRequest,
} from '../lifecycle/status.js'
import { ensureDemoDeliveryResources } from './demo-resources.js'
import { formatDateOnly } from './working-calendar.js'

/**
 * Preview demo delivery reset (execution cycles + escalations + allocations).
 * Confirmation phrase: RESET DEMO DELIVERY
 */
export async function previewDemoDeliveryReset(
  prisma: PrismaClient,
  env: Env,
) {
  const environment = assertDemoDataManagementAllowed(env)
  const eligibleCycles = await prisma.deliveryExecutionCycle.findMany({
    where: { isDemoResetEligible: true, status: { in: ['ACTIVE', 'COMPLETED'] } },
    include: {
      request: { select: { id: true, publicId: true, status: true } },
      deliveryPlan: {
        include: {
          resource: { select: { displayName: true } },
          allocation: true,
        },
      },
      escalations: {
        where: { isActive: true },
        select: { id: true },
      },
    },
  })

  // Also include demo-eligible allocations without cycles (backward compat).
  const eligibleAllocations = await prisma.resourceAllocation.findMany({
    where: { isDemoResetEligible: true, kind: 'DELIVERY_ASSIGNMENT' },
    include: {
      resource: { select: { displayName: true } },
      request: { select: { id: true, publicId: true } },
    },
  })

  const requestIds = new Set<string>()
  for (const c of eligibleCycles) requestIds.add(c.requestId)
  for (const a of eligibleAllocations) {
    if (a.requestId) requestIds.add(a.requestId)
  }

  const resourceNames = [
    ...new Set([
      ...eligibleCycles
        .map((c) => c.deliveryPlan.resource?.displayName)
        .filter(Boolean),
      ...eligibleAllocations.map((a) => a.resource.displayName),
    ]),
  ] as string[]

  return {
    environment,
    confirmationPhrase: 'RESET DEMO DELIVERY',
    counts: {
      cyclesAffected: eligibleCycles.length,
      escalationsAffected: eligibleCycles.reduce(
        (n, c) => n + c.escalations.length,
        0,
      ),
      allocationsAffected: eligibleAllocations.length,
      requestsAffected: requestIds.size,
      resourcesBecomingAvailable: resourceNames.length,
    },
    resourcesBecomingAvailable: resourceNames,
    requests: [
      ...eligibleCycles.map((c) => ({
        requestId: c.requestId,
        publicId: c.request.publicId,
        stage: c.stage,
        resourceName: c.deliveryPlan.resource?.displayName ?? null,
      })),
    ],
    willClear: [
      'Demo-eligible execution cycles (mark RESET)',
      'Active escalations on those cycles',
      'In-flight escalation AI communications (mark STALE)',
      'Demo-eligible delivery assignments / allocations',
      'Associated delivery plans (reset to unplanned)',
      'Active planning recommendations for affected flows',
      'Ops ownership on reset cycles',
    ],
    willPreserve: [
      'Business requests and approvals',
      'Finalized estimates and versions',
      'Architect assessments',
      'Intake conversations',
      'AI traces',
      'Request history events',
      'Fictional baseline workload and leave',
      'Resource directory profiles',
    ],
  }
}

export async function executeDemoDeliveryReset(
  prisma: PrismaClient,
  env: Env,
  actorId: string,
  input: { confirmation: string; skipBackup?: boolean },
) {
  const environment = assertDemoDataManagementAllowed(env)
  if (input.confirmation.trim() !== 'RESET DEMO DELIVERY') {
    throw Object.assign(
      new Error('Confirmation phrase must be exactly RESET DEMO DELIVERY'),
      { statusCode: 400 },
    )
  }

  const preview = await previewDemoDeliveryReset(prisma, env)
  const backupPath = input.skipBackup
    ? '(backup created by caller)'
    : createLocalDatabaseBackup(environment.databaseUrl)

  const result = await prisma.$transaction(async (tx) => {
    const eligibleCycles = await tx.deliveryExecutionCycle.findMany({
      where: {
        isDemoResetEligible: true,
        status: { in: ['ACTIVE', 'COMPLETED'] },
      },
      include: {
        deliveryPlan: true,
        escalations: { where: { isActive: true } },
      },
    })

    const affectedRequestIds = new Set<string>()
    const affectedFlowIds = new Set<string>()
    const releasedResources = new Set<string>()
    let escalationsClosed = 0
    let aiMarkedStale = 0

    for (const cycle of eligibleCycles) {
      affectedRequestIds.add(cycle.requestId)
      affectedFlowIds.add(cycle.flowId)
      if (cycle.developerResourceId) {
        releasedResources.add(cycle.developerResourceId)
      }

      // Close active escalations without deleting history.
      for (const esc of cycle.escalations) {
        await tx.deliveryEscalation.update({
          where: { id: esc.id },
          data: {
            isActive: false,
            status: 'RESOLVED',
            resolvedAt: new Date(),
          },
        })
        escalationsClosed += 1
      }

      const staleAi = await tx.deliveryEscalationAiCommunication.updateMany({
        where: {
          executionCycleId: cycle.id,
          generationStatus: { in: ['PENDING', 'GENERATING'] },
        },
        data: { generationStatus: 'STALE' },
      })
      aiMarkedStale += staleAi.count

      await tx.deliveryExecutionCycle.update({
        where: { id: cycle.id },
        data: {
          status: 'RESET',
          isBlocked: false,
          interruptedStage: null,
          operationsOwnerId: null,
          resetAt: new Date(),
          completedAt: new Date(),
        },
      })

      if (cycle.deliveryPlanId) {
        await tx.deliveryPlan.update({
          where: { id: cycle.deliveryPlanId },
          data: {
            status: 'UNPLANNED',
            resourceId: null,
            plannedStartDate: null,
            plannedCompletionDate: null,
            goLiveFeasible: null,
            planningJustification: null,
            assignedById: null,
            assignedAt: null,
            recommendationId: null,
          },
        })
      }
    }

    // Release demo-eligible allocations (including those without cycles).
    const eligibleAllocs = await tx.resourceAllocation.findMany({
      where: { isDemoResetEligible: true, kind: 'DELIVERY_ASSIGNMENT' },
    })
    for (const alloc of eligibleAllocs) {
      if (alloc.requestId) affectedRequestIds.add(alloc.requestId)
      if (alloc.flowId) affectedFlowIds.add(alloc.flowId)
      releasedResources.add(alloc.resourceId)

      if (alloc.deliveryPlanId) {
        await tx.deliveryPlan.updateMany({
          where: { id: alloc.deliveryPlanId, status: { not: 'UNPLANNED' } },
          data: {
            status: 'UNPLANNED',
            resourceId: null,
            plannedStartDate: null,
            plannedCompletionDate: null,
            goLiveFeasible: null,
            planningJustification: null,
            assignedById: null,
            assignedAt: null,
            recommendationId: null,
          },
        })
      }
      await tx.resourceAllocation.delete({ where: { id: alloc.id } })
    }

    for (const flowId of affectedFlowIds) {
      await tx.deliveryPlanningRecommendation.updateMany({
        where: { flowId },
        data: {
          aiGenerationStatus: 'STALE',
          recommendedResourceId: null,
          recommendationExplanation: null,
          considerations: Prisma.DbNull,
          risksOrDependencies: Prisma.DbNull,
          candidateContextHash: '',
        },
      })

      const jira = await tx.jiraStg.findUnique({ where: { flowId } })
      if (jira) {
        await tx.jiraStg.update({
          where: { id: jira.id },
          data: {
            status: jiraStatusForRequest('READY_FOR_DELIVERY_PLANNING', 'ESTIMATED'),
          },
        })
        const requestId =
          eligibleCycles.find((c) => c.flowId === flowId)?.requestId ??
          eligibleAllocs.find((a) => a.flowId === flowId)?.requestId
        if (requestId) {
          await tx.stagingComment.create({
            data: {
              requestId,
              jiraId: jira.id,
              body: 'Demo delivery was reset by an administrator. Assignment and execution cleared; request returned to Ready for Delivery Planning.',
              authorId: actorId,
            },
          })
        }
      }
    }

    for (const requestId of affectedRequestIds) {
      await tx.intakeRequest.update({
        where: { id: requestId },
        data: { status: 'READY_FOR_DELIVERY_PLANNING' },
      })

      const sn = await tx.serviceNowStg.findUnique({ where: { requestId } })
      if (sn) {
        await tx.serviceNowStg.update({
          where: { id: sn.id },
          data: {
            status: serviceNowStatusForRequest('READY_FOR_DELIVERY_PLANNING'),
          },
        })
        await tx.stagingComment.create({
          data: {
            requestId,
            serviceNowId: sn.id,
            body: 'Demo delivery was reset by an administrator. Delivery planning status restored.',
            authorId: actorId,
          },
        })
      }

      await tx.requestHistoryEvent.create({
        data: {
          requestId,
          eventType: 'DEMO_DELIVERY_RESET',
          actorId,
          actorRole: 'ADMINISTRATOR',
          previousStatus: 'ASSIGNED_FOR_DELIVERY',
          newStatus: 'READY_FOR_DELIVERY_PLANNING',
          detail:
            'Demo-eligible delivery execution was reset; request returned to Ready for Delivery Planning. History preserved.',
          payload: {
            resetType: 'demo_delivery',
          } as Prisma.InputJsonValue,
        },
      })
    }

    return {
      cyclesReset: eligibleCycles.length,
      escalationsClosed,
      aiMarkedStale,
      allocationsReleased: eligibleAllocs.length,
      requestsAffected: affectedRequestIds.size,
      flowsAffected: affectedFlowIds.size,
      resourcesReleased: releasedResources.size,
    }
  })

  const baselines = await ensureDemoDeliveryResources(prisma)

  await recordAdminAudit(prisma, {
    actorId,
    action: 'demo_data.reset_delivery',
    targetType: 'deliveryExecution',
    targetId: null,
    details: {
      ...result,
      baselinesRefreshed: baselines.baselinesRefreshed,
      backupPath,
    } as Prisma.InputJsonValue,
  })

  return {
    ...result,
    baselinesRefreshed: baselines.baselinesRefreshed,
    backupPath,
    preview,
  }
}

/** Backward-compatible aliases used by older admin routes / naming. */
export async function previewDemoResourceAllocationReset(
  prisma: PrismaClient,
  env: Env,
) {
  const preview = await previewDemoDeliveryReset(prisma, env)
  return {
    ...preview,
    confirmationPhrase: 'RESET DEMO RESOURCE ALLOCATIONS',
    counts: {
      allocationsAffected: preview.counts.allocationsAffected,
      requestsAffected: preview.counts.requestsAffected,
      resourcesBecomingAvailable: preview.counts.resourcesBecomingAvailable,
      cyclesAffected: preview.counts.cyclesAffected,
    },
    requests: preview.requests.map((r) => ({
      requestId: r.requestId,
      publicId: r.publicId,
      allocationTitle: r.publicId,
      resourceName: r.resourceName,
      startDate: null as string | null,
      endDate: null as string | null,
    })),
  }
}

export async function executeDemoResourceAllocationReset(
  prisma: PrismaClient,
  env: Env,
  actorId: string,
  input: { confirmation: string; skipBackup?: boolean },
) {
  if (input.confirmation.trim() === 'RESET DEMO DELIVERY') {
    return executeDemoDeliveryReset(prisma, env, actorId, input)
  }
  if (input.confirmation.trim() !== 'RESET DEMO RESOURCE ALLOCATIONS') {
    throw Object.assign(
      new Error(
        'Confirmation phrase must be exactly RESET DEMO RESOURCE ALLOCATIONS or RESET DEMO DELIVERY',
      ),
      { statusCode: 400 },
    )
  }
  // Map legacy phrase onto full delivery reset.
  return executeDemoDeliveryReset(prisma, env, actorId, {
    ...input,
    confirmation: 'RESET DEMO DELIVERY',
  })
}

/** Used by full demo reset to clear delivery transactional rows while preserving directory + baseline. */
export async function deleteDeliveryTransactionalData(
  tx: Prisma.TransactionClient,
): Promise<Record<string, number>> {
  const result: Record<string, number> = {}
  result.escalationAiCommunications = (
    await tx.deliveryEscalationAiCommunication.deleteMany({})
  ).count
  result.escalationEvents = (
    await tx.deliveryEscalationEvent.deleteMany({})
  ).count
  result.escalations = (await tx.deliveryEscalation.deleteMany({})).count
  result.executionCycles = (
    await tx.deliveryExecutionCycle.deleteMany({})
  ).count
  result.resourceAllocationsNonBaseline = (
    await tx.resourceAllocation.deleteMany({
      where: { isDemoBaseline: false },
    })
  ).count
  result.deliveryPlans = (await tx.deliveryPlan.deleteMany({})).count
  result.planningRecommendations = (
    await tx.deliveryPlanningRecommendation.deleteMany({})
  ).count
  return result
}

void formatDateOnly
