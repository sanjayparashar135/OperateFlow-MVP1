import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { DEMO_PERSONAS } from './demo-personas.js'
import { hashPassword } from './password.js'
import { ensurePublishedTemplate } from '../intake/template-service.js'
import { permissionsFor } from './permissions.js'

const ALLOWED_ORIGIN = 'http://127.0.0.1:5173'

const localEnv: Env = {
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

const demoEnv: Env = { ...localEnv, AUTH_MODE: 'demo' }

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const raw = response.headers['set-cookie']
  if (Array.isArray(raw)) return raw.map(String).join('; ')
  return String(raw ?? '')
}

describe('demo mode auth', () => {
  const prisma = createPrismaClient(localEnv.DATABASE_URL)
  let localApp: FastifyInstance
  let demoApp: FastifyInstance
  const clientIp = `203.0.113.${(Date.now() % 50) + 50}`

  beforeAll(async () => {
    await ensurePublishedTemplate(prisma)
    const passwordHash = await hashPassword(randomBytes(24).toString('hex'))
    for (const persona of DEMO_PERSONAS) {
      await prisma.user.upsert({
        where: { email: persona.email },
        create: {
          email: persona.email,
          name: persona.name,
          role: persona.role,
          passwordHash,
          isActive: true,
          canAccessObservability: persona.canAccessObservability,
        },
        update: {
          name: persona.name,
          role: persona.role,
          isActive: true,
          canAccessObservability: persona.canAccessObservability,
        },
      })
    }

    localApp = (await buildApp({ env: localEnv, prisma })).app
    demoApp = (await buildApp({ env: demoEnv, prisma })).app
    await localApp.ready()
    await demoApp.ready()
  })

  afterAll(async () => {
    await localApp.close()
    await demoApp.close()
  })

  it('hides demo endpoints when AUTH_MODE is local', async () => {
    const personas = await localApp.inject({
      method: 'GET',
      url: '/api/v1/auth/demo/personas',
    })
    expect(personas.statusCode).toBe(404)

    const select = await localApp.inject({
      method: 'POST',
      url: '/api/v1/auth/demo/select',
      headers: { origin: ALLOWED_ORIGIN },
      payload: { personaKey: 'requester' },
    })
    expect(select.statusCode).toBe(404)

    const mode = await localApp.inject({
      method: 'GET',
      url: '/api/v1/auth/mode',
    })
    expect(mode.statusCode).toBe(200)
    expect((mode.json() as { authMode: string }).authMode).toBe('local')
  })

  it('lists personas and establishes sessions in Demo Mode', async () => {
    const mode = await demoApp.inject({
      method: 'GET',
      url: '/api/v1/auth/mode',
    })
    expect((mode.json() as { authMode: string }).authMode).toBe('demo')

    const personas = await demoApp.inject({
      method: 'GET',
      url: '/api/v1/auth/demo/personas',
    })
    expect(personas.statusCode).toBe(200)
    const list = (
      personas.json() as { personas: Array<{ key: string }> }
    ).personas
    expect(list.map((item) => item.key).sort()).toEqual(
      DEMO_PERSONAS.map((item) => item.key).sort(),
    )

    const select = await demoApp.inject({
      method: 'POST',
      url: '/api/v1/auth/demo/select',
      headers: {
        origin: ALLOWED_ORIGIN,
        'x-forwarded-for': clientIp,
      },
      payload: { personaKey: 'requester' },
    })
    expect(select.statusCode).toBe(200)
    const cookie = cookieFrom(select)
    expect(cookie).toContain('of_session=')

    const me = await demoApp.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie },
    })
    expect(me.statusCode).toBe(200)
    expect((me.json() as { user: { role: string } }).user.role).toBe(
      'REQUESTER',
    )
  })

  it('switches personas and preserves draft ownership', async () => {
    const requester = await demoApp.inject({
      method: 'POST',
      url: '/api/v1/auth/demo/select',
      headers: { origin: ALLOWED_ORIGIN, 'x-forwarded-for': clientIp },
      payload: { personaKey: 'requester' },
    })
    const requesterCookie = cookieFrom(requester)
    const created = await demoApp.inject({
      method: 'POST',
      url: '/api/v1/requests',
      headers: { cookie: requesterCookie, origin: ALLOWED_ORIGIN },
    })
    expect(created.statusCode).toBe(200)
    const requestId = (created.json() as { request: { id: string } }).request
      .id

    const lead = await demoApp.inject({
      method: 'POST',
      url: '/api/v1/auth/demo/select',
      headers: {
        cookie: requesterCookie,
        origin: ALLOWED_ORIGIN,
        'x-forwarded-for': clientIp,
      },
      payload: { personaKey: 'development-lead' },
    })
    expect(lead.statusCode).toBe(200)
    const leadCookie = cookieFrom(lead)
    const leadBody = lead.json() as {
      user: { role: string }
      permissions: ReturnType<typeof permissionsFor>
    }
    expect(leadBody.user.role).toBe('DEVELOPMENT_LEAD')
    expect(leadBody.permissions.canManageUsers).toBe(false)
    expect(leadBody.permissions.canConfigureTemplates).toBe(false)
    expect(leadBody.permissions.canAccessObservability).toBe(false)
    expect(leadBody.permissions.canAccessAdminWorkspace).toBe(false)

    const denied = await demoApp.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie: leadCookie },
    })
    expect(denied.statusCode).toBe(404)

    const back = await demoApp.inject({
      method: 'POST',
      url: '/api/v1/auth/demo/select',
      headers: { cookie: leadCookie, origin: ALLOWED_ORIGIN },
      payload: { personaKey: 'requester' },
    })
    const backCookie = cookieFrom(back)
    const owned = await demoApp.inject({
      method: 'GET',
      url: `/api/v1/requests/${requestId}`,
      headers: { cookie: backCookie },
    })
    expect(owned.statusCode).toBe(200)
  })
})
