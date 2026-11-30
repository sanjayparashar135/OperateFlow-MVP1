import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import { ensurePublishedTemplate } from '../intake/template-service.js'
import { hoursDifferFromBaseline } from './baseline-service.js'
import { parseHistoricalSnapshot } from './historical.js'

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

describe('Build 9 assessment workflow (isolated)', () => {
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  let app: FastifyInstance
  let requesterCookie = ''
  let architectCookie = ''
  let requestId = ''
  let flowId = ''

  beforeAll(async () => {
    await ensurePublishedTemplate(prisma)
    const passwordHash = await hashPassword('Build9Test!pass')
    const suffix = Date.now()
    const requester = await prisma.user.create({
      data: {
        email: `build9.req.${suffix}@example.com`,
        name: 'Build9 Requester',
        role: 'REQUESTER',
        passwordHash,
        isActive: true,
      },
    })
    const architect = await prisma.user.create({
      data: {
        email: `build9.arch.${suffix}@example.com`,
        name: 'Build9 Architect',
        role: 'SOLUTION_ARCHITECT',
        passwordHash,
        isActive: true,
      },
    })

    const built = await buildApp({ env: testEnv, prisma })
    app = built.app
    await app.ready()

    const reqLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ALLOWED_ORIGIN },
      payload: { email: requester.email, password: 'Build9Test!pass' },
    })
    requesterCookie = cookieFrom(reqLogin)

    const archLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ALLOWED_ORIGIN },
      payload: { email: architect.email, password: 'Build9Test!pass' },
    })
    architectCookie = cookieFrom(archLogin)

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
    })
    expect(created.statusCode).toBe(200)
    const draft = created.json() as { request: { id: string } }
    requestId = draft.request.id

    await prisma.intakeRequest.update({
      where: { id: requestId },
      data: {
        projectValues: {
          projectName: 'Build9 Isolated OIC New',
          projectCode: 'PRJ-B9-ISO',
          expectedGoLiveDate: '2027-08-01',
          expectedBusinessLogic: 'Sync inventory items nightly into ERP.',
          _businessLogicResolution: 'PROVIDED',
        },
        completenessPercent: 100,
      },
    })

    const flow = await prisma.intakeFlow.create({
      data: {
        requestId,
        flowKey: 'INT-001',
        name: 'Inventory Sync',
        platform: 'OIC',
        requestType: 'NEW',
        sortOrder: 0,
        values: {
          platform: 'OIC',
          flowRequestType: 'NEW',
        },
      },
    })
    flowId = flow.id

    const submit = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/submit`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: { confirm: true },
    })
    expect(submit.statusCode).toBe(200)
  }, 60000)

  afterAll(async () => {
    if (requestId) {
      await prisma.intakeRequest
        .delete({ where: { id: requestId } })
        .catch(() => undefined)
    }
    await app.close()
    await prisma.$disconnect()
  })

  it('persists indicative historical estimate after submission', async () => {
    const flow = await prisma.intakeFlow.findUniqueOrThrow({
      where: { id: flowId },
    })
    const indicative = parseHistoricalSnapshot(flow.indicativeEstimationSnapshot)
    expect(indicative).not.toBeNull()
    expect(indicative!.platform).toBe('OIC')
    expect(indicative!.requestType).toBe('NEW')
    expect(indicative!.referenceCount).toBeGreaterThanOrEqual(1)
    expect(indicative!.averageTotal).toBeGreaterThan(0)

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
    })
    expect(detail.statusCode).toBe(200)
    const body = detail.json() as {
      flowEstimations: Array<{
        indicative: { averageTotal: number; referenceCount: number } | null
        finalized: unknown
      }>
    }
    expect(body.flowEstimations[0]?.indicative?.referenceCount).toBeGreaterThan(
      0,
    )
    expect(body.flowEstimations[0]?.finalized).toBeNull()
  })

  it('opens assessment with historical baseline prepopulation', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/architect/flows/${flowId}/assessment`,
      headers: { origin: ALLOWED_ORIGIN, cookie: architectCookie },
    })
    expect(response.statusCode).toBe(200)
    const body = response.json() as {
      assessment: {
        discoveryHours: number | null
        aiSuggestedDiscovery: number | null
        historicalBaselineSnapshot: unknown
        aiGenerationStatus: string
      }
      historical: { available: boolean; comparableCount: number }
    }
    expect(body.historical.available).toBe(true)
    expect(body.assessment.aiSuggestedDiscovery).not.toBeNull()
    expect(body.assessment.discoveryHours).not.toBeNull()
    expect(body.assessment.historicalBaselineSnapshot).toBeTruthy()
  })

  it('requires adjustment reason when phase hours differ from baseline', async () => {
    const loaded = await app.inject({
      method: 'GET',
      url: `/api/v1/architect/flows/${flowId}/assessment`,
      headers: { origin: ALLOWED_ORIGIN, cookie: architectCookie },
    })
    const assessment = (
      loaded.json() as {
        assessment: {
          discoveryHours: number
          developmentHours: number
          sitHours: number
          uatHours: number
          productionHours: number
          historicalBaselineSnapshot: unknown
        }
      }
    ).assessment

    const baseline = parseHistoricalSnapshot(
      assessment.historicalBaselineSnapshot,
    )
    expect(baseline).not.toBeNull()

    const adjustedDiscovery = assessment.discoveryHours + 2
    expect(
      hoursDifferFromBaseline(
        {
          discoveryHours: adjustedDiscovery,
          developmentHours: assessment.developmentHours,
          sitHours: assessment.sitHours,
          uatHours: assessment.uatHours,
          productionHours: assessment.productionHours,
        },
        baseline,
      ),
    ).toBe(true)

    const denied = await app.inject({
      method: 'POST',
      url: `/api/v1/architect/flows/${flowId}/assessment/finalize`,
      headers: { origin: ALLOWED_ORIGIN, cookie: architectCookie },
      payload: {
        confirm: true,
        solutionApproach: 'OIC inventory sync approach',
        assumptions: '- Stable APIs',
        dependencies: '- ERP access',
        risksConstraints: '- Mapping gaps',
        discoveryHours: adjustedDiscovery,
        developmentHours: assessment.developmentHours,
        sitHours: assessment.sitHours,
        uatHours: assessment.uatHours,
        productionHours: assessment.productionHours,
        estimationAdjustmentReason: '',
      },
    })
    expect(denied.statusCode).toBe(400)

    const accepted = await app.inject({
      method: 'POST',
      url: `/api/v1/architect/flows/${flowId}/assessment/finalize`,
      headers: { origin: ALLOWED_ORIGIN, cookie: architectCookie },
      payload: {
        confirm: true,
        solutionApproach: 'OIC inventory sync approach',
        assumptions: '- Stable APIs',
        dependencies: '- ERP access',
        risksConstraints: '- Mapping gaps',
        discoveryHours: adjustedDiscovery,
        developmentHours: assessment.developmentHours,
        sitHours: assessment.sitHours,
        uatHours: assessment.uatHours,
        productionHours: assessment.productionHours,
        estimationAdjustmentReason:
          'Additional data mapping and validation effort.',
      },
    })
    expect(accepted.statusCode).toBe(200)

    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
    })
    const body = detail.json() as {
      request: { status: string; totalEstimatedHours: number | null }
      flowEstimations: Array<{
        finalized: {
          adjustmentReason: string | null
          totalHours: number
        } | null
      }>
    }
    expect(body.request.status).toBe('AWAITING_REQUESTER_APPROVAL')
    expect(body.flowEstimations[0]?.finalized?.adjustmentReason).toContain(
      'mapping',
    )
    expect(body.flowEstimations[0]?.finalized?.totalHours).toBeGreaterThan(0)
  })

  it('blocks requester from triggering AI assessment', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/architect/flows/${flowId}/ai-assessment`,
      headers: { origin: ALLOWED_ORIGIN, cookie: requesterCookie },
      payload: {},
    })
    expect([401, 403]).toContain(response.statusCode)
  })
})
