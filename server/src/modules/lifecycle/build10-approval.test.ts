import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import { ensurePublishedTemplate } from '../intake/template-service.js'

const ALLOWED_ORIGIN = 'http://127.0.0.1:5173'

const testEnv: Env = {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: 3001,
  DATABASE_URL:
    process.env.DATABASE_URL ??
    'postgresql://operateflow:operateflow_dev_password@127.0.0.1:5432/operateflow?schema=public',
  LOG_LEVEL: 'silent',
  CORS_ORIGIN: ALLOWED_ORIGIN,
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

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const raw = response.headers['set-cookie']
  if (Array.isArray(raw)) return raw.map(String).join('; ')
  return String(raw ?? '')
}

async function finalizeFlow(
  app: FastifyInstance,
  flowId: string,
  architectCookie: string,
  extras: Record<string, unknown> = {},
) {
  const loaded = await app.inject({
    method: 'GET',
    url: `/api/v1/architect/flows/${flowId}/assessment`,
    headers: { origin: ALLOWED_ORIGIN, cookie: architectCookie },
  })
  expect(loaded.statusCode).toBe(200)
  const assessment = (
    loaded.json() as {
      assessment: {
        discoveryHours: number
        developmentHours: number
        sitHours: number
        uatHours: number
        productionHours: number
      }
    }
  ).assessment

  const response = await app.inject({
    method: 'POST',
    url: `/api/v1/architect/flows/${flowId}/assessment/finalize`,
    headers: { origin: ALLOWED_ORIGIN, cookie: architectCookie },
    payload: {
      confirm: true,
      solutionApproach: 'Deterministic Build10 approach',
      assumptions: '- Stable APIs',
      dependencies: '- ERP access',
      risksConstraints: '- Mapping gaps',
      discoveryHours: assessment.discoveryHours ?? 8,
      developmentHours: assessment.developmentHours ?? 40,
      sitHours: assessment.sitHours ?? 16,
      uatHours: assessment.uatHours ?? 16,
      productionHours: assessment.productionHours ?? 8,
      ...extras,
    },
  })
  return response
}

describe('Build 10 requester approval workflow (isolated)', () => {
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  let app: FastifyInstance
  let requesterCookie = ''
  let architectCookie = ''
  let pmCookie = ''
  let otherRequesterCookie = ''
  let password = 'Build10Test!pass'
  const createdRequestIds: string[] = []
  const createdUserIds: string[] = []

  async function createSubmittedRequest(label: string) {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
    })
    expect(created.statusCode).toBe(200)
    const draft = created.json() as { request: { id: string } }
    const requestId = draft.request.id
    createdRequestIds.push(requestId)

    await prisma.intakeRequest.update({
      where: { id: requestId },
      data: {
        projectValues: {
          projectName: `Build10 ${label}`,
          projectCode: `PRJ-B10-${label}`,
          expectedGoLiveDate: '2027-09-01',
          expectedBusinessLogic: `Business logic for ${label}`,
          _businessLogicResolution: 'PROVIDED',
        },
        completenessPercent: 100,
      },
    })

    const flow = await prisma.intakeFlow.create({
      data: {
        requestId,
        flowKey: 'INT-001',
        name: `${label} Flow`,
        platform: 'OIC',
        requestType: 'NEW',
        sortOrder: 0,
        values: { platform: 'OIC', flowRequestType: 'NEW' },
      },
    })

    const submit = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/submit`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: { confirm: true },
    })
    expect(submit.statusCode).toBe(200)
    return { requestId, flowId: flow.id }
  }

  beforeAll(async () => {
    await prisma.loginRateLimit.deleteMany({})
    await ensurePublishedTemplate(prisma)
    const passwordHash = await hashPassword(password)
    const suffix = Date.now()

    const requester = await prisma.user.create({
      data: {
        email: `build10.req.${suffix}@example.com`,
        name: 'Build10 Requester',
        role: 'REQUESTER',
        passwordHash,
        isActive: true,
      },
    })
    const otherRequester = await prisma.user.create({
      data: {
        email: `build10.other.${suffix}@example.com`,
        name: 'Build10 Other Requester',
        role: 'REQUESTER',
        passwordHash,
        isActive: true,
      },
    })
    const architect = await prisma.user.create({
      data: {
        email: `build10.arch.${suffix}@example.com`,
        name: 'Build10 Architect',
        role: 'SOLUTION_ARCHITECT',
        passwordHash,
        isActive: true,
      },
    })
    const pm = await prisma.user.create({
      data: {
        email: `build10.pm.${suffix}@example.com`,
        name: 'Build10 Project Manager',
        role: 'PROJECT_MANAGER',
        passwordHash,
        isActive: true,
      },
    })
    createdUserIds.push(requester.id, otherRequester.id, architect.id, pm.id)

    const built = await buildApp({ env: testEnv, prisma })
    app = built.app
    await app.ready()

    async function login(email: string) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { origin: ALLOWED_ORIGIN },
        payload: { email, password },
      })
      expect(response.statusCode).toBe(200)
      return cookieFrom(response)
    }

    requesterCookie = await login(requester.email)
    otherRequesterCookie = await login(otherRequester.email)
    architectCookie = await login(architect.email)
    pmCookie = await login(pm.email)
  }, 60000)

  afterAll(async () => {
    for (const id of createdRequestIds) {
      await prisma.estimationDecision.deleteMany({ where: { requestId: id } })
      await prisma.flowEstimationSnapshot.deleteMany({ where: { requestId: id } })
      await prisma.estimationPackage.deleteMany({ where: { requestId: id } })
      await prisma.requestHistoryEvent.deleteMany({ where: { requestId: id } })
      await prisma.stagingComment.deleteMany({ where: { requestId: id } })
      await prisma.flowAssessment.deleteMany({ where: { requestId: id } })
      await prisma.jiraStg.deleteMany({ where: { requestId: id } })
      await prisma.serviceNowStg.deleteMany({ where: { requestId: id } })
      await prisma.intakeFlow.deleteMany({ where: { requestId: id } })
      await prisma.intakeRequest.deleteMany({ where: { id } })
    }
    for (const id of createdUserIds) {
      await prisma.session.deleteMany({ where: { userId: id } })
      await prisma.user.delete({ where: { id } }).catch(() => undefined)
    }
    await app.close()
    await prisma.$disconnect()
  })

  it('architect finalization requires requester approval before PM eligibility', async () => {
    const { requestId, flowId } = await createSubmittedRequest('ApproveA')
    const finalized = await finalizeFlow(app, flowId, architectCookie)
    expect(finalized.statusCode).toBe(200)

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
    })
    const body = detail.json() as {
      request: { status: string; currentEstimationVersion: number }
      approval: { canApprove: boolean; canWithdraw: boolean }
    }
    expect(body.request.status).toBe('AWAITING_REQUESTER_APPROVAL')
    expect(body.request.currentEstimationVersion).toBe(1)
    expect(body.approval.canApprove).toBe(true)

    const dashboard = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/summary',
      headers: { origin: ALLOWED_ORIGIN, cookie: pmCookie },
    })
    const summary = dashboard.json() as {
      summary: {
        readyForDeliveryPlanning: Array<{ id: string }>
        awaitingYourApproval: Array<{ id: string }>
      }
    }
    expect(
      summary.summary.readyForDeliveryPlanning.some((r) => r.id === requestId),
    ).toBe(false)

    const approve = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/estimate/approve`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: {
        confirm: true,
        estimationVersion: body.request.currentEstimationVersion,
      },
    })
    expect(approve.statusCode).toBe(200)
    expect(
      (approve.json() as { request: { status: string } }).request.status,
    ).toBe('READY_FOR_DELIVERY_PLANNING')

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/estimate/approve`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: {
        confirm: true,
        estimationVersion: 1,
      },
    })
    expect(duplicate.statusCode).toBe(409)

    const pmDash = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/summary',
      headers: { origin: ALLOWED_ORIGIN, cookie: pmCookie },
    })
    const pmSummary = pmDash.json() as {
      summary: { readyForDeliveryPlanning: Array<{ id: string }> }
    }
    expect(
      pmSummary.summary.readyForDeliveryPlanning.some((r) => r.id === requestId),
    ).toBe(true)
  }, 90000)

  it('supports revision cycle with mandatory architect response and new version', async () => {
    const { requestId, flowId } = await createSubmittedRequest('ReviseB')
    expect((await finalizeFlow(app, flowId, architectCookie)).statusCode).toBe(
      200,
    )

    const emptyReason = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/estimate/request-revision`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: {
        confirm: true,
        estimationVersion: 1,
        reason: '   ',
      },
    })
    expect(emptyReason.statusCode).toBe(400)

    const revise = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/estimate/request-revision`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: {
        confirm: true,
        estimationVersion: 1,
        reason: 'Please reconsider discovery effort for parallel systems.',
      },
    })
    expect(revise.statusCode).toBe(200)
    expect(
      (revise.json() as { request: { status: string } }).request.status,
    ).toBe('REVISION_REQUESTED')

    const reopen = await app.inject({
      method: 'GET',
      url: `/api/v1/architect/flows/${flowId}/assessment`,
      headers: { origin: ALLOWED_ORIGIN, cookie: architectCookie },
    })
    expect(reopen.statusCode).toBe(200)
    const reopened = (
      reopen.json() as { assessment: { status: string; totalHours: number } }
    ).assessment
    expect(reopened.status).toBe('DRAFT')
    expect(reopened.totalHours).toBeGreaterThan(0)

    const missingResponse = await finalizeFlow(app, flowId, architectCookie, {
      discoveryHours: 10,
      developmentHours: 40,
      sitHours: 16,
      uatHours: 16,
      productionHours: 8,
      estimationAdjustmentReason: 'Adjusted discovery for parallel systems.',
    })
    expect(missingResponse.statusCode).toBe(400)

    const reFinalize = await finalizeFlow(app, flowId, architectCookie, {
      discoveryHours: 10,
      developmentHours: 40,
      sitHours: 16,
      uatHours: 16,
      productionHours: 8,
      estimationAdjustmentReason: 'Adjusted discovery for parallel systems.',
      architectRevisionResponse:
        'Increased discovery to cover parallel system validation as requested.',
    })
    expect(reFinalize.statusCode).toBe(200)

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
    })
    const body = detail.json() as {
      request: {
        status: string
        currentEstimationVersion: number
      }
      estimationPackages: Array<{ version: number; status: string }>
    }
    expect(body.request.status).toBe('AWAITING_REQUESTER_APPROVAL')
    expect(body.request.currentEstimationVersion).toBe(2)
    expect(body.estimationPackages.some((p) => p.version === 1)).toBe(true)
    expect(body.estimationPackages.some((p) => p.version === 2)).toBe(true)

    const staleApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/estimate/approve`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: { confirm: true, estimationVersion: 1 },
    })
    expect(staleApprove.statusCode).toBe(409)

    const approve = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/estimate/approve`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: { confirm: true, estimationVersion: 2 },
    })
    expect(approve.statusCode).toBe(200)
  }, 120000)

  it('withdraws request atomically with staging closure and comments', async () => {
    const { requestId, flowId } = await createSubmittedRequest('WithdrawC')
    expect((await finalizeFlow(app, flowId, architectCookie)).statusCode).toBe(
      200,
    )

    const unauthorized = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/withdraw`,
      headers: { origin: ALLOWED_ORIGIN, cookie: otherRequesterCookie },
      payload: {
        confirm: true,
        reason: 'Should not be allowed for another requester.',
      },
    })
    expect(unauthorized.statusCode).toBe(404)

    const empty = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/withdraw`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: { confirm: true, reason: 'short' },
    })
    expect(empty.statusCode).toBe(400)

    const withdraw = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/withdraw`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: {
        confirm: true,
        reason: 'Business priority changed and delivery is no longer required.',
      },
    })
    expect(withdraw.statusCode).toBe(200)

    const request = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: requestId },
      include: {
        serviceNowRecord: { include: { comments: true } },
        jiraRecords: { include: { comments: true } },
        historyEvents: true,
      },
    })
    expect(request.status).toBe('WITHDRAWN')
    expect(request.withdrawalReason).toContain('priority changed')
    expect(request.serviceNowRecord?.status).toBe('Cancelled')
    expect(request.serviceNowRecord?.comments.length).toBeGreaterThan(0)
    expect(
      request.serviceNowRecord?.comments.some((c) =>
        c.body.includes('Request withdrawn by the requester'),
      ),
    ).toBe(true)
    expect(request.jiraRecords.length).toBeGreaterThan(0)
    for (const issue of request.jiraRecords) {
      expect(issue.status).toBe('Withdrawn')
      expect(issue.comments.some((c) => c.body.includes('priority changed'))).toBe(
        true,
      )
    }
    expect(
      request.historyEvents.some((e) => e.eventType === 'REQUESTER_WITHDREW_REQUEST'),
    ).toBe(true)
    expect(
      request.historyEvents.some((e) => e.eventType === 'STAGING_RECORDS_CLOSED'),
    ).toBe(true)

    const blocked = await app.inject({
      method: 'GET',
      url: `/api/v1/architect/flows/${flowId}/assessment`,
      headers: { origin: ALLOWED_ORIGIN, cookie: architectCookie },
    })
    expect(blocked.statusCode).toBe(409)

    const approveAfter = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/estimate/approve`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: { confirm: true, estimationVersion: 1 },
    })
    expect(approveAfter.statusCode).toBe(409)
  }, 90000)

  it('rejects unauthorized approval and invalid transitions', async () => {
    const { requestId, flowId } = await createSubmittedRequest('AuthD')
    expect((await finalizeFlow(app, flowId, architectCookie)).statusCode).toBe(
      200,
    )

    const otherApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/estimate/approve`,
      headers: { origin: ALLOWED_ORIGIN, cookie: otherRequesterCookie },
      payload: { confirm: true, estimationVersion: 1 },
    })
    expect(otherApprove.statusCode).toBe(404)

    const architectApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/estimate/approve`,
      headers: { origin: ALLOWED_ORIGIN, cookie: architectCookie },
      payload: { confirm: true, estimationVersion: 1 },
    })
    expect(architectApprove.statusCode).toBe(404)
  }, 90000)
})
