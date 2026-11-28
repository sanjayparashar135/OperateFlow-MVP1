import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from './password.js'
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

describe('auth and draft ownership', () => {
  let app: FastifyInstance
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  const suffix = `auth${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

  const clientIp = `203.0.113.${(Date.now() % 100) + 1}`

  beforeAll(async () => {
    await prisma.loginRateLimit.deleteMany({
      where: { key: `login:${clientIp}` },
    })
    await ensurePublishedTemplate(prisma)
    const passwordHash = await hashPassword('TestPassword1!')
    await prisma.user.createMany({
      data: [
        {
          email: `req-a-${suffix}@example.com`,
          name: 'Requester A',
          role: 'REQUESTER',
          passwordHash,
        },
        {
          email: `req-b-${suffix}@example.com`,
          name: 'Requester B',
          role: 'REQUESTER',
          passwordHash,
        },
        {
          email: `arch-${suffix}@example.com`,
          name: 'Architect',
          role: 'SOLUTION_ARCHITECT',
          passwordHash,
        },
        {
          email: `admin-${suffix}@example.com`,
          name: 'Admin',
          role: 'ADMINISTRATOR',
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
    await prisma.session.deleteMany({
      where: { userId: { in: userIds } },
    })
    await prisma.user.deleteMany({
      where: { id: { in: userIds } },
    })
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

  it('logs in and rejects unauthorized access', async () => {
    const denied = await app.inject({ method: 'GET', url: '/api/v1/auth/me' })
    expect(denied.statusCode).toBe(401)

    const cookie = await login(`req-a-${suffix}@example.com`)
    expect(cookie).toContain('of_session=')

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie },
    })
    expect(me.statusCode).toBe(200)
  })

  it('prevents requester B from reading requester A draft', async () => {
    const cookieA = await login(`req-a-${suffix}@example.com`)
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie: cookieA, origin: ALLOWED_ORIGIN },
    })
    expect(created.statusCode).toBe(200)
    const requestId = (created.json() as { request: { id: string } }).request
      .id

    const cookieB = await login(`req-b-${suffix}@example.com`)
    const read = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie: cookieB },
    })
    expect(read.statusCode).toBe(404)

    const cookieArch = await login(`arch-${suffix}@example.com`)
    const archRead = await app.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie: cookieArch },
    })
    expect(archRead.statusCode).toBe(404)
  })

  it('revokes sessions when an admin deactivates a user', async () => {
    const targetEmail = `req-b-${suffix}@example.com`
    const cookie = await login(targetEmail)

    const meBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie },
    })
    expect(meBefore.statusCode).toBe(200)

    const adminCookie = await login(`admin-${suffix}@example.com`)
    const target = await prisma.user.findUniqueOrThrow({
      where: { email: targetEmail },
    })

    const deactivate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${target.id}`,
      headers: { cookie: adminCookie, origin: ALLOWED_ORIGIN },
      payload: { isActive: false },
    })
    expect(deactivate.statusCode).toBe(200)

    const meAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie },
    })
    expect(meAfter.statusCode).toBe(401)

    // Restore for later tests / cleanup clarity.
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/users/${target.id}`,
      headers: { cookie: adminCookie, origin: ALLOWED_ORIGIN },
      payload: { isActive: true },
    })
  })
})
