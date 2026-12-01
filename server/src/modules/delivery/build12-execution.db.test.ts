import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPrismaClient } from '../../db/prisma.js'
import type { AuthUser } from '../auth/permissions.js'
import { hashPassword } from '../auth/password.js'
import { ensurePublishedTemplate } from '../intake/template-service.js'
import {
  completeDevelopment,
  ensureExecutionCycleOnAssignment,
  startDevelopment,
  startUnitTesting,
} from './execution-service.js'
import {
  developerConfirmResolution,
  developerStillBlocked,
  leadProvideGuidance,
  listLeadEscalations,
  opsStillBlocked,
  opsVerifyResolution,
  reportDeveloperBlocker,
  requestOpsAssistance,
  toBusinessView,
  toOperationsView,
  toTechnicalView,
} from './escalation-service.js'
import { listMyAssignments } from './developer-assignments.js'
import {
  ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED,
} from './delivery-escalation-schema.js'
import type { Env } from '../../config/env.js'

const testEnv: Env = {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: 3001,
  DATABASE_URL:
    process.env.DATABASE_URL ??
    'postgresql://operateflow:operateflow_dev_password@127.0.0.1:5432/operateflow?schema=public',
  LOG_LEVEL: 'silent',
  CORS_ORIGIN: 'http://127.0.0.1:5173',
  SESSION_SECRET: 'test-session-secret-operateflow-32chars!!',
  SESSION_TTL_HOURS: 12,
  COOKIE_SECURE: false,
  AUTH_MODE: 'local',
  OPENAI_API_KEY: '',
  OPENAI_PRIMARY_MODEL: 'gpt-6.2-sol',
  OPENAI_CLASSIFIER_MODEL: 'gpt-6-luna',
  OPENAI_REASONING_EFFORT: 'low',
  OPENAI_CLASSIFIER_REASONING_EFFORT: 'none',
  OPENAI_MAX_OUTPUT_TOKENS: 1800,
  OPENAI_TIMEOUT_MS: 60000,
  OPENAI_MAX_RETRIES: 1,
  OPENAI_USD_TO_CAD: 1.39,
}

describe('Build 12 delivery execution (isolated fixtures)', () => {
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  const createdUserIds: string[] = []
  const createdRequestIds: string[] = []
  const createdResourceIds: string[] = []

  let developer: AuthUser
  let lead: AuthUser
  let ops: AuthUser
  let resourceId = ''
  let requestId = ''
  let flowId = ''
  let planId = ''
  let cycleId = ''

  beforeAll(async () => {
    const passwordHash = await hashPassword(
      randomBytes(16).toString('base64url'),
    )
    const suffix = randomBytes(4).toString('hex')

    const developerUser = await prisma.user.create({
      data: {
        email: `b12-dev-${suffix}@test.operateflow.local`,
        name: 'B12 Developer',
        role: 'DEVELOPER',
        passwordHash,
        isActive: true,
      },
    })
    const leadUser = await prisma.user.create({
      data: {
        email: `b12-lead-${suffix}@test.operateflow.local`,
        name: 'B12 Lead',
        role: 'DEVELOPMENT_LEAD',
        passwordHash,
        isActive: true,
      },
    })
    const opsUser = await prisma.user.create({
      data: {
        email: `b12-ops-${suffix}@test.operateflow.local`,
        name: 'B12 Ops',
        role: 'OPERATIONS_LEAD',
        passwordHash,
        isActive: true,
      },
    })
    const requester = await prisma.user.create({
      data: {
        email: `b12-req-${suffix}@test.operateflow.local`,
        name: 'B12 Requester',
        role: 'REQUESTER',
        passwordHash,
        isActive: true,
      },
    })
    createdUserIds.push(
      developerUser.id,
      leadUser.id,
      opsUser.id,
      requester.id,
    )

    developer = {
      id: developerUser.id,
      email: developerUser.email,
      name: developerUser.name,
      role: 'DEVELOPER',
      isActive: true,
      canAccessObservability: false,
    }
    lead = {
      id: leadUser.id,
      email: leadUser.email,
      name: leadUser.name,
      role: 'DEVELOPMENT_LEAD',
      isActive: true,
      canAccessObservability: false,
    }
    ops = {
      id: opsUser.id,
      email: opsUser.email,
      name: opsUser.name,
      role: 'OPERATIONS_LEAD',
      isActive: true,
      canAccessObservability: false,
    }

    const resource = await prisma.deliveryResource.create({
      data: {
        userId: developerUser.id,
        displayName: `B12 Dev ${suffix}`,
        isActive: true,
        dailyCapacityHours: 6,
        skills: {
          create: [{ technology: 'OIC', proficiency: 'ADVANCED' }],
        },
      },
    })
    resourceId = resource.id
    createdResourceIds.push(resource.id)

    const template = await ensurePublishedTemplate(prisma)

    const request = await prisma.intakeRequest.create({
      data: {
        publicId: `OF-REQ-B12-${suffix}`,
        status: 'ASSIGNED_FOR_DELIVERY',
        templateId: template.id,
        templateVersion: template.version,
        requesterId: requester.id,
        projectValues: {
          projectName: `Synthetic Build12 ${suffix}`,
          projectCode: `B12-${suffix}`,
        },
        approvedEstimationVersion: 1,
        approvedTotalHours: 40,
      },
    })
    requestId = request.id
    createdRequestIds.push(request.id)

    const flow = await prisma.intakeFlow.create({
      data: {
        requestId: request.id,
        flowKey: 'FLOW-1',
        name: 'Synthetic Flow',
        platform: 'OIC',
        requestType: 'NEW',
        sortOrder: 0,
        assessmentStatus: 'ESTIMATED',
      },
    })
    flowId = flow.id

    const plan = await prisma.deliveryPlan.create({
      data: {
        requestId: request.id,
        flowId: flow.id,
        status: 'ASSIGNED',
        approvedEstimationVersion: 1,
        approvedEffortHours: 40,
        resourceId: resource.id,
        plannedStartDate: new Date('2026-12-01T00:00:00.000Z'),
        plannedCompletionDate: new Date('2026-12-15T00:00:00.000Z'),
        assignedById: leadUser.id,
        assignedAt: new Date(),
      },
    })
    planId = plan.id

    await prisma.resourceAllocation.create({
      data: {
        resourceId: resource.id,
        kind: 'DELIVERY_ASSIGNMENT',
        title: `${request.publicId} / FLOW-1`,
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: new Date('2026-12-20T00:00:00.000Z'),
        allocatedHours: 40,
        technology: 'OIC',
        requestId: request.id,
        flowId: flow.id,
        deliveryPlanId: plan.id,
        isDemoResetEligible: true,
      },
    })

    const cycle = await ensureExecutionCycleOnAssignment(prisma, {
      requestId: request.id,
      flowId: flow.id,
      deliveryPlanId: plan.id,
      developerResourceId: resource.id,
      isDemoResetEligible: true,
    })
    cycleId = cycle.id
  })

  afterAll(async () => {
    for (const id of createdRequestIds) {
      await prisma.deliveryEscalationAiCommunication
        .deleteMany({ where: { escalation: { requestId: id } } })
        .catch(() => undefined)
      await prisma.deliveryEscalationEvent
        .deleteMany({ where: { escalation: { requestId: id } } })
        .catch(() => undefined)
      await prisma.deliveryEscalation
        .deleteMany({ where: { requestId: id } })
        .catch(() => undefined)
      await prisma.deliveryExecutionCycle
        .deleteMany({ where: { requestId: id } })
        .catch(() => undefined)
      await prisma.resourceAllocation
        .deleteMany({ where: { requestId: id } })
        .catch(() => undefined)
      await prisma.deliveryPlan
        .deleteMany({ where: { requestId: id } })
        .catch(() => undefined)
      await prisma.requestHistoryEvent
        .deleteMany({ where: { requestId: id } })
        .catch(() => undefined)
      await prisma.stagingComment
        .deleteMany({ where: { requestId: id } })
        .catch(() => undefined)
      await prisma.jiraStg
        .deleteMany({ where: { requestId: id } })
        .catch(() => undefined)
      await prisma.serviceNowStg
        .deleteMany({ where: { requestId: id } })
        .catch(() => undefined)
      await prisma.intakeFlow
        .deleteMany({ where: { requestId: id } })
        .catch(() => undefined)
      await prisma.intakeRequest.delete({ where: { id } }).catch(() => undefined)
    }
    for (const id of createdResourceIds) {
      await prisma.deliveryResourceSkill
        .deleteMany({ where: { resourceId: id } })
        .catch(() => undefined)
      await prisma.deliveryResource.delete({ where: { id } }).catch(() => undefined)
    }
    for (const id of createdUserIds) {
      await prisma.session.deleteMany({ where: { userId: id } }).catch(() => undefined)
      await prisma.user.delete({ where: { id } }).catch(() => undefined)
    }
    await prisma.$disconnect()
  })

  it('advances developer stages with optimistic concurrency', async () => {
    const started = await startDevelopment(prisma, {
      cycleId,
      expectedVersion: 1,
      actor: developer,
    })
    expect(started.stage).toBe('DEVELOPMENT_IN_PROGRESS')
    expect(started.version).toBe(2)

    await expect(
      startDevelopment(prisma, {
        cycleId,
        expectedVersion: 1,
        actor: developer,
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })

    const testing = await startUnitTesting(prisma, {
      cycleId,
      expectedVersion: 2,
      actor: developer,
    })
    expect(testing.stage).toBe('UNIT_TESTING_IN_PROGRESS')
    expect(testing.version).toBe(3)
  })

  it('blocks stage completion while escalation is active and preserves stage', async () => {
    const cycleBefore = await prisma.deliveryExecutionCycle.findUniqueOrThrow({
      where: { id: cycleId },
    })
    expect(cycleBefore.stage).toBe('UNIT_TESTING_IN_PROGRESS')

    const escalation = await reportDeveloperBlocker(prisma, testEnv, {
      cycleId,
      actor: developer,
      technicalDescription:
        'Unit test harness cannot reach the ERP sandbox endpoint after credential rotation.',
      correlationId: `b12-test-${Date.now()}`,
    })
    expect(escalation.status).toBe('AWAITING_LEAD_RESPONSE')

    const blocked = await prisma.deliveryExecutionCycle.findUniqueOrThrow({
      where: { id: cycleId },
    })
    expect(blocked.isBlocked).toBe(true)
    expect(blocked.stage).toBe('UNIT_TESTING_IN_PROGRESS')
    expect(blocked.interruptedStage).toBe('UNIT_TESTING_IN_PROGRESS')

    await expect(
      completeDevelopment(prisma, {
        cycleId,
        expectedVersion: blocked.version,
        actor: developer,
      }),
    ).rejects.toMatchObject({ code: 'FLOW_BLOCKED' })

    await leadProvideGuidance(prisma, testEnv, {
      escalationId: escalation.id,
      actor: lead,
      guidance:
        'Use the sandbox vault credential labeled ERP-UAT and retry the harness.',
      correlationId: `b12-guide-${Date.now()}`,
    })

    await developerConfirmResolution(prisma, testEnv, {
      escalationId: escalation.id,
      actor: developer,
      notes: 'Harness passes with the vault credential.',
      correlationId: `b12-confirm-${Date.now()}`,
    })

    const cleared = await prisma.deliveryExecutionCycle.findUniqueOrThrow({
      where: { id: cycleId },
    })
    expect(cleared.isBlocked).toBe(false)
    expect(cleared.stage).toBe('UNIT_TESTING_IN_PROGRESS')
  })

  it('hands over to ops on development complete and rejects stale cycles', async () => {
    const cycle = await prisma.deliveryExecutionCycle.findUniqueOrThrow({
      where: { id: cycleId },
    })
    const completed = await completeDevelopment(prisma, {
      cycleId,
      expectedVersion: cycle.version,
      actor: developer,
    })
    expect(completed.stage).toBe('READY_FOR_SIT')
    expect(completed.operationsOwnerId).toBeTruthy()
    const owner = await prisma.user.findUniqueOrThrow({
      where: { id: completed.operationsOwnerId! },
    })
    expect(owner.role).toBe('OPERATIONS_LEAD')
    expect(completed.handedOverAt).toBeTruthy()
    void ops

    const allocation = await prisma.resourceAllocation.findUniqueOrThrow({
      where: { deliveryPlanId: planId },
    })
    expect(allocation.endDate.getTime()).toBeLessThanOrEqual(
      completed.handedOverAt!.getTime() + 24 * 60 * 60 * 1000,
    )

    await prisma.deliveryExecutionCycle.update({
      where: { id: cycleId },
      data: { status: 'RESET', resetAt: new Date() },
    })

    await expect(
      startSitSafe(cycle.version + 1),
    ).rejects.toMatchObject({ code: 'STALE_CYCLE' })
  })

  async function startSitSafe(expectedVersion: number) {
    const { startSit } = await import('./execution-service.js')
    return startSit(prisma, {
      cycleId,
      expectedVersion,
      actor: ops,
    })
  }

  it('projects technical vs business escalation views', async () => {
    // Create a fresh cycle on a second flow for projection-only checks.
    const flow2 = await prisma.intakeFlow.create({
      data: {
        requestId,
        flowKey: 'FLOW-2',
        name: 'Projection Flow',
        platform: 'OIC',
        requestType: 'NEW',
        sortOrder: 1,
        assessmentStatus: 'ESTIMATED',
      },
    })
    const plan2 = await prisma.deliveryPlan.create({
      data: {
        requestId,
        flowId: flow2.id,
        status: 'ASSIGNED',
        approvedEstimationVersion: 1,
        approvedEffortHours: 20,
        resourceId,
        plannedStartDate: new Date('2026-12-01T00:00:00.000Z'),
        plannedCompletionDate: new Date('2026-12-08T00:00:00.000Z'),
      },
    })
    const cycle2 = await ensureExecutionCycleOnAssignment(prisma, {
      requestId,
      flowId: flow2.id,
      deliveryPlanId: plan2.id,
      developerResourceId: resourceId,
    })
    await prisma.deliveryExecutionCycle.update({
      where: { id: cycle2.id },
      data: { stage: 'DEVELOPMENT_IN_PROGRESS' },
    })

    const escalation = await reportDeveloperBlocker(prisma, testEnv, {
      cycleId: cycle2.id,
      actor: developer,
      technicalDescription: 'Projection technical body with stack detail.',
      correlationId: `b12-proj-${Date.now()}`,
    })

    const full = await prisma.deliveryEscalation.findUniqueOrThrow({
      where: { id: escalation.id },
      include: {
        events: true,
        aiCommunications: true,
        reporter: { select: { id: true, name: true, email: true, role: true } },
        assignedDeveloper: {
          select: { id: true, name: true, email: true, role: true },
        },
        executionCycle: {
          select: {
            id: true,
            stage: true,
            isBlocked: true,
            interruptedStage: true,
          },
        },
        flow: { select: { id: true, flowKey: true, name: true } },
        request: { select: { id: true, publicId: true, status: true } },
      },
    })

    const technical = toTechnicalView(full)
    const business = toBusinessView(full)
    expect(technical.events[0]?.technicalBody).toContain('stack detail')
    expect(business.events[0]).not.toHaveProperty('technicalBody')
    expect(business.aiCommunications[0]?.businessUpdate).toBeTruthy()
  })

  it('routes operations assistance directly to Developer then Ops verification', async () => {
    const flowOps = await prisma.intakeFlow.create({
      data: {
        requestId,
        flowKey: 'FLOW-OPS',
        name: 'Ops Assist Flow',
        platform: 'OMFT',
        requestType: 'NEW',
        sortOrder: 2,
        assessmentStatus: 'ESTIMATED',
      },
    })
    const planOps = await prisma.deliveryPlan.create({
      data: {
        requestId,
        flowId: flowOps.id,
        status: 'ASSIGNED',
        approvedEstimationVersion: 1,
        approvedEffortHours: 24,
        resourceId,
        plannedStartDate: new Date('2026-12-01T00:00:00.000Z'),
        plannedCompletionDate: new Date('2026-12-08T00:00:00.000Z'),
      },
    })
    const cycleOps = await ensureExecutionCycleOnAssignment(prisma, {
      requestId,
      flowId: flowOps.id,
      deliveryPlanId: planOps.id,
      developerResourceId: resourceId,
    })
    await prisma.deliveryExecutionCycle.update({
      where: { id: cycleOps.id },
      data: {
        stage: 'SIT_IN_PROGRESS',
        handedOverAt: new Date(),
        operationsOwnerId: ops.id,
      },
    })

    const beforeAssignments = await listMyAssignments(prisma, developer.id)
    expect(
      beforeAssignments.assignments.some((a) => a.flow.id === flowOps.id),
    ).toBe(false)

    await expect(
      requestOpsAssistance(prisma, testEnv, {
        cycleId: cycleOps.id,
        actor: ops,
        technicalDescription: 'too short',
        correlationId: `b12-ops-short-${Date.now()}`,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' })

    const escalation = await requestOpsAssistance(prisma, testEnv, {
      cycleId: cycleOps.id,
      actor: ops,
      technicalDescription:
        'SIT mapping rejects optional null customer codes that Production still sends.',
      correlationId: `b12-ops-assist-${Date.now()}`,
    })
    expect(escalation.status).toBe('AWAITING_DEVELOPER_VERIFICATION')
    expect(escalation.origin).toBe('OPERATIONS_ASSISTANCE')
    expect(escalation.assignedDeveloperUserId).toBe(developer.id)

    const leadQueue = await listLeadEscalations(prisma)
    expect(leadQueue.some((row) => row.id === escalation.id)).toBe(false)

    await expect(
      leadProvideGuidance(prisma, testEnv, {
        escalationId: escalation.id,
        actor: lead,
        guidance: 'Should not be accepted for ops assistance origin.',
        correlationId: `b12-ops-bad-guide-${Date.now()}`,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ORIGIN' })

    const duringDevAction = await listMyAssignments(prisma, developer.id)
    expect(
      duringDevAction.assignments.some((a) => a.flow.id === flowOps.id),
    ).toBe(true)

    await expect(
      developerConfirmResolution(prisma, testEnv, {
        escalationId: escalation.id,
        actor: developer,
        notes: 'short',
        correlationId: `b12-ops-short-notes-${Date.now()}`,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' })

    // Developer may request more details from Operations.
    await developerStillBlocked(prisma, {
      escalationId: escalation.id,
      actor: developer,
      notes: 'Need the exact SIT payload sample that still carries blank codes.',
    })
    const awaitingOpsDetails = await prisma.deliveryEscalation.findUniqueOrThrow({
      where: { id: escalation.id },
    })
    expect(awaitingOpsDetails.status).toBe('AWAITING_OPS_VERIFICATION')

    await opsStillBlocked(prisma, {
      escalationId: escalation.id,
      actor: ops,
      notes:
        'Attached sample: customerCode is an empty string for legacy XYZ records.',
    })
    const backToDev = await prisma.deliveryEscalation.findUniqueOrThrow({
      where: { id: escalation.id },
    })
    expect(backToDev.status).toBe('AWAITING_DEVELOPER_VERIFICATION')

    const submitted = await developerConfirmResolution(prisma, testEnv, {
      escalationId: escalation.id,
      actor: developer,
      notes:
        'Updated the SIT harness to coerce blank customer codes to null and retested successfully.',
      correlationId: `b12-ops-submit-${Date.now()}`,
    })
    expect(submitted.status).toBe('AWAITING_OPS_VERIFICATION')

    const afterSubmitAssignments = await listMyAssignments(prisma, developer.id)
    expect(
      afterSubmitAssignments.assignments.some((a) => a.flow.id === flowOps.id),
    ).toBe(false)

    const full = await prisma.deliveryEscalation.findUniqueOrThrow({
      where: { id: escalation.id },
      include: {
        events: true,
        aiCommunications: true,
        reporter: { select: { id: true, name: true, email: true, role: true } },
        assignedDeveloper: {
          select: { id: true, name: true, email: true, role: true },
        },
        executionCycle: {
          select: {
            id: true,
            stage: true,
            isBlocked: true,
            interruptedStage: true,
          },
        },
        flow: { select: { id: true, flowKey: true, name: true } },
        request: { select: { id: true, publicId: true, status: true } },
      },
    })
    const opsView = toOperationsView(full)
    expect(opsView.events.some((e) => e.kind === 'LEAD_GUIDANCE')).toBe(false)
    expect(
      opsView.events.some((e) => e.kind === 'DEVELOPER_CONFIRMED_RESOLUTION'),
    ).toBe(false)
    expect(
      full.events.find((e) => e.kind === 'DEVELOPER_CONFIRMED_RESOLUTION')
        ?.businessBody,
    ).toBe(ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED)

    await opsStillBlocked(prisma, {
      escalationId: escalation.id,
      actor: ops,
      notes: 'Customer code still fails for legacy XYZ blank payload.',
    })
    const returned = await prisma.deliveryEscalation.findUniqueOrThrow({
      where: { id: escalation.id },
    })
    expect(returned.status).toBe('AWAITING_DEVELOPER_VERIFICATION')

    await developerConfirmResolution(prisma, testEnv, {
      escalationId: escalation.id,
      actor: developer,
      notes:
        'Whitespace-only codes now coerce to null; XYZ blank payload passes SIT.',
      correlationId: `b12-ops-submit-2-${Date.now()}`,
    })

    const accepted = await opsVerifyResolution(prisma, testEnv, {
      escalationId: escalation.id,
      actor: ops,
      notes: 'Verified in SIT. Accepting resolution.',
      correlationId: `b12-ops-accept-${Date.now()}`,
    })
    expect(accepted.status).toBe('RESOLVED')
    expect(accepted.isActive).toBe(false)

    const resumed = await prisma.deliveryExecutionCycle.findUniqueOrThrow({
      where: { id: cycleOps.id },
    })
    expect(resumed.isBlocked).toBe(false)
    expect(resumed.stage).toBe('SIT_IN_PROGRESS')
    expect(resumed.interruptedStage).toBeNull()

    // Developer-originated still-blocked returns to Lead (regression).
    await prisma.deliveryExecutionCycle.update({
      where: { id: cycleOps.id },
      data: { stage: 'DEVELOPMENT_IN_PROGRESS', isBlocked: false },
    })
    const blocker = await reportDeveloperBlocker(prisma, testEnv, {
      cycleId: cycleOps.id,
      actor: developer,
      technicalDescription:
        'Sandbox certificate expired during unit-test retry after ops assist.',
      correlationId: `b12-blocker-reg-${Date.now()}`,
    })
    await leadProvideGuidance(prisma, testEnv, {
      escalationId: blocker.id,
      actor: lead,
      guidance: 'Install the renewed sandbox certificate and retry.',
      correlationId: `b12-blocker-guide-${Date.now()}`,
    })
    await developerStillBlocked(prisma, {
      escalationId: blocker.id,
      actor: developer,
      notes: 'Renewed certificate is not yet trusted by the local JVM truststore.',
    })
    const still = await prisma.deliveryEscalation.findUniqueOrThrow({
      where: { id: blocker.id },
    })
    expect(still.status).toBe('AWAITING_LEAD_RESPONSE')
  })
})
