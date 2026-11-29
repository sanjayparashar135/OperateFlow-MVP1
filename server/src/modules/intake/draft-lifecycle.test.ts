import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import { ensurePublishedTemplate } from './template-service.js'
import { calculateCompleteness } from './completeness.js'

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

describe('draft lifecycle refinement', () => {
  let app: FastifyInstance
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  const suffix = `draft${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const clientIp = `198.51.100.${(Date.now() % 100) + 1}`
  const requesterEmail = `req-${suffix}@example.com`
  const otherEmail = `other-${suffix}@example.com`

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
          name: 'Draft Requester',
          role: 'REQUESTER',
          passwordHash,
        },
        {
          email: otherEmail,
          name: 'Other Requester',
          role: 'REQUESTER',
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
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } })
    await prisma.user.deleteMany({ where: { id: { in: userIds } } })
    await prisma.$disconnect()
  })

  async function login(email: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        origin: ALLOWED_ORIGIN,
        'x-forwarded-for': clientIp,
      },
      payload: { email, password: 'TestPassword1!' },
    })
    expect(response.statusCode).toBe(200)
    return cookieFrom(response)
  }

  it('creates one draft only when POST /requests is called', async () => {
    const cookie = await login(requesterEmail)
    const before = await prisma.intakeRequest.count({
      where: { requester: { email: requesterEmail }, status: 'DRAFT' },
    })
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie, origin: ALLOWED_ORIGIN },
    })
    expect(created.statusCode).toBe(200)
    const after = await prisma.intakeRequest.count({
      where: { requester: { email: requesterEmail }, status: 'DRAFT' },
    })
    expect(after).toBe(before + 1)

    const second = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie, origin: ALLOWED_ORIGIN },
    })
    expect(second.statusCode).toBe(200)
    const afterSecond = await prisma.intakeRequest.count({
      where: { requester: { email: requesterEmail }, status: 'DRAFT' },
    })
    expect(afterSecond).toBe(before + 2)
  })

  it('reports 100% completeness for a newly created empty draft (all fields optional)', async () => {
    const cookie = await login(requesterEmail)
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie, origin: ALLOWED_ORIGIN },
    })
    const requestId = (created.json() as { request: { id: string } }).request.id
    const detail = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie },
    })
    expect(detail.statusCode).toBe(200)
    const body = detail.json() as {
      request: { completenessPercent: number }
      completeness: { percent: number }
    }
    expect(body.request.completenessPercent).toBe(100)
    expect(body.completeness.percent).toBe(100)
  })

  it('allows draft owner to delete a draft and blocks other requesters', async () => {
    const ownerCookie = await login(requesterEmail)
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie: ownerCookie, origin: ALLOWED_ORIGIN },
    })
    const requestId = (created.json() as { request: { id: string } }).request
      .id

    const otherCookie = await login(otherEmail)
    const forbidden = await app.inject({
      method: 'DELETE',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie: otherCookie, origin: ALLOWED_ORIGIN },
    })
    expect(forbidden.statusCode).toBe(404)

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie: ownerCookie, origin: ALLOWED_ORIGIN },
    })
    expect(deleted.statusCode).toBe(200)
    const missing = await prisma.intakeRequest.findUnique({
      where: { id: requestId },
    })
    expect(missing).toBeNull()
  })

  it('excludes system-managed fields from completeness unit calculation', () => {
    const result = calculateCompleteness({
      fields: [
        {
          fieldKey: 'requestorName',
          scope: 'PROJECT',
          platform: null,
          requestType: null,
          requiredMode: 'MANDATORY',
          condition: null,
          systemManaged: true,
          dataType: 'STRING',
        },
        {
          fieldKey: 'projectName',
          scope: 'PROJECT',
          platform: null,
          requestType: null,
          requiredMode: 'MANDATORY',
          condition: null,
          systemManaged: false,
          dataType: 'STRING',
        },
      ],
      projectValues: { requestorName: 'Someone' },
      flows: [],
    })
    expect(result.percent).toBe(0)
    expect(result.missing.some((item) => item.fieldKey === 'projectName')).toBe(
      true,
    )
  })
})
