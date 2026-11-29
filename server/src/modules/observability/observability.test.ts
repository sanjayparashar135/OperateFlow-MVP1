import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'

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

describe('observability authorization', () => {
  let app: FastifyInstance
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  const suffix = Date.now().toString(36)
  const clientIp = `198.51.100.${(Date.now() % 40) + 10}`

  beforeAll(async () => {
    const passwordHash = await hashPassword('TestPassword1!')
    await prisma.user.createMany({
      data: [
        {
          email: `req-obs-${suffix}@example.com`,
          name: 'Requester',
          role: 'REQUESTER',
          passwordHash,
          canAccessObservability: false,
        },
        {
          email: `admin-obs-${suffix}@example.com`,
          name: 'Admin',
          role: 'ADMINISTRATOR',
          passwordHash,
          canAccessObservability: true,
        },
      ],
    })
    app = (await buildApp({ env: testEnv, prisma })).app
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
    await prisma.user.deleteMany({
      where: { email: { contains: suffix } },
    })
  })

  async function login(email: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ALLOWED_ORIGIN, 'x-forwarded-for': clientIp },
      payload: { email, password: 'TestPassword1!' },
    })
    expect(response.statusCode).toBe(200)
    return cookieFrom(response)
  }

  it('rejects unauthorized observability access and allows OperateFlow Administrator', async () => {
    const requesterCookie = await login(`req-obs-${suffix}@example.com`)
    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/observability/overview',
      headers: { cookie: requesterCookie },
    })
    expect(denied.statusCode).toBe(403)

    const adminCookie = await login(`admin-obs-${suffix}@example.com`)
    const allowed = await app.inject({
      method: 'GET',
      url: '/api/v1/observability/overview',
      headers: { cookie: adminCookie },
    })
    expect(allowed.statusCode).toBe(200)
    expect(
      (allowed.json() as { overview: { totalTraces: number } }).overview
        .totalTraces,
    ).toBeGreaterThanOrEqual(0)
  })
})
