import type {
  IntegrationPlatform,
  Prisma,
} from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import type { ResourceMatchInput } from './matching.js'
import { formatDateOnly, toDateOnly } from './working-calendar.js'

type Db = PrismaClient | Prisma.TransactionClient

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

function asString(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (value == null) return null
  return String(value)
}

export interface FlowPlanningInputs {
  requestId: string
  publicId: string
  requestStatus: string
  flowId: string
  flowKey: string
  flowName: string
  technology: IntegrationPlatform
  requestType: string
  approvedEstimationVersion: number
  approvedEffortHours: number
  targetGoLiveDate: string | null
  projectCode: string | null
  expectedBusinessLogic: string | null
  architectAssessment: {
    solutionApproach: string | null
    assumptions: string | null
    dependencies: string | null
    risksConstraints: string | null
  } | null
  resourcesForMatching: ResourceMatchInput[]
  deliveryPlan: {
    id: string
    status: string
    resourceId: string | null
    plannedStartDate: string | null
    plannedCompletionDate: string | null
    planningJustification: string | null
    assignedAt: string | null
  } | null
}

export async function loadBlockedRangesForResources(
  prisma: Db,
  resourceIds: string[],
) {
  if (resourceIds.length === 0) {
    return {
      allocations: [] as Array<{
        resourceId: string
        startDate: Date
        endDate: Date
      }>,
      unavailability: [] as Array<{
        resourceId: string
        startDate: Date
        endDate: Date
      }>,
    }
  }

  const [allocations, unavailability] = await Promise.all([
    prisma.resourceAllocation.findMany({
      where: { resourceId: { in: resourceIds } },
      select: {
        resourceId: true,
        startDate: true,
        endDate: true,
      },
    }),
    prisma.resourceUnavailability.findMany({
      where: { resourceId: { in: resourceIds } },
      select: {
        resourceId: true,
        startDate: true,
        endDate: true,
      },
    }),
  ])

  return { allocations, unavailability }
}

export function buildResourceMatchInputs(
  resources: Array<{
    id: string
    displayName: string
    isActive: boolean
    dailyCapacityHours: number
    skills: Array<{
      technology: IntegrationPlatform
      proficiency: 'INTERMEDIATE' | 'ADVANCED'
    }>
  }>,
  allocations: Array<{ resourceId: string; startDate: Date; endDate: Date }>,
  unavailability: Array<{
    resourceId: string
    startDate: Date
    endDate: Date
  }>,
): ResourceMatchInput[] {
  return resources.map((resource) => {
    const blockedRanges = [
      ...allocations
        .filter((a) => a.resourceId === resource.id)
        .map((a) => ({
          startDate: toDateOnly(a.startDate),
          endDate: toDateOnly(a.endDate),
        })),
      ...unavailability
        .filter((u) => u.resourceId === resource.id)
        .map((u) => ({
          startDate: toDateOnly(u.startDate),
          endDate: toDateOnly(u.endDate),
        })),
    ]
    return {
      id: resource.id,
      displayName: resource.displayName,
      isActive: resource.isActive,
      dailyCapacityHours: resource.dailyCapacityHours,
      skills: resource.skills,
      blockedRanges,
    }
  })
}

/**
 * Load approved flow context + active resources for deterministic matching.
 */
export async function loadFlowPlanningInputs(
  prisma: Db,
  flowId: string,
): Promise<FlowPlanningInputs> {
  const flow = await prisma.intakeFlow.findUnique({
    where: { id: flowId },
    include: {
      assessment: true,
      deliveryPlan: true,
      request: {
        include: {
          estimationPackages: {
            where: { status: 'APPROVED' },
            orderBy: { version: 'desc' },
            take: 1,
            include: {
              snapshots: true,
            },
          },
        },
      },
    },
  })

  if (!flow || flow.request.isEvaluation) {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }

  const request = flow.request
  if (
    request.status !== 'READY_FOR_DELIVERY_PLANNING' &&
    request.status !== 'ASSIGNED_FOR_DELIVERY'
  ) {
    throw Object.assign(
      new Error('Request is not ready for delivery planning'),
      { statusCode: 409, code: 'INVALID_STATE' },
    )
  }

  if (request.approvedEstimationVersion == null) {
    throw Object.assign(new Error('Request has no approved estimate'), {
      statusCode: 409,
      code: 'MISSING_APPROVAL',
    })
  }

  const approvedPackage =
    request.estimationPackages.find(
      (pkg) => pkg.version === request.approvedEstimationVersion,
    ) ?? request.estimationPackages[0]

  if (!approvedPackage) {
    throw Object.assign(new Error('Approved estimation package not found'), {
      statusCode: 409,
      code: 'MISSING_APPROVAL',
    })
  }

  const snapshot = approvedPackage.snapshots.find((s) => s.flowId === flow.id)
  if (!snapshot) {
    throw Object.assign(
      new Error('Approved estimation snapshot not found for this flow'),
      { statusCode: 409, code: 'MISSING_SNAPSHOT' },
    )
  }

  if (flow.platform !== 'OIC' && flow.platform !== 'OMFT') {
    throw Object.assign(
      new Error('Flow technology must be OIC or OMFT for delivery planning'),
      { statusCode: 409, code: 'INVALID_TECHNOLOGY' },
    )
  }

  const projectValues = asRecord(request.projectValues)
  const resources = await prisma.deliveryResource.findMany({
    where: { isActive: true },
    include: { skills: true },
    orderBy: { displayName: 'asc' },
  })
  const resourceIds = resources.map((r) => r.id)
  const blocked = await loadBlockedRangesForResources(prisma, resourceIds)

  return {
    requestId: request.id,
    publicId: request.publicId,
    requestStatus: request.status,
    flowId: flow.id,
    flowKey: flow.flowKey,
    flowName: flow.name,
    technology: flow.platform,
    requestType: flow.requestType,
    approvedEstimationVersion: request.approvedEstimationVersion,
    approvedEffortHours: snapshot.totalHours,
    targetGoLiveDate: asString(projectValues.expectedGoLiveDate),
    projectCode: asString(projectValues.projectCode),
    expectedBusinessLogic: asString(projectValues.expectedBusinessLogic),
    architectAssessment: flow.assessment
      ? {
          solutionApproach: flow.assessment.solutionApproach,
          assumptions: flow.assessment.assumptions,
          dependencies: flow.assessment.dependencies,
          risksConstraints: flow.assessment.risksConstraints,
        }
      : snapshot
        ? {
            solutionApproach: snapshot.solutionApproach,
            assumptions: snapshot.assumptions,
            dependencies: snapshot.dependencies,
            risksConstraints: snapshot.risksConstraints,
          }
        : null,
    resourcesForMatching: buildResourceMatchInputs(
      resources,
      blocked.allocations,
      blocked.unavailability,
    ),
    deliveryPlan: flow.deliveryPlan
      ? {
          id: flow.deliveryPlan.id,
          status: flow.deliveryPlan.status,
          resourceId: flow.deliveryPlan.resourceId,
          plannedStartDate: flow.deliveryPlan.plannedStartDate
            ? formatDateOnly(flow.deliveryPlan.plannedStartDate)
            : null,
          plannedCompletionDate: flow.deliveryPlan.plannedCompletionDate
            ? formatDateOnly(flow.deliveryPlan.plannedCompletionDate)
            : null,
          planningJustification: flow.deliveryPlan.planningJustification,
          assignedAt: flow.deliveryPlan.assignedAt
            ? flow.deliveryPlan.assignedAt.toISOString()
            : null,
        }
      : null,
  }
}

export { asRecord, asString }
