import type { FlowExecutionStage } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  allowedDeveloperActions,
  allowedOpsActions,
  isDeveloperOwnedStage,
} from './execution-stages.js'
import { formatDateOnly } from './working-calendar.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function projectTitleFromValues(projectValues: unknown): string | null {
  const values = asRecord(projectValues)
  return (
    asString(values.projectName) ||
    asString(values.requestTitle) ||
    asString(values.projectCode) ||
    null
  )
}

type ActiveEscalationSummary = {
  id: string
  status: string
  origin: string
}

type AssignmentCycle = {
  id: string
  stage: FlowExecutionStage
  version: number
  isBlocked: boolean
  interruptedStage: FlowExecutionStage | null
  status: string
  escalations: ActiveEscalationSummary[]
}

/**
 * My Assignments must show actionable developer work only:
 * - Active development / unit testing stages
 * - Ops-originated assistance while awaiting developer resolution
 * Completed delivery and post-handover ops work stay out of the active queue.
 */
export function isActiveDeveloperAssignment(input: {
  planStatus: string
  cycle: AssignmentCycle | null
}): boolean {
  if (input.planStatus === 'COMPLETED') return false
  const cycle = input.cycle
  if (!cycle || cycle.status !== 'ACTIVE') return false
  if (cycle.stage === 'DELIVERY_COMPLETE') return false

  const escalation = cycle.escalations[0] ?? null
  if (
    escalation?.origin === 'OPERATIONS_ASSISTANCE' &&
    escalation.status === 'AWAITING_DEVELOPER_VERIFICATION'
  ) {
    return true
  }

  // After Operations handover the developer is not next actor unless assistance above.
  if (!isDeveloperOwnedStage(cycle.stage)) return false
  if (cycle.stage === 'DEVELOPMENT_COMPLETE') return false

  return true
}

/** Active Lead delivery oversight — exclude completed historical work. */
export function isActiveLeadDeliveryWork(input: {
  planStatus: string
  cycle: AssignmentCycle | null
}): boolean {
  if (input.planStatus === 'COMPLETED') return false
  const cycle = input.cycle
  if (!cycle || cycle.status !== 'ACTIVE') return false
  if (cycle.stage === 'DELIVERY_COMPLETE') return false
  return true
}

/** Assignments where DeliveryResource.userId matches the signed-in developer. */
export async function listMyAssignments(
  prisma: PrismaClient,
  userId: string,
) {
  const resource = await prisma.deliveryResource.findUnique({
    where: { userId },
  })
  if (!resource) {
    return { resource: null, assignments: [] as const }
  }

  const plans = await prisma.deliveryPlan.findMany({
    where: {
      resourceId: resource.id,
      status: { in: ['ASSIGNED', 'COMPLETED'] },
    },
    include: {
      flow: {
        select: {
          id: true,
          flowKey: true,
          name: true,
          platform: true,
          requestType: true,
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
      allocation: true,
      assignedBy: { select: { id: true, name: true, email: true } },
      executionCycles: {
        where: { status: 'ACTIVE' },
        orderBy: { cycleNumber: 'desc' },
        take: 1,
        include: {
          escalations: {
            where: { isActive: true, status: { not: 'RESOLVED' } },
            select: { id: true, status: true, origin: true },
          },
        },
      },
    },
    orderBy: { plannedStartDate: 'asc' },
  })

  const activePlans = plans.filter((plan) => {
    const cycle = plan.executionCycles[0] ?? null
    return isActiveDeveloperAssignment({
      planStatus: plan.status,
      cycle: cycle
        ? {
            id: cycle.id,
            stage: cycle.stage,
            version: cycle.version,
            isBlocked: cycle.isBlocked,
            interruptedStage: cycle.interruptedStage,
            status: cycle.status,
            escalations: cycle.escalations,
          }
        : null,
    })
  })

  return {
    resource: {
      id: resource.id,
      displayName: resource.displayName,
      dailyCapacityHours: resource.dailyCapacityHours,
    },
    assignments: activePlans.map((plan) => {
      const cycle = plan.executionCycles[0] ?? null
      const projectTitle = projectTitleFromValues(plan.request.projectValues)
      return {
        planId: plan.id,
        status: plan.status,
        plannedStartDate: plan.plannedStartDate
          ? formatDateOnly(plan.plannedStartDate)
          : null,
        plannedCompletionDate: plan.plannedCompletionDate
          ? formatDateOnly(plan.plannedCompletionDate)
          : null,
        approvedEffortHours: plan.approvedEffortHours,
        goLiveFeasible: plan.goLiveFeasible,
        flow: plan.flow,
        request: {
          id: plan.request.id,
          publicId: plan.request.publicId,
          status: plan.request.status,
          projectTitle,
        },
        assignedBy: plan.assignedBy,
        assignedAt: plan.assignedAt,
        allocationId: plan.allocation?.id ?? null,
        jiraKey: plan.flow.jiraRecord?.issueKey ?? null,
        execution: cycle
          ? {
              cycleId: cycle.id,
              stage: cycle.stage,
              version: cycle.version,
              isBlocked: cycle.isBlocked,
              interruptedStage: cycle.interruptedStage,
              allowedActions: allowedDeveloperActions(
                cycle.stage,
                cycle.isBlocked,
              ),
              activeEscalation: cycle.escalations[0] ?? null,
            }
          : null,
      }
    }),
  }
}

/**
 * Assigned delivery plans visible to Development Lead (and other
 * canReadSubmitted roles when routed with that permission).
 */
export async function listLeadDeliveryWork(prisma: PrismaClient) {
  const plans = await prisma.deliveryPlan.findMany({
    where: { status: { in: ['ASSIGNED', 'COMPLETED'] } },
    include: {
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
          jiraRecord: { select: { issueKey: true, status: true } },
        },
      },
      request: {
        select: {
          id: true,
          publicId: true,
          status: true,
          approvedAt: true,
          projectValues: true,
          requester: { select: { id: true, name: true, email: true } },
        },
      },
      assignedBy: { select: { id: true, name: true, email: true } },
      executionCycles: {
        where: { status: 'ACTIVE' },
        orderBy: { cycleNumber: 'desc' },
        take: 1,
        include: {
          escalations: {
            where: { isActive: true, status: { not: 'RESOLVED' } },
            select: { id: true, status: true, origin: true },
          },
        },
      },
    },
    orderBy: [{ plannedStartDate: 'asc' }, { assignedAt: 'desc' }],
  })

  const activePlans = plans.filter((plan) => {
    const cycle = plan.executionCycles[0] ?? null
    return isActiveLeadDeliveryWork({
      planStatus: plan.status,
      cycle: cycle
        ? {
            id: cycle.id,
            stage: cycle.stage,
            version: cycle.version,
            isBlocked: cycle.isBlocked,
            interruptedStage: cycle.interruptedStage,
            status: cycle.status,
            escalations: cycle.escalations,
          }
        : null,
    })
  })

  return {
    assignments: activePlans.map((plan) => {
      const cycle = plan.executionCycles[0] ?? null
      const projectTitle = projectTitleFromValues(plan.request.projectValues)
      return {
        planId: plan.id,
        status: plan.status,
        plannedStartDate: plan.plannedStartDate
          ? formatDateOnly(plan.plannedStartDate)
          : null,
        plannedCompletionDate: plan.plannedCompletionDate
          ? formatDateOnly(plan.plannedCompletionDate)
          : null,
        approvedEffortHours: plan.approvedEffortHours,
        goLiveFeasible: plan.goLiveFeasible,
        targetGoLiveDate: plan.targetGoLiveDate
          ? formatDateOnly(plan.targetGoLiveDate)
          : null,
        resource: plan.resource,
        flow: plan.flow,
        request: {
          ...plan.request,
          projectTitle,
        },
        assignedBy: plan.assignedBy,
        assignedAt: plan.assignedAt,
        jiraKey: plan.flow.jiraRecord?.issueKey ?? null,
        execution: cycle
          ? {
              cycleId: cycle.id,
              stage: cycle.stage,
              version: cycle.version,
              isBlocked: cycle.isBlocked,
              interruptedStage: cycle.interruptedStage,
              activeEscalation: cycle.escalations[0] ?? null,
            }
          : null,
      }
    }),
  }
}

export { allowedOpsActions }
