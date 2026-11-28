import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import { ensurePublishedTemplate } from '../intake/template-service.js'
import { submitRequestWithHooks } from './submission-service.js'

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

type TemplateField = {
  fieldKey: string
  scope: 'PROJECT' | 'FLOW'
  platform: 'OIC' | 'OMFT' | null
  requestType: 'NEW' | 'ENHANCEMENT' | null
  requiredMode: 'MANDATORY' | 'OPTIONAL' | 'CONDITIONAL'
  dataType: string
  systemManaged: boolean
  allowedValues?: unknown
  condition?: unknown
}

type RequestDetail = {
  request: {
    id: string
    status: string
    completenessPercent: number
    projectValues: Record<string, unknown>
    flows: Array<{
      id: string
      name: string
      platform: string
      requestType: string
      values: Record<string, unknown>
      assessmentStatus?: string
    }>
    template: { fields: TemplateField[] }
    serviceNowRecord?: { snowNumber: string } | null
    jiraRecords?: Array<{ issueKey: string; flowId: string }>
    totalEstimatedHours?: number | null
  }
  completeness: { percent: number; missing: unknown[] }
}

function sampleValue(field: TemplateField): unknown {
  const allowed = Array.isArray(field.allowedValues)
    ? (field.allowedValues as string[])
    : []
  switch (field.dataType) {
    case 'DATE':
      return '2026-06-15'
    case 'BOOLEAN':
      return true
    case 'ENUM':
      return allowed[0] ?? 'Medium'
    case 'MULTI_ENUM':
      return allowed.length > 0 ? [allowed[0]] : ['Other']
    case 'STRING':
    case 'TEXT':
    default:
      return `test-${field.fieldKey}`
  }
}

function fieldAppliesToFlow(
  field: TemplateField,
  platform: string,
  requestType: string,
): boolean {
  if (field.scope !== 'FLOW') return false
  if (field.platform && field.platform !== platform) return false
  if (field.requestType && field.requestType !== requestType) return false
  return true
}

describe('submission and assessment (Builds 4 & 5)', () => {
  let app: FastifyInstance
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  const suffix = `sub${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const clientIp = `203.0.113.${(Date.now() % 100) + 50}`

  const requesterEmail = `req-sub-${suffix}@example.com`
  const architectEmail = `arch-sub-${suffix}@example.com`

  beforeAll(async () => {
    await prisma.loginRateLimit.deleteMany({
      where: { key: `login:${clientIp}` },
    })
    await ensurePublishedTemplate(prisma)
    const passwordHash = await hashPassword('TestPassword1!')
    await prisma.user.createMany({
      data: [
        {
          email: requesterEmail,
          name: 'Submission Requester',
          role: 'REQUESTER',
          passwordHash,
        },
        {
          email: architectEmail,
          name: 'Submission Architect',
          role: 'SOLUTION_ARCHITECT',
          passwordHash,
        },
      ],
    })
    const built = await buildApp({ env: testEnv, prisma })
    app = built.app
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
    const users = await prisma.user.findMany({
      where: { email: { contains: suffix } },
      select: { id: true },
    })
    const userIds = users.map((user) => user.id)
    await prisma.intakeRequest.deleteMany({
      where: { requesterId: { in: userIds } },
    })
    // Assessments may reference architect users; clear before user delete.
    await prisma.flowAssessment.deleteMany({
      where: { architectId: { in: userIds } },
    })
    await prisma.session.deleteMany({
      where: { userId: { in: userIds } },
    })
    await prisma.user.deleteMany({
      where: { id: { in: userIds } },
    })
    await prisma.$disconnect()
  })

  async function login(email: string): Promise<string> {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        origin: ALLOWED_ORIGIN,
        'x-forwarded-for': clientIp,
      },
      payload: { email, password: 'TestPassword1!' },
    })
    expect(login.statusCode).toBe(200)
    return cookieFrom(login)
  }

  async function getRequest(
    cookie: string,
    requestId: string,
  ): Promise<RequestDetail> {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie },
    })
    expect(response.statusCode).toBe(200)
    return response.json() as RequestDetail
  }

  async function fillCompleteDraft(
    cookie: string,
    options: {
      flows: Array<{
        name: string
        platform: 'OIC' | 'OMFT'
        requestType: 'NEW' | 'ENHANCEMENT'
      }>
    },
  ): Promise<string> {
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie, origin: ALLOWED_ORIGIN },
    })
    expect(created.statusCode).toBe(200)
    const requestId = (created.json() as { request: { id: string } }).request
      .id

    const detail = await getRequest(cookie, requestId)
    const fields = detail.request.template.fields

    const projectValues: Record<string, unknown> = {
      deadlineType: 'Soft',
    }
    for (const field of fields) {
      if (field.scope !== 'PROJECT') continue
      if (field.systemManaged) continue
      if (field.requiredMode !== 'MANDATORY') continue
      projectValues[field.fieldKey] = sampleValue(field)
    }

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie, origin: ALLOWED_ORIGIN },
      payload: { projectValues },
    })
    expect(patched.statusCode).toBe(200)

    for (const flowSpec of options.flows) {
      const added = await app.inject({
        method: 'POST',
        url: `/api/v1/requests/${requestId}/flows`,
        headers: { cookie, origin: ALLOWED_ORIGIN },
        payload: flowSpec,
      })
      expect(added.statusCode).toBe(200)
      const withFlow = added.json() as {
        request: {
          flows: Array<{ id: string; platform: string; requestType: string }>
        }
      }
      const flowId = withFlow.request.flows
        .filter(
          (item) =>
            item.platform === flowSpec.platform &&
            item.requestType === flowSpec.requestType,
        )
        .at(-1)?.id
      expect(flowId).toBeTruthy()

      const flowValues: Record<string, unknown> = {}
      for (const field of fields) {
        if (
          !fieldAppliesToFlow(field, flowSpec.platform, flowSpec.requestType)
        ) {
          continue
        }
        if (field.systemManaged) continue
        if (
          field.requiredMode !== 'MANDATORY' &&
          field.requiredMode !== 'CONDITIONAL'
        ) {
          continue
        }
        // Avoid triggering OMFT encryption conditional.
        if (field.fieldKey === 'encryptionRequired') {
          flowValues[field.fieldKey] = 'No'
          continue
        }
        if (field.requiredMode === 'CONDITIONAL') {
          const condition = field.condition as
            | { fieldKey?: string; equals?: string }
            | null
            | undefined
          if (
            condition?.fieldKey === 'encryptionRequired' &&
            condition.equals === 'Yes'
          ) {
            continue
          }
        }
        flowValues[field.fieldKey] = sampleValue(field)
      }

      const flowPatched = await app.inject({
        method: 'PATCH',
        url: `/api/v1/requests/${requestId}/flows/${flowId}`,
        headers: { cookie, origin: ALLOWED_ORIGIN },
        payload: { values: flowValues },
      })
      expect(flowPatched.statusCode).toBe(200)
    }

    // Recompute until completeness is 100%.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const refreshed = await app.inject({
        method: 'PATCH',
        url: `/api/v1/requests/${requestId}`,
        headers: { cookie, origin: ALLOWED_ORIGIN },
        payload: {},
      })
      expect(refreshed.statusCode).toBe(200)
      const current = await getRequest(cookie, requestId)
      if (current.completeness.percent === 100) {
        return requestId
      }
      if (attempt === 2) {
        expect(current.completeness).toEqual(
          expect.objectContaining({ percent: 100 }),
        )
      }
    }

    return requestId
  }

  async function submit(cookie: string, requestId: string) {
    return app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/submit`,
      headers: { cookie, origin: ALLOWED_ORIGIN },
      payload: { confirm: true },
    })
  }

  it('rejects incomplete submission with 400 INCOMPLETE', async () => {
    const cookie = await login(requesterEmail)
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie, origin: ALLOWED_ORIGIN },
    })
    expect(created.statusCode).toBe(200)
    const requestId = (created.json() as { request: { id: string } }).request
      .id

    const flow = await app.inject({
      method: 'POST',
      url: `/api/v1/requests/${requestId}/flows`,
      headers: { cookie, origin: ALLOWED_ORIGIN },
      payload: { name: 'Incomplete Flow', platform: 'OIC', requestType: 'NEW' },
    })
    expect(flow.statusCode).toBe(200)

    const response = await submit(cookie, requestId)
    expect(response.statusCode).toBe(400)
    const body = response.json() as { error: string }
    expect(body.error).toBe('INCOMPLETE')
  })

  it('rejects submission with no flows', async () => {
    const cookie = await login(requesterEmail)
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie, origin: ALLOWED_ORIGIN },
    })
    expect(created.statusCode).toBe(200)
    const requestId = (created.json() as { request: { id: string } }).request
      .id

    const response = await submit(cookie, requestId)
    expect(response.statusCode).toBe(400)
    const body = response.json() as { error: string }
    expect(body.error).toBe('NO_FLOWS')
  })

  it('creates one ServiceNow and one Jira per flow on valid multi-flow submit', async () => {
    const cookie = await login(requesterEmail)
    const requestId = await fillCompleteDraft(cookie, {
      flows: [
        { name: 'OIC Sync Flow', platform: 'OIC', requestType: 'NEW' },
        { name: 'OMFT Transfer Flow', platform: 'OMFT', requestType: 'NEW' },
      ],
    })

    const response = await submit(cookie, requestId)
    expect(response.statusCode).toBe(200)
    const body = response.json() as {
      request: { status: string; flows: unknown[] }
      serviceNow: { snowNumber: string }
      jiraRecords: Array<{ issueKey: string }>
    }
    expect(body.request.status).toBe('SUBMITTED')
    expect(body.serviceNow.snowNumber).toBeTruthy()
    expect(body.jiraRecords).toHaveLength(2)
    const keys = body.jiraRecords.map((j) => j.issueKey)
    expect(new Set(keys).size).toBe(2)

    const snowCount = await prisma.serviceNowStg.count({ where: { requestId } })
    const jiraCount = await prisma.jiraStg.count({ where: { requestId } })
    expect(snowCount).toBe(1)
    expect(jiraCount).toBe(2)
  })

  it('returns 409 on duplicate submission', async () => {
    const cookie = await login(requesterEmail)
    const requestId = await fillCompleteDraft(cookie, {
      flows: [
        { name: 'Dup Guard Flow', platform: 'OIC', requestType: 'NEW' },
      ],
    })

    const first = await submit(cookie, requestId)
    expect(first.statusCode).toBe(200)

    const second = await submit(cookie, requestId)
    expect(second.statusCode).toBe(409)
  })

  it('keeps drafts private from architect until submitted', async () => {
    const requesterCookie = await login(requesterEmail)
    const requestId = await fillCompleteDraft(requesterCookie, {
      flows: [
        { name: 'Private Draft Flow', platform: 'OIC', requestType: 'NEW' },
      ],
    })

    const architectCookie = await login(architectEmail)
    const draftRead = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie: architectCookie },
    })
    expect(draftRead.statusCode).toBe(404)

    const submitted = await submit(requesterCookie, requestId)
    expect(submitted.statusCode).toBe(200)

    const afterSubmit = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie: architectCookie },
    })
    expect(afterSubmit.statusCode).toBe(200)
    const body = afterSubmit.json() as { request: { status: string } }
    expect(body.request.status).toBe('SUBMITTED')
  })

  it('rolls back transaction when ServiceNow succeeds but a later step fails', async () => {
    const cookie = await login(requesterEmail)
    const requestId = await fillCompleteDraft(cookie, {
      flows: [
        { name: 'Rollback Flow', platform: 'OIC', requestType: 'NEW' },
      ],
    })
    const requester = await prisma.user.findUniqueOrThrow({
      where: { email: requesterEmail },
    })

    await expect(
      submitRequestWithHooks(prisma, {
        requestId,
        requesterId: requester.id,
        confirm: true,
        afterServiceNow: async () => {
          throw new Error('forced integration failure')
        },
      }),
    ).rejects.toThrow(/forced integration failure/)

    const request = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: requestId },
      include: { serviceNowRecord: true, jiraRecords: true },
    })
    expect(request.status).toBe('DRAFT')
    expect(request.serviceNowRecord).toBeNull()
    expect(request.jiraRecords).toHaveLength(0)
  })

  it('lets architect save and finalize assessment with category totals', async () => {
    const requesterCookie = await login(requesterEmail)
    const architectCookie = await login(architectEmail)

    const singleId = await fillCompleteDraft(requesterCookie, {
      flows: [
        { name: 'Single Final Flow', platform: 'OIC', requestType: 'NEW' },
      ],
    })
    const singleSubmit = await submit(requesterCookie, singleId)
    expect(singleSubmit.statusCode).toBe(200)
    const singleFlowId = (
      singleSubmit.json() as { request: { flows: Array<{ id: string }> } }
    ).request.flows[0]!.id

    const multiId = await fillCompleteDraft(requesterCookie, {
      flows: [
        { name: 'Multi OIC Flow', platform: 'OIC', requestType: 'NEW' },
        { name: 'Multi OMFT Flow', platform: 'OMFT', requestType: 'NEW' },
      ],
    })
    const multiSubmit = await submit(requesterCookie, multiId)
    expect(multiSubmit.statusCode).toBe(200)
    const multiFlows = (
      multiSubmit.json() as {
        request: { flows: Array<{ id: string }> }
      }
    ).request.flows
    const multiFlowId = multiFlows[0]!.id

    const hours = {
      discoveryHours: 4,
      developmentHours: 10,
      sitHours: 3,
      uatHours: 2,
      productionHours: 1,
    }
    const expectedTotal = 20

    const draftSave = await app.inject({
      method: 'PUT',
      url: `/api/v1/architect/flows/${singleFlowId}/assessment`,
      headers: { cookie: architectCookie, origin: ALLOWED_ORIGIN },
      payload: {
        solutionApproach: 'Reuse existing OIC pattern',
        assessmentNotes: 'Draft assessment notes',
        ...hours,
      },
    })
    expect(draftSave.statusCode).toBe(200)
    const draftBody = draftSave.json() as {
      assessment: { status: string; totalHours: number | null }
    }
    expect(draftBody.assessment.status).toBe('DRAFT')
    expect(draftBody.assessment.totalHours).toBe(expectedTotal)

    const finalizeSingle = await app.inject({
      method: 'POST',
      url: `/api/v1/architect/flows/${singleFlowId}/assessment/finalize`,
      headers: { cookie: architectCookie, origin: ALLOWED_ORIGIN },
      payload: { confirm: true, ...hours },
    })
    expect(finalizeSingle.statusCode).toBe(200)
    const finalized = finalizeSingle.json() as {
      assessment: {
        status: string
        totalHours: number
        request: { status: string; totalEstimatedHours: number | null }
        flow: { jiraRecord: { estimatedEffortHours: number | null; status: string } }
      }
    }
    expect(finalized.assessment.status).toBe('FINALIZED')
    expect(finalized.assessment.totalHours).toBe(expectedTotal)
    expect(finalized.assessment.request.status).toBe('ESTIMATION_COMPLETE')
    expect(finalized.assessment.request.totalEstimatedHours).toBe(
      expectedTotal,
    )
    expect(finalized.assessment.flow.jiraRecord.estimatedEffortHours).toBe(
      expectedTotal,
    )
    expect(finalized.assessment.flow.jiraRecord.status).toBe('Estimated')

    const finalizeOneOfMulti = await app.inject({
      method: 'POST',
      url: `/api/v1/architect/flows/${multiFlowId}/assessment/finalize`,
      headers: { cookie: architectCookie, origin: ALLOWED_ORIGIN },
      payload: {
        confirm: true,
        solutionApproach: 'Partial finalize',
        ...hours,
      },
    })
    expect(finalizeOneOfMulti.statusCode).toBe(200)
    const partial = finalizeOneOfMulti.json() as {
      assessment: { request: { status: string } }
    }
    expect(partial.assessment.request.status).toBe('PARTIALLY_ESTIMATED')
  })
})
