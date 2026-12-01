/**
 * Build 12 Refinement 2 — browser + API validation for Operations assistance
 * workflow and developer assignment lifecycle filtering.
 */
import { chromium } from 'playwright'
import { randomBytes } from 'node:crypto'
import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { hashPassword } from '../src/modules/auth/password.js'
import { ensurePublishedTemplate } from '../src/modules/intake/template-service.js'
import {
  completeDevelopment,
  ensureExecutionCycleOnAssignment,
} from '../src/modules/delivery/execution-service.js'
import {
  developerConfirmResolution,
  listLeadEscalations,
  opsStillBlocked,
  opsVerifyResolution,
  repairOpenOpsAssistanceRouting,
  requestOpsAssistance,
} from '../src/modules/delivery/escalation-service.js'
import { listMyAssignments } from '../src/modules/delivery/developer-assignments.js'
import type { AuthUser } from '../src/modules/auth/permissions.js'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001'

async function enterAs(
  page: import('playwright').Page,
  personaPattern: RegExp,
) {
  await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
  const options = page.getByRole('option')
  await options.first().waitFor({ timeout: 20000 })
  const count = await options.count()
  let matched = false
  for (let i = 0; i < count; i += 1) {
    const option = options.nth(i)
    const text = (await option.innerText()).trim()
    if (personaPattern.test(text)) {
      await option.click()
      matched = true
      break
    }
  }
  if (!matched) {
    throw new Error(`Persona not found for ${personaPattern}`)
  }
  await page.getByRole('button', { name: /Enter Workspace/i }).click()
  await page.waitForURL(/\/(dashboard|my-assignments|operations-work|escalations|admin)/, {
    timeout: 20000,
  })
}

async function main() {
  const env = loadEnv()
  const prisma = createPrismaClient(env.DATABASE_URL)
  const report: {
    ok: boolean
    checks: Record<string, boolean>
    errors: string[]
    fixturePublicIds: string[]
  } = {
    ok: false,
    checks: {},
    errors: [],
    fixturePublicIds: [],
  }
  const createdUserIds: string[] = []
  const createdRequestIds: string[] = []
  const createdResourceIds: string[] = []
  const suffix = randomBytes(3).toString('hex')

  try {
    const repairs = await repairOpenOpsAssistanceRouting(prisma)
    report.checks.openOpsEscalationRepairRan = true
    report.checks.openOpsEscalationRepairClean = repairs.length === 0

    const passwordHash = await hashPassword(randomBytes(12).toString('hex'))
    const developerUser = await prisma.user.create({
      data: {
        email: `b12r2-dev-${suffix}@test.operateflow.local`,
        name: `B12R2 Dev ${suffix}`,
        role: 'DEVELOPER',
        passwordHash,
        isActive: true,
      },
    })
    const leadUser = await prisma.user.create({
      data: {
        email: `b12r2-lead-${suffix}@test.operateflow.local`,
        name: `B12R2 Lead ${suffix}`,
        role: 'DEVELOPMENT_LEAD',
        passwordHash,
        isActive: true,
      },
    })
    const opsUser = await prisma.user.create({
      data: {
        email: `b12r2-ops-${suffix}@test.operateflow.local`,
        name: `B12R2 Ops ${suffix}`,
        role: 'OPERATIONS_LEAD',
        passwordHash,
        isActive: true,
      },
    })
    const requester = await prisma.user.create({
      data: {
        email: `b12r2-req-${suffix}@test.operateflow.local`,
        name: `B12R2 Req ${suffix}`,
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

    const actor = (
      user: { id: string; email: string; name: string },
      role: AuthUser['role'],
    ): AuthUser => ({
      id: user.id,
      email: user.email,
      name: user.name,
      role,
      isActive: true,
      canAccessObservability: false,
    })
    const developer = actor(developerUser, 'DEVELOPER')
    const lead = actor(leadUser, 'DEVELOPMENT_LEAD')
    const ops = actor(opsUser, 'OPERATIONS_LEAD')

    const template = await ensurePublishedTemplate(prisma)

    const resource = await prisma.deliveryResource.create({
      data: {
        userId: developerUser.id,
        displayName: `B12R2 Dev ${suffix}`,
        isActive: true,
        dailyCapacityHours: 6,
        skills: {
          create: [
            { technology: 'OIC', proficiency: 'ADVANCED' },
            { technology: 'OMFT', proficiency: 'ADVANCED' },
          ],
        },
      },
    })
    createdResourceIds.push(resource.id)

    async function seedFlow(platform: 'OIC' | 'OMFT') {
      const publicId = `OF-REQ-B12R2-${platform}-${suffix}`
      report.fixturePublicIds.push(publicId)
      const request = await prisma.intakeRequest.create({
        data: {
          publicId,
          status: 'ASSIGNED_FOR_DELIVERY',
          templateId: template.id,
          templateVersion: template.version,
          requesterId: requester.id,
          projectValues: {
            projectName: `B12R2 ${platform} ${suffix}`,
            projectCode: `B12R2-${platform}-${suffix}`,
          },
          approvedEstimationVersion: 1,
          approvedTotalHours: 30,
        },
      })
      createdRequestIds.push(request.id)

      const flow = await prisma.intakeFlow.create({
        data: {
          requestId: request.id,
          flowKey: `FT-${platform}`,
          name: `${platform} Flow`,
          platform,
          requestType: 'NEW',
          sortOrder: 0,
          assessmentStatus: 'ESTIMATED',
        },
      })
      const plan = await prisma.deliveryPlan.create({
        data: {
          requestId: request.id,
          flowId: flow.id,
          status: 'ASSIGNED',
          approvedEstimationVersion: 1,
          approvedEffortHours: 30,
          resourceId: resource.id,
          plannedStartDate: new Date('2026-12-01T00:00:00.000Z'),
          plannedCompletionDate: new Date('2026-12-12T00:00:00.000Z'),
          assignedById: leadUser.id,
          assignedAt: new Date(),
        },
      })
      await prisma.resourceAllocation.create({
        data: {
          resourceId: resource.id,
          kind: 'DELIVERY_ASSIGNMENT',
          title: `${publicId} / ${flow.flowKey}`,
          startDate: new Date('2026-12-01T00:00:00.000Z'),
          endDate: new Date('2026-12-20T00:00:00.000Z'),
          allocatedHours: 30,
          technology: platform,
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
      await prisma.deliveryExecutionCycle.update({
        where: { id: cycle.id },
        data: {
          stage: 'UNIT_TESTING_IN_PROGRESS',
          version: 3,
        },
      })
      return { request, flow, plan, cycle }
    }

    const oic = await seedFlow('OIC')
    const omft = await seedFlow('OMFT')

    const handed = await completeDevelopment(prisma, {
      cycleId: oic.cycle.id,
      expectedVersion: 3,
      actor: developer,
    })
    report.checks.oicHandoverStage = handed.stage === 'READY_FOR_SIT'
    const allocAfterHandover = await prisma.resourceAllocation.findUniqueOrThrow({
      where: { deliveryPlanId: oic.plan.id },
    })
    report.checks.oicCapacityReleased =
      allocAfterHandover.endDate.getTime() <=
      (handed.handedOverAt?.getTime() ?? 0) + 24 * 60 * 60 * 1000

    let assignments = await listMyAssignments(prisma, developer.id)
    report.checks.oicRemovedAfterHandover = !assignments.assignments.some(
      (a) => a.flow.id === oic.flow.id,
    )
    report.checks.omftStillAssigned = assignments.assignments.some(
      (a) => a.flow.id === omft.flow.id,
    )

    await prisma.deliveryExecutionCycle.update({
      where: { id: oic.cycle.id },
      data: {
        stage: 'SIT_IN_PROGRESS',
        operationsOwnerId: ops.id,
      },
    })

    const escalation = await requestOpsAssistance(prisma, env, {
      cycleId: oic.cycle.id,
      actor: ops,
      technicalDescription:
        'SIT payload validation rejects optional null account codes from the source system.',
      correlationId: `b12r3-assist-${suffix}`,
    })
    report.checks.opsAssistStartsAtDeveloper =
      escalation.status === 'AWAITING_DEVELOPER_VERIFICATION'
    const leadQueue = await listLeadEscalations(prisma)
    report.checks.leadDoesNotSeeOpsAssist = !leadQueue.some(
      (e) => e.id === escalation.id,
    )

    assignments = await listMyAssignments(prisma, developer.id)
    report.checks.devSeesAssistWhenActionable = assignments.assignments.some(
      (a) => a.flow.id === oic.flow.id,
    )

    const submitted = await developerConfirmResolution(prisma, env, {
      escalationId: escalation.id,
      actor: developer,
      notes:
        'Updated SIT harness coercion for blank account codes and retested successfully.',
      correlationId: `b12r3-submit-${suffix}`,
    })
    report.checks.awaitingOpsVerification =
      submitted.status === 'AWAITING_OPS_VERIFICATION'

    assignments = await listMyAssignments(prisma, developer.id)
    report.checks.devRemovedAfterSubmit = !assignments.assignments.some(
      (a) => a.flow.id === oic.flow.id,
    )

    await opsStillBlocked(prisma, {
      escalationId: escalation.id,
      actor: ops,
      notes: 'Legacy blank account code still fails in the XYZ case.',
    })
    let current = await prisma.deliveryEscalation.findUniqueOrThrow({
      where: { id: escalation.id },
    })
    report.checks.unsuccessfulReturnsToDeveloper =
      current.status === 'AWAITING_DEVELOPER_VERIFICATION'

    await developerConfirmResolution(prisma, env, {
      escalationId: escalation.id,
      actor: developer,
      notes: 'Whitespace trim added; XYZ blank account code now passes SIT.',
      correlationId: `b12r3-submit-2-${suffix}`,
    })
    const accepted = await opsVerifyResolution(prisma, env, {
      escalationId: escalation.id,
      actor: ops,
      notes: 'Verified. Accepting resolution.',
      correlationId: `b12r3-accept-${suffix}`,
    })
    report.checks.resolutionAccepted = accepted.status === 'RESOLVED'
    const resumed = await prisma.deliveryExecutionCycle.findUniqueOrThrow({
      where: { id: oic.cycle.id },
    })
    report.checks.opsStageResumed =
      resumed.stage === 'SIT_IN_PROGRESS' && !resumed.isBlocked
    // Lead actor retained for fixture completeness; Ops assistance does not use Lead.
    void lead

    const browser = await chromium.launch({ headless: true })
    try {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
      })
      page.on('pageerror', (error) =>
        report.errors.push(`pageerror: ${error.message}`),
      )

      await enterAs(page, /development lead/i)
      await page.goto(`${APP_URL}/escalations`, { waitUntil: 'networkidle' })
      const escalationsBody = await page.locator('body').innerText()
      report.checks.leadUiQueueLabels =
        /Awaiting Development Lead/i.test(escalationsBody) ||
        /No escalations/i.test(escalationsBody)

      await enterAs(page, /developer/i)
      await page.goto(`${APP_URL}/my-assignments`, { waitUntil: 'networkidle' })
      const assignmentsBody = await page.locator('body').innerText()
      report.checks.devUiNoBlankStageForComplete =
        !/OF-REQ-00033[\s\S]{0,160}\n\s*—/.test(assignmentsBody) &&
        !assignmentsBody.includes('OF-REQ-00033')
      report.checks.devUiHasAssignmentsHeading =
        /My Assignments|No assignments|Delivery work/i.test(assignmentsBody)

      await enterAs(page, /operations lead/i)
      await page.goto(`${APP_URL}/operations-work`, { waitUntil: 'networkidle' })
      report.checks.opsUiLoaded =
        (await page.locator('body').innerText()).length > 20

      const health = await fetch(`${API_URL}/api/v1/health`)
      const ready = await fetch(`${API_URL}/api/v1/ready`)
      report.checks.apiHealth = health.ok
      report.checks.apiReady = ready.ok
    } finally {
      await browser.close()
    }

    report.ok = Object.values(report.checks).every(Boolean)
  } catch (error) {
    report.errors.push(error instanceof Error ? error.message : String(error))
    report.ok = false
  } finally {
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
      await prisma.deliveryResource
        .delete({ where: { id } })
        .catch(() => undefined)
    }
    for (const id of createdUserIds) {
      await prisma.session
        .deleteMany({ where: { userId: id } })
        .catch(() => undefined)
      await prisma.user.delete({ where: { id } }).catch(() => undefined)
    }
    await prisma.$disconnect()
  }

  console.log(JSON.stringify(report, null, 2))
  if (!report.ok) process.exit(1)
}

main()
