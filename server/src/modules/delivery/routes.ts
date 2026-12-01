import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { permissionsFor, type AuthUser } from '../auth/permissions.js'
import { confirmAssignment } from './assignment-service.js'
import {
  listLeadDeliveryWork,
  listMyAssignments,
  projectTitleFromValues,
} from './developer-assignments.js'
import {
  completeDelivery,
  completeDevelopment,
  completeSit,
  completeUat,
  confirmProductionDeployed,
  getExecutionDetail,
  listOpsWorkQueue,
  returnToDevelopment,
  startDevelopment,
  startSit,
  startUnitTesting,
  startUat,
} from './execution-service.js'
import {
  allowedDeveloperActions,
  allowedOpsActions,
  blockedActionReason,
  expectedDeveloperPrimaryAction,
  expectedDeveloperSecondaryActions,
  expectedOpsPrimaryAction,
} from './execution-stages.js'
import { formatDateOnly } from './working-calendar.js'
import {
  developerConfirmResolution,
  developerStillBlocked,
  getEscalationForUser,
  leadProvideGuidance,
  listLeadEscalations,
  opsStillBlocked,
  opsVerifyResolution,
  reportDeveloperBlocker,
  requestOpsAssistance,
} from './escalation-service.js'
import { ensureDeliveryPlanningGeneration } from './planning-generation.js'
import {
  getDeliveryDashboardStats,
  getPlanningContext,
  listPlanningQueue,
  previewSchedule,
} from './planning-service.js'
import {
  getResource,
  listResources,
  updateResource,
} from './resource-service.js'
import { getDeliverySchedule } from './schedule-service.js'

const assignBodySchema = z.object({
  resourceId: z.string().min(1),
  plannedStartDate: z.string().min(1),
  planningJustification: z.string().optional().nullable(),
  estimationVersion: z.number().int().positive(),
})

const previewBodySchema = z.object({
  resourceId: z.string().min(1),
  plannedStartDate: z.string().optional().nullable(),
})

const aiBodySchema = z.object({
  forceRegenerate: z.boolean().optional(),
})

const resourcePatchSchema = z.object({
  dailyCapacityHours: z.number().positive().optional(),
  isActive: z.boolean().optional(),
  skills: z
    .array(
      z.object({
        technology: z.enum(['OIC', 'OMFT']),
        proficiency: z.enum(['INTERMEDIATE', 'ADVANCED']),
      }),
    )
    .optional(),
  unavailability: z
    .array(
      z.object({
        id: z.string().optional(),
        startDate: z.string(),
        endDate: z.string(),
        reason: z.string(),
        delete: z.boolean().optional(),
      }),
    )
    .optional(),
})

const transitionBodySchema = z.object({
  expectedVersion: z.number().int().positive(),
  notes: z.string().optional().nullable(),
})

const blockerBodySchema = z.object({
  technicalDescription: z.string().min(8),
})

const guidanceBodySchema = z.object({
  guidance: z.string().min(8),
})

const verificationBodySchema = z.object({
  notes: z.string().optional().nullable(),
})

async function assertDeveloperOwnsCycle(
  prisma: PrismaClient,
  cycleId: string,
  userId: string,
) {
  const cycle = await prisma.deliveryExecutionCycle.findUnique({
    where: { id: cycleId },
    include: {
      developerResource: { select: { userId: true } },
    },
  })
  if (!cycle) {
    throw Object.assign(new Error('Execution cycle not found'), {
      statusCode: 404,
    })
  }
  if (cycle.developerResource?.userId !== userId) {
    throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
  }
  return cycle
}

export const deliveryRoutes: FastifyPluginAsync<{
  prisma: PrismaClient
  env: Env
}> = async (app, options) => {
  app.get(
    '/api/v1/delivery/dashboard',
    { preHandler: [app.authenticate] },
    async (request) => {
      const perms = permissionsFor(request.user!)
      if (!perms.canPlanDelivery && !perms.canReadSubmitted) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }
      const dashboard = await getDeliveryDashboardStats(options.prisma)
      const queue = perms.canPlanDelivery
        ? await listPlanningQueue(options.prisma)
        : []
      const resources = await listResources(options.prisma)
      const availableResources = resources.filter(
        (r) => r.isActive && r.availableNow,
      )
      return {
        dashboard: {
          ...dashboard,
          readyForDeliveryPlanning: queue.slice(0, 10),
          availableResources: availableResources.slice(0, 10).map((r) => ({
            id: r.id,
            displayName: r.displayName,
            skills: r.skills,
            dailyCapacityHours: r.dailyCapacityHours,
            nextAvailableDate: r.nextAvailableDate,
          })),
          counts: {
            readyForDeliveryPlanning: dashboard.readyForPlanningCount,
            assignedForDelivery: dashboard.assignedForDeliveryCount,
            availableResources: availableResources.length,
            upcomingPlannedDeliveries:
              dashboard.upcomingPlannedDeliveries.length,
          },
        },
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/delivery/planning-queue',
    {
      preHandler: [app.requirePermission((p) => p.canPlanDelivery)],
    },
    async (request) => {
      const items = await listPlanningQueue(options.prisma)
      return { items, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/delivery/flows/:flowId/planning',
    {
      preHandler: [app.requirePermission((p) => p.canPlanDelivery)],
    },
    async (request) => {
      const params = z.object({ flowId: z.string().min(1) }).parse(request.params)
      let planning = await getPlanningContext(options.prisma, params.flowId)

      const status = planning.recommendation?.aiGenerationStatus
      if (
        planning.candidates.length > 0 &&
        (!status ||
          status === 'NOT_GENERATED' ||
          status === 'FAILED' ||
          status === 'STALE')
      ) {
        await ensureDeliveryPlanningGeneration(options.prisma, options.env, {
          flowId: params.flowId,
          actorId: request.user!.id,
          correlationId: request.requestId,
        })
        planning = await getPlanningContext(options.prisma, params.flowId)
      }

      return { planning, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/delivery/flows/:flowId/planning/ai',
    {
      preHandler: [app.requirePermission((p) => p.canPlanDelivery)],
    },
    async (request) => {
      const params = z.object({ flowId: z.string().min(1) }).parse(request.params)
      const body = aiBodySchema.parse(request.body ?? {})
      const generation = await ensureDeliveryPlanningGeneration(
        options.prisma,
        options.env,
        {
          flowId: params.flowId,
          actorId: request.user!.id,
          correlationId: request.requestId,
          forceRegenerate: body.forceRegenerate === true,
        },
      )
      const planning = await getPlanningContext(options.prisma, params.flowId)
      return {
        generation: {
          skipped: generation.skipped,
          reason: generation.reason,
          status: generation.recommendation?.aiGenerationStatus,
        },
        planning,
        requestId: request.requestId,
      }
    },
  )

  app.post(
    '/api/v1/delivery/flows/:flowId/planning/preview',
    {
      preHandler: [app.requirePermission((p) => p.canPlanDelivery)],
    },
    async (request) => {
      const params = z.object({ flowId: z.string().min(1) }).parse(request.params)
      const body = previewBodySchema.parse(request.body ?? {})
      const preview = await previewSchedule(options.prisma, {
        flowId: params.flowId,
        resourceId: body.resourceId,
        plannedStartDate: body.plannedStartDate,
      })
      return { preview, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/delivery/flows/:flowId/assign',
    {
      preHandler: [app.requirePermission((p) => p.canPlanDelivery)],
    },
    async (request) => {
      const params = z.object({ flowId: z.string().min(1) }).parse(request.params)
      const body = assignBodySchema.parse(request.body ?? {})
      const assignment = await confirmAssignment(options.prisma, {
        flowId: params.flowId,
        user: request.user!,
        resourceId: body.resourceId,
        plannedStartDate: body.plannedStartDate,
        planningJustification: body.planningJustification,
        estimationVersion: body.estimationVersion,
        isDemoResetEligible: options.env.AUTH_MODE === 'demo',
      })
      return { assignment, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/delivery/schedule',
    { preHandler: [app.authenticate] },
    async (request) => {
      const perms = permissionsFor(request.user!)
      if (!perms.canPlanDelivery && !perms.canReadSubmitted) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }
      const query = z
        .object({
          from: z.string().optional(),
          to: z.string().optional(),
          technology: z.enum(['OIC', 'OMFT']).optional(),
          resourceId: z.string().optional(),
        })
        .parse(request.query)
      const { businessToday, addWorkingDays, formatDateOnly } = await import(
        './working-calendar.js'
      )
      const from = query.from ?? formatDateOnly(businessToday())
      const to =
        query.to ?? formatDateOnly(addWorkingDays(businessToday(), 27))
      const schedule = await getDeliverySchedule(options.prisma, {
        from,
        to,
        technology: query.technology,
        resourceId: query.resourceId,
      })
      return { schedule, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/resources',
    { preHandler: [app.authenticate] },
    async (request) => {
      const perms = permissionsFor(request.user!)
      if (!perms.canPlanDelivery && !perms.canReadSubmitted) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }
      const query = z
        .object({
          q: z.string().optional(),
          technology: z.enum(['OIC', 'OMFT']).optional(),
        })
        .parse(request.query)
      let resources = await listResources(options.prisma, { q: query.q })
      if (query.technology) {
        resources = resources.filter((r) =>
          r.skills.some((s) => s.technology === query.technology),
        )
      }
      return { resources, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/resources/:id',
    { preHandler: [app.authenticate] },
    async (request) => {
      const perms = permissionsFor(request.user!)
      if (!perms.canPlanDelivery && !perms.canReadSubmitted) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const resource = await getResource(options.prisma, params.id)
      return { resource, requestId: request.requestId }
    },
  )

  app.patch(
    '/api/v1/resources/:id',
    {
      preHandler: [app.requirePermission((p) => p.canPlanDelivery)],
    },
    async (request) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = resourcePatchSchema.parse(request.body ?? {})
      const resource = await updateResource(options.prisma, {
        id: params.id,
        dailyCapacityHours: body.dailyCapacityHours,
        isActive: body.isActive,
        skills: body.skills,
        unavailability: body.unavailability
          ?.filter((row) => !row.delete)
          .map((row) => ({
            startDate: row.startDate,
            endDate: row.endDate,
            reason: row.reason,
          })),
      })
      return { resource, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/delivery/my-assignments',
    { preHandler: [app.authenticate] },
    async (request) => {
      const user = request.user!
      const perms = permissionsFor(user)
      if (!perms.canExecuteDelivery) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }
      const result = await listMyAssignments(options.prisma, user.id)
      const items = result.assignments.map((a) => ({
        planId: a.planId,
        requestId: a.request.id,
        flowId: a.flow.id,
        title: a.request.projectTitle ?? a.request.publicId,
        projectTitle: a.request.projectTitle,
        flowName: a.flow.name,
        platform: a.flow.platform,
        requestType: a.flow.requestType,
        publicId: a.request.publicId,
        approvedEffortHours: a.approvedEffortHours,
        plannedStartDate: a.plannedStartDate,
        plannedCompletionDate: a.plannedCompletionDate,
        status: a.status,
        resourceName: result.resource?.displayName ?? null,
        jiraKey: a.jiraKey,
        executionStage: a.execution?.stage ?? null,
        isBlocked: a.execution?.isBlocked ?? false,
        cycleId: a.execution?.cycleId ?? null,
        cycleVersion: a.execution?.version ?? null,
        allowedActions: a.execution?.allowedActions ?? [],
        activeEscalation: a.execution?.activeEscalation ?? null,
      }))
      return {
        resource: result.resource,
        items,
        assignments: result.assignments,
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/delivery/lead-work',
    { preHandler: [app.authenticate] },
    async (request) => {
      const user = request.user!
      const perms = permissionsFor(user)
      if (
        !perms.canHandleEscalations &&
        !perms.canPlanDelivery &&
        user.role !== 'ADMINISTRATOR'
      ) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }
      const result = await listLeadDeliveryWork(options.prisma)
      const items = result.assignments.map((a) => ({
        planId: a.planId,
        requestId: a.request.id,
        flowId: a.flow.id,
        title: a.request.projectTitle ?? a.request.publicId,
        projectTitle: a.request.projectTitle,
        flowName: a.flow.name,
        platform: a.flow.platform,
        publicId: a.request.publicId,
        snowNumber: null as string | null,
        jiraKey: a.jiraKey,
        resourceName: a.resource?.displayName ?? null,
        resourceUserId: a.resource?.userId ?? null,
        approvedEffortHours: a.approvedEffortHours,
        plannedStartDate: a.plannedStartDate,
        plannedCompletionDate: a.plannedCompletionDate,
        targetGoLiveDate: a.targetGoLiveDate,
        solutionApproach: null as string | null,
        executionStage: a.execution?.stage ?? null,
        isBlocked: a.execution?.isBlocked ?? false,
        cycleId: a.execution?.cycleId ?? null,
        activeEscalation: a.execution?.activeEscalation ?? null,
      }))
      return {
        items,
        assignments: result.assignments,
        requestId: request.requestId,
      }
    },
  )

  app.get(
    '/api/v1/delivery/ops-work',
    {
      preHandler: [app.requirePermission((p) => p.canExecuteOperations)],
    },
    async (request) => {
      const cycles = await listOpsWorkQueue(options.prisma, request.user!.id)
      const items = cycles.map((cycle) => {
        const projectTitle = projectTitleFromValues(
          cycle.deliveryPlan.request.projectValues,
        )
        return {
          cycleId: cycle.id,
          version: cycle.version,
          stage: cycle.stage,
          isBlocked: cycle.isBlocked,
          planId: cycle.deliveryPlanId,
          requestId: cycle.requestId,
          flowId: cycle.flowId,
          publicId: cycle.deliveryPlan.request.publicId,
          title: projectTitle ?? cycle.deliveryPlan.request.publicId,
          projectTitle,
          flowName: cycle.deliveryPlan.flow.name,
          platform: cycle.deliveryPlan.flow.platform,
          jiraKey: cycle.deliveryPlan.flow.jiraRecord?.issueKey ?? null,
          resourceName: cycle.deliveryPlan.resource?.displayName ?? null,
          allowedActions: allowedOpsActions(cycle.stage, cycle.isBlocked),
          activeEscalation: cycle.escalations[0] ?? null,
          handedOverAt: cycle.handedOverAt,
        }
      })
      return { items, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/delivery/lead-escalations',
    {
      preHandler: [app.requirePermission((p) => p.canHandleEscalations)],
    },
    async (request) => {
      const escalations = await listLeadEscalations(options.prisma)
      const items = escalations.map((e) => ({
        escalationId: e.id,
        status: e.status,
        origin: e.origin,
        interruptedStage: e.interruptedStage,
        requestId: e.request.id,
        publicId: e.request.publicId,
        title:
          projectTitleFromValues(e.request.projectValues) ?? e.request.publicId,
        flowId: e.flow.id,
        flowName: e.flow.name,
        platform: e.flow.platform,
        reporter: e.reporter,
        assignedDeveloper: e.assignedDeveloper,
        cycleId: e.executionCycle.id,
        stage: e.executionCycle.stage,
        isBlocked: e.executionCycle.isBlocked,
        updatedAt: e.updatedAt,
      }))
      return { items, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/delivery/execution/:cycleId',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = z
        .object({ cycleId: z.string().min(1) })
        .parse(request.params)
      const user = request.user!
      const perms = permissionsFor(user)
      const cycle = await getExecutionDetail(options.prisma, params.cycleId)

      const ownsAsDeveloper =
        cycle.deliveryPlan.resource?.userId === user.id &&
        perms.canExecuteDelivery
      const canOps =
        perms.canExecuteOperations &&
        (cycle.operationsOwnerId === user.id ||
          cycle.operationsOwnerId == null ||
          user.role === 'ADMINISTRATOR')
      const canLead = perms.canHandleEscalations
      const canPlan = perms.canPlanDelivery

      if (!ownsAsDeveloper && !canOps && !canLead && !canPlan) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }

      const projectTitle = projectTitleFromValues(
        cycle.deliveryPlan.request.projectValues,
      )

      return {
        execution: {
          cycleId: cycle.id,
          version: cycle.version,
          stage: cycle.stage,
          status: cycle.status,
          isBlocked: cycle.isBlocked,
          interruptedStage: cycle.interruptedStage,
          handedOverAt: cycle.handedOverAt,
          developmentCompletedAt: cycle.developmentCompletedAt,
          productionDeployedAt: cycle.productionDeployedAt,
          deliveryCompletedAt: cycle.deliveryCompletedAt,
          operationsOwner: cycle.operationsOwner,
          allowedDeveloperActions: allowedDeveloperActions(
            cycle.stage,
            cycle.isBlocked,
          ),
          allowedOpsActions: allowedOpsActions(cycle.stage, cycle.isBlocked),
          expectedDeveloperPrimaryAction: expectedDeveloperPrimaryAction(
            cycle.stage,
          ),
          expectedDeveloperSecondaryActions: expectedDeveloperSecondaryActions(
            cycle.stage,
          ),
          expectedOpsPrimaryAction: expectedOpsPrimaryAction(cycle.stage),
          blockedActionReason: blockedActionReason(
            cycle.stage,
            cycle.isBlocked,
          ),
          plan: {
            planId: cycle.deliveryPlan.id,
            status: cycle.deliveryPlan.status,
            approvedEffortHours: cycle.deliveryPlan.approvedEffortHours,
            plannedStartDate: cycle.deliveryPlan.plannedStartDate
              ? formatDateOnly(cycle.deliveryPlan.plannedStartDate)
              : null,
            plannedCompletionDate: cycle.deliveryPlan.plannedCompletionDate
              ? formatDateOnly(cycle.deliveryPlan.plannedCompletionDate)
              : null,
            targetGoLiveDate: cycle.deliveryPlan.targetGoLiveDate
              ? formatDateOnly(cycle.deliveryPlan.targetGoLiveDate)
              : null,
          },
          flow: cycle.deliveryPlan.flow,
          request: {
            id: cycle.deliveryPlan.request.id,
            publicId: cycle.deliveryPlan.request.publicId,
            status: cycle.deliveryPlan.request.status,
            projectTitle,
            serviceNow: cycle.deliveryPlan.request.serviceNowRecord,
          },
          resource: cycle.deliveryPlan.resource,
          activeEscalation: cycle.escalations[0] ?? null,
        },
        requestId: request.requestId,
      }
    },
  )

  async function runDeveloperTransition(
    user: AuthUser,
    paramsRaw: unknown,
    bodyRaw: unknown,
    requestId: string,
    action:
      | typeof startDevelopment
      | typeof startUnitTesting
      | typeof returnToDevelopment
      | typeof completeDevelopment,
  ) {
    const perms = permissionsFor(user)
    if (!perms.canExecuteDelivery) {
      throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
    }
    const params = z.object({ cycleId: z.string().min(1) }).parse(paramsRaw)
    const body = transitionBodySchema.parse(bodyRaw ?? {})
    if (user.role === 'DEVELOPER') {
      await assertDeveloperOwnsCycle(options.prisma, params.cycleId, user.id)
    }
    const execution = await action(options.prisma, {
      cycleId: params.cycleId,
      expectedVersion: body.expectedVersion,
      actor: user,
      notes: body.notes,
    })
    return { execution, requestId }
  }

  app.post(
    '/api/v1/delivery/execution/:cycleId/start-development',
    { preHandler: [app.authenticate] },
    async (request) =>
      runDeveloperTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        startDevelopment,
      ),
  )
  app.post(
    '/api/v1/delivery/execution/:cycleId/start-unit-testing',
    { preHandler: [app.authenticate] },
    async (request) =>
      runDeveloperTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        startUnitTesting,
      ),
  )
  app.post(
    '/api/v1/delivery/execution/:cycleId/return-to-development',
    { preHandler: [app.authenticate] },
    async (request) =>
      runDeveloperTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        returnToDevelopment,
      ),
  )
  app.post(
    '/api/v1/delivery/execution/:cycleId/complete-development',
    { preHandler: [app.authenticate] },
    async (request) =>
      runDeveloperTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        completeDevelopment,
      ),
  )

  async function runOpsTransition(
    user: AuthUser,
    paramsRaw: unknown,
    bodyRaw: unknown,
    requestId: string,
    action:
      | typeof startSit
      | typeof completeSit
      | typeof startUat
      | typeof completeUat
      | typeof confirmProductionDeployed
      | typeof completeDelivery,
  ) {
    const perms = permissionsFor(user)
    if (!perms.canExecuteOperations) {
      throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
    }
    const params = z.object({ cycleId: z.string().min(1) }).parse(paramsRaw)
    const body = transitionBodySchema.parse(bodyRaw ?? {})
    const execution = await action(options.prisma, {
      cycleId: params.cycleId,
      expectedVersion: body.expectedVersion,
      actor: user,
      notes: body.notes,
    })
    return { execution, requestId }
  }

  app.post(
    '/api/v1/delivery/execution/:cycleId/start-sit',
    { preHandler: [app.authenticate] },
    async (request) =>
      runOpsTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        startSit,
      ),
  )
  app.post(
    '/api/v1/delivery/execution/:cycleId/complete-sit',
    { preHandler: [app.authenticate] },
    async (request) =>
      runOpsTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        completeSit,
      ),
  )
  app.post(
    '/api/v1/delivery/execution/:cycleId/start-uat',
    { preHandler: [app.authenticate] },
    async (request) =>
      runOpsTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        startUat,
      ),
  )
  app.post(
    '/api/v1/delivery/execution/:cycleId/complete-uat',
    { preHandler: [app.authenticate] },
    async (request) =>
      runOpsTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        completeUat,
      ),
  )
  app.post(
    '/api/v1/delivery/execution/:cycleId/confirm-production',
    { preHandler: [app.authenticate] },
    async (request) =>
      runOpsTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        confirmProductionDeployed,
      ),
  )
  app.post(
    '/api/v1/delivery/execution/:cycleId/complete-delivery',
    { preHandler: [app.authenticate] },
    async (request) =>
      runOpsTransition(
        request.user!,
        request.params,
        request.body,
        request.requestId,
        completeDelivery,
      ),
  )

  app.post(
    '/api/v1/delivery/execution/:cycleId/report-blocker',
    { preHandler: [app.authenticate] },
    async (request) => {
      const perms = permissionsFor(request.user!)
      if (!perms.canExecuteDelivery) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }
      const params = z
        .object({ cycleId: z.string().min(1) })
        .parse(request.params)
      const body = blockerBodySchema.parse(request.body ?? {})
      if (request.user!.role === 'DEVELOPER') {
        await assertDeveloperOwnsCycle(
          options.prisma,
          params.cycleId,
          request.user!.id,
        )
      }
      const escalation = await reportDeveloperBlocker(
        options.prisma,
        options.env,
        {
          cycleId: params.cycleId,
          actor: request.user!,
          technicalDescription: body.technicalDescription,
          correlationId: request.requestId,
        },
      )
      return { escalation, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/delivery/execution/:cycleId/request-assistance',
    {
      preHandler: [app.requirePermission((p) => p.canExecuteOperations)],
    },
    async (request) => {
      const params = z
        .object({ cycleId: z.string().min(1) })
        .parse(request.params)
      const body = blockerBodySchema.parse(request.body ?? {})
      const escalation = await requestOpsAssistance(
        options.prisma,
        options.env,
        {
          cycleId: params.cycleId,
          actor: request.user!,
          technicalDescription: body.technicalDescription,
          correlationId: request.requestId,
        },
      )
      return { escalation, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/delivery/escalations/:escalationId',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = z
        .object({ escalationId: z.string().min(1) })
        .parse(request.params)
      const escalation = await getEscalationForUser(
        options.prisma,
        params.escalationId,
        request.user!,
      )
      return { escalation, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/delivery/escalations/:escalationId/guidance',
    {
      preHandler: [app.requirePermission((p) => p.canHandleEscalations)],
    },
    async (request) => {
      const params = z
        .object({ escalationId: z.string().min(1) })
        .parse(request.params)
      const body = guidanceBodySchema.parse(request.body ?? {})
      const escalation = await leadProvideGuidance(
        options.prisma,
        options.env,
        {
          escalationId: params.escalationId,
          actor: request.user!,
          guidance: body.guidance,
          correlationId: request.requestId,
        },
      )
      return { escalation, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/delivery/escalations/:escalationId/developer-confirm',
    { preHandler: [app.authenticate] },
    async (request) => {
      const perms = permissionsFor(request.user!)
      if (!perms.canExecuteDelivery) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }
      const params = z
        .object({ escalationId: z.string().min(1) })
        .parse(request.params)
      const body = verificationBodySchema.parse(request.body ?? {})
      const escalation = await developerConfirmResolution(
        options.prisma,
        options.env,
        {
          escalationId: params.escalationId,
          actor: request.user!,
          notes: body.notes,
          correlationId: request.requestId,
        },
      )
      return { escalation, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/delivery/escalations/:escalationId/developer-still-blocked',
    { preHandler: [app.authenticate] },
    async (request) => {
      const perms = permissionsFor(request.user!)
      if (!perms.canExecuteDelivery) {
        throw Object.assign(new Error('Forbidden'), { statusCode: 403 })
      }
      const params = z
        .object({ escalationId: z.string().min(1) })
        .parse(request.params)
      const body = verificationBodySchema.parse(request.body ?? {})
      const escalation = await developerStillBlocked(options.prisma, {
        escalationId: params.escalationId,
        actor: request.user!,
        notes: body.notes,
      })
      return { escalation, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/delivery/escalations/:escalationId/ops-verify',
    {
      preHandler: [app.requirePermission((p) => p.canExecuteOperations)],
    },
    async (request) => {
      const params = z
        .object({ escalationId: z.string().min(1) })
        .parse(request.params)
      const body = verificationBodySchema.parse(request.body ?? {})
      const escalation = await opsVerifyResolution(
        options.prisma,
        options.env,
        {
          escalationId: params.escalationId,
          actor: request.user!,
          notes: body.notes,
          correlationId: request.requestId,
        },
      )
      return { escalation, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/delivery/escalations/:escalationId/ops-still-blocked',
    {
      preHandler: [app.requirePermission((p) => p.canExecuteOperations)],
    },
    async (request) => {
      const params = z
        .object({ escalationId: z.string().min(1) })
        .parse(request.params)
      const body = verificationBodySchema.parse(request.body ?? {})
      const escalation = await opsStillBlocked(options.prisma, {
        escalationId: params.escalationId,
        actor: request.user!,
        notes: body.notes,
      })
      return { escalation, requestId: request.requestId }
    },
  )
}
