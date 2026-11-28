import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import type { Env } from '../config/env.js'
import { createPrismaClient } from '../db/prisma.js'
import { hashPassword } from '../modules/auth/password.js'
import { ensurePublishedTemplate } from '../modules/intake/template-service.js'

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

describe('csrf origin validation', () => {
  let app: FastifyInstance
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  const suffix = Date.now().toString(36)
  const email = `csrf-${suffix}@example.com`

  const clientIp = `198.51.100.${(Date.now() % 200) + 1}`

  beforeAll(async () => {
    await prisma.loginRateLimit.deleteMany({
      where: { key: `login:${clientIp}` },
    })
    await ensurePublishedTemplate(prisma)
    await prisma.user.create({
      data: {
        email,
        name: 'CSRF Tester',
        role: 'REQUESTER',
        passwordHash: await hashPassword('TestPassword1!'),
      },
    })
    const built = await buildApp({ env: testEnv, prisma })
    app = built.app
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
    const user = await prisma.user.findUnique({ where: { email } })
    if (user) {
      await prisma.intakeRequest.deleteMany({ where: { requesterId: user.id } })
      await prisma.session.deleteMany({ where: { userId: user.id } })
      await prisma.user.delete({ where: { id: user.id } })
    }
  })

  async function loginCookie(): Promise<string> {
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

  it('allows state-changing requests from an allowed origin', async () => {
    const cookie = await loginCookie()
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie, origin: ALLOWED_ORIGIN },
    })
    expect(created.statusCode).toBe(200)
  })

  it('rejects state-changing requests from a disallowed origin', async () => {
    const cookie = await loginCookie()
    const denied = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: {
        cookie,
        origin: 'https://evil.example',
      },
    })
    expect(denied.statusCode).toBe(403)
    expect((denied.json() as { message: string }).message).toMatch(/origin/i)
  })

  it('rejects cookie-authenticated mutations without Origin or Referer', async () => {
    const cookie = await loginCookie()
    const denied = await app.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie },
    })
    expect(denied.statusCode).toBe(403)
  })

  it('allows login without Origin for non-browser clients', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'x-forwarded-for': clientIp },
      payload: { email, password: 'TestPassword1!' },
    })
    expect(login.statusCode).toBe(200)
  })

  it('rejects login from a disallowed origin', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        origin: 'https://evil.example',
        'x-forwarded-for': clientIp,
      },
      payload: { email, password: 'TestPassword1!' },
    })
    expect(login.statusCode).toBe(403)
  })
})
