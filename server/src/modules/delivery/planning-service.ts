import type { PrismaClient } from '../../db/prisma.js'
import { isBrowserValidationFixture } from '../demo-data/test-artifacts.js'
import { matchDeliveryResources } from './matching.js'
import { loadFlowPlanningInputs } from './planning-context.js'
import {
  findEarliestFeasibleSchedule,
  DEFAULT_DAILY_CAPACITY_HOURS,
} from './scheduling.js'
import {
  businessToday,
  formatDateOnly,
  nextWorkingDay,
  toDateOnly,
} from './working-calendar.js'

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

/** Approved requests that still have at least one unplanned flow. */
export async function listPlanningQueue(prisma: PrismaClient) {
  const requests = await prisma.intakeRequest.findMany({
    where: {
      isEvaluation: false,
      status: {
        in: ['READY_FOR_DELIVERY_PLANNING', 'ASSIGNED_FOR_DELIVERY'],
      },
    },
    include: {
      requester: { select: { id: true, name: true, email: true } },
      flows: {
        include: {
          deliveryPlan: true,
          jiraRecord: { select: { issueKey: true } },
          assessment: {
            select: {
              totalHours: true,
              solutionApproach: true,
            },
          },
        },
        orderBy: { sortOrder: 'asc' },
      },
      estimationPackages: {
        where: { status: 'APPROVED' },
        orderBy: { version: 'desc' },
        take: 1,
        include: { snapshots: true },
      },
    },
    orderBy: { approvedAt: 'asc' },
  })

  return requests
    .map((request) => {
      if (isBrowserValidationFixture(request.projectValues)) return null
      const pkg = request.estimationPackages[0] ?? null
      const unplannedFlows = request.flows.filter(
        (flow) => !flow.deliveryPlan || flow.deliveryPlan.status !== 'ASSIGNED',
      )
      if (unplannedFlows.length === 0) return null

      const projectValues = asRecord(request.projectValues)
      return {
        id: request.id,
        publicId: request.publicId,
        status: request.status,
        approvedAt: request.approvedAt,
        approvedEstimationVersion: request.approvedEstimationVersion,
        approvedTotalHours: request.approvedTotalHours,
        projectName: asString(projectValues.projectName),
        projectCode: asString(projectValues.projectCode),
        expectedGoLiveDate: asString(projectValues.expectedGoLiveDate),
        requester: request.requester,
        unplannedFlowCount: unplannedFlows.length,
        totalFlowCount: request.flows.length,
        flows: unplannedFlows.map((flow) => {
          const snapshot = pkg?.snapshots.find((s) => s.flowId === flow.id)
          return {
            id: flow.id,
            flowKey: flow.flowKey,
            name: flow.name,
            platform: flow.platform,
            requestType: flow.requestType,
            jiraIssueKey: flow.jiraRecord?.issueKey ?? null,
            approvedEffortHours: snapshot?.totalHours ?? flow.assessment?.totalHours ?? null,
            deliveryPlanStatus: flow.deliveryPlan?.status ?? 'UNPLANNED',
          }
        }),
      }
    })
    .filter((item): item is NonNullable<typeof item> => item != null)
}

export async function getPlanningContext(
  prisma: PrismaClient,
  flowId: string,
) {
  const planning = await loadFlowPlanningInputs(prisma, flowId)
  const candidates = matchDeliveryResources({
    technology: planning.technology,
    effortHours: planning.approvedEffortHours,
    targetGoLiveDate: planning.targetGoLiveDate,
    resources: planning.resourcesForMatching,
  })

  const recommendation =
    await prisma.deliveryPlanningRecommendation.findUnique({
      where: { flowId },
    })

  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: planning.requestId },
    include: {
      requester: { select: { id: true, name: true, email: true } },
      flows: {
        include: { deliveryPlan: true },
        orderBy: { sortOrder: 'asc' },
      },
    },
  })

  const projectValues = asRecord(request.projectValues)
  const selectedResourceId = planning.deliveryPlan?.resourceId ?? null
  const deterministicTopId = candidates[0]?.resourceId ?? null
  const aiRecommendedId = recommendation?.recommendedResourceId ?? null
  const aiRecommendationFresh =
    recommendation?.aiGenerationStatus === 'GENERATED' &&
    aiRecommendedId != null &&
    candidates.some((candidate) => candidate.resourceId === aiRecommendedId)
  const topRecommendedId = aiRecommendationFresh
    ? aiRecommendedId
    : deterministicTopId

  return {
    request: {
      id: request.id,
      publicId: request.publicId,
      status: request.status,
      approvedEstimationVersion: request.approvedEstimationVersion,
      approvedTotalHours: request.approvedTotalHours,
      approvedAt: request.approvedAt,
      projectName: asString(projectValues.projectName),
      projectCode: asString(projectValues.projectCode),
      expectedGoLiveDate: asString(projectValues.expectedGoLiveDate),
      expectedBusinessLogic: asString(projectValues.expectedBusinessLogic),
      requester: request.requester,
      flows: request.flows.map((f) => ({
        id: f.id,
        flowKey: f.flowKey,
        name: f.name,
        platform: f.platform,
        deliveryPlanStatus: f.deliveryPlan?.status ?? 'UNPLANNED',
        assignedResourceId: f.deliveryPlan?.resourceId ?? null,
      })),
    },
    flow: {
      id: planning.flowId,
      flowKey: planning.flowKey,
      name: planning.flowName,
      technology: planning.technology,
      requestType: planning.requestType,
      approvedEffortHours: planning.approvedEffortHours,
      approvedEstimationVersion: planning.approvedEstimationVersion,
      deliveryPlan: planning.deliveryPlan,
    },
    architectAssessment: planning.architectAssessment,
    candidates,
    recommendation: recommendation
      ? {
          id: recommendation.id,
          aiGenerationStatus: recommendation.aiGenerationStatus,
          aiGenerationError: recommendation.aiGenerationError,
          recommendedResourceId: recommendation.recommendedResourceId,
          recommendationExplanation: recommendation.recommendationExplanation,
          considerations: recommendation.considerations,
          risksOrDependencies: recommendation.risksOrDependencies,
          promptVersion: recommendation.promptVersion,
          model: recommendation.model,
          generatedAt: recommendation.generatedAt,
          candidateContextHash: recommendation.candidateContextHash,
        }
      : null,
    selection: {
      selectedResourceId,
      recommendedResourceId: topRecommendedId,
      requiresJustification:
        selectedResourceId != null &&
        topRecommendedId != null &&
        selectedResourceId !== topRecommendedId,
      isAssigned: planning.deliveryPlan?.status === 'ASSIGNED',
    },
  }
}

export async function previewSchedule(
  prisma: PrismaClient,
  input: {
    flowId: string
    resourceId: string
    plannedStartDate?: string | null
  },
) {
  const planning = await loadFlowPlanningInputs(prisma, input.flowId)
  const resourceInput = planning.resourcesForMatching.find(
    (r) => r.id === input.resourceId,
  )
  if (!resourceInput || !resourceInput.isActive) {
    throw Object.assign(new Error('Resource is not eligible'), {
      statusCode: 409,
      code: 'RESOURCE_INELIGIBLE',
    })
  }
  const skill = resourceInput.skills.find(
    (s) => s.technology === planning.technology,
  )
  if (!skill) {
    throw Object.assign(
      new Error('Resource lacks the required technology skill'),
      { statusCode: 409, code: 'RESOURCE_INELIGIBLE' },
    )
  }

  const earliest = nextWorkingDay(
    input.plannedStartDate?.trim()
      ? input.plannedStartDate
      : businessToday(),
  )

  const schedule = findEarliestFeasibleSchedule({
    effortHours: planning.approvedEffortHours,
    dailyCapacityHours: resourceInput.dailyCapacityHours,
    earliestStart: earliest,
    blockedRanges: resourceInput.blockedRanges,
  })

  if (!schedule) {
    throw Object.assign(new Error('No feasible schedule from the requested start'), {
      statusCode: 409,
      code: 'SCHEDULE_INFEASIBLE',
    })
  }

  let goLiveFeasible = true
  const goLiveRaw = planning.targetGoLiveDate?.trim()
  if (
    goLiveRaw &&
    goLiveRaw.toUpperCase() !== 'TBD' &&
    goLiveRaw !== '__UNKNOWN__' &&
    goLiveRaw.toUpperCase() !== 'UNKNOWN'
  ) {
    try {
      const goLive = toDateOnly(goLiveRaw)
      goLiveFeasible = schedule.endDate.getTime() <= goLive.getTime()
    } catch {
      goLiveFeasible = true
    }
  }

  return {
    resourceId: input.resourceId,
    resourceName: resourceInput.displayName,
    proficiency: skill.proficiency,
    dailyCapacityHours: resourceInput.dailyCapacityHours,
    plannedStartDate: formatDateOnly(schedule.startDate),
    plannedCompletionDate: formatDateOnly(schedule.endDate),
    workingDays: schedule.workingDays,
    allocatedHours: schedule.allocatedHours,
    goLiveFeasible,
    targetGoLiveDate: planning.targetGoLiveDate,
    approvedEffortHours: planning.approvedEffortHours,
  }
}

export async function getDeliveryDashboardStats(prisma: PrismaClient) {
  const today = businessToday()
  const [
    readyRequests,
    assignedRequests,
    availableResources,
    upcomingPlans,
  ] = await Promise.all([
    prisma.intakeRequest.findMany({
      where: {
        isEvaluation: false,
        status: 'READY_FOR_DELIVERY_PLANNING',
      },
      select: { id: true, projectValues: true },
    }),
    prisma.intakeRequest.findMany({
      where: {
        isEvaluation: false,
        status: 'ASSIGNED_FOR_DELIVERY',
      },
      select: { id: true, projectValues: true },
    }),
    prisma.deliveryResource.count({ where: { isActive: true } }),
    prisma.deliveryPlan.findMany({
      where: {
        status: 'ASSIGNED',
        plannedStartDate: { gte: today },
        request: { isEvaluation: false },
      },
      include: {
        resource: { select: { id: true, displayName: true } },
        flow: { select: { id: true, flowKey: true, name: true, platform: true } },
        request: { select: { id: true, publicId: true, projectValues: true } },
      },
      orderBy: { plannedStartDate: 'asc' },
      take: 40,
    }),
  ])

  const readyCount = readyRequests.filter(
    (row) => !isBrowserValidationFixture(row.projectValues),
  ).length
  const assignedCount = assignedRequests.filter(
    (row) => !isBrowserValidationFixture(row.projectValues),
  ).length
  const filteredUpcoming = upcomingPlans
    .filter((plan) => !isBrowserValidationFixture(plan.request.projectValues))
    .slice(0, 20)

  return {
    readyForPlanningCount: readyCount,
    assignedForDeliveryCount: assignedCount,
    availableResourceCount: availableResources,
    upcomingPlannedDeliveries: filteredUpcoming.map((plan) => ({
      planId: plan.id,
      publicId: plan.request.publicId,
      flowKey: plan.flow.flowKey,
      flowName: plan.flow.name,
      technology: plan.flow.platform,
      resourceName: plan.resource?.displayName ?? null,
      plannedStartDate: plan.plannedStartDate
        ? formatDateOnly(plan.plannedStartDate)
        : null,
      plannedCompletionDate: plan.plannedCompletionDate
        ? formatDateOnly(plan.plannedCompletionDate)
        : null,
    })),
    defaultDailyCapacityHours: DEFAULT_DAILY_CAPACITY_HOURS,
  }
}
