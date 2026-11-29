import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import {
  ensurePublishedTemplate,
  getOrCreateDraftTemplate,
} from '../intake/template-service.js'
import { TEMPLATE_KEY } from '../intake/template-fields.js'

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

describe('admin template publishing', () => {
  let app: FastifyInstance
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  const suffix = Date.now().toString(36)
  const email = `tmpl-admin-${suffix}@example.com`

  const clientIp = `192.0.2.${(Date.now() % 200) + 1}`

  beforeAll(async () => {
    await prisma.loginRateLimit.deleteMany({
      where: { key: `login:${clientIp}` },
    })
    await ensurePublishedTemplate(prisma)
    await prisma.user.create({
      data: {
        email,
        name: 'Template Admin',
        role: 'ADMINISTRATOR',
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
      await prisma.session.deleteMany({ where: { userId: user.id } })
      await prisma.user.delete({ where: { id: user.id } })
    }
  })

  async function adminCookie(): Promise<string> {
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

  it('publishes a draft template and leaves published versions immutable', async () => {
    const cookie = await adminCookie()
    const draftBefore = await getOrCreateDraftTemplate(prisma)
    const publishedBefore = await prisma.intakeTemplate.findFirst({
      where: { key: TEMPLATE_KEY, isPublished: true },
      orderBy: { version: 'desc' },
    })
    expect(publishedBefore).toBeTruthy()
    expect(draftBefore.isPublished).toBe(false)
    expect(draftBefore.version).toBeGreaterThan(publishedBefore!.version)

    const editable = draftBefore.fields.find(
      (field) => !field.structurallyEssential,
    )
    expect(editable).toBeTruthy()

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/templates/draft/fields/${editable!.id}`,
      headers: { cookie, origin: ALLOWED_ORIGIN },
      payload: {
        aiGuidance: `Published guidance ${suffix}`,
        exampleText: `Example ${suffix}`,
      },
    })
    expect(patch.statusCode).toBe(200)

    const publish = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/templates/publish',
      headers: { cookie, origin: ALLOWED_ORIGIN },
    })
    expect(publish.statusCode).toBe(200)
    const published = (
      publish.json() as {
        template: { id: string; version: number; isPublished: boolean }
      }
    ).template
    expect(published.isPublished).toBe(true)
    expect(published.version).toBe(draftBefore.version)

    const frozen = await prisma.intakeTemplate.findUniqueOrThrow({
      where: { id: published.id },
      include: { fields: true },
    })
    expect(frozen.isPublished).toBe(true)
    expect(
      frozen.fields.some(
        (field) => field.aiGuidance === `Published guidance ${suffix}`,
      ),
    ).toBe(true)

    // Direct mutation of a published template must not be available via draft API.
    const draftAfter = await getOrCreateDraftTemplate(prisma)
    expect(draftAfter.id).not.toBe(frozen.id)
    expect(draftAfter.isPublished).toBe(false)
    // ensurePublishedTemplate may publish a clean code-defined successor when
    // draft guidance diverges from the fingerprint, so the next draft can be
    // more than +1 ahead of the just-published contaminated version.
    expect(draftAfter.version).toBeGreaterThan(frozen.version)

    const essential = draftAfter.fields.find(
      (field) => field.structurallyEssential,
    )
    if (essential) {
      const blocked = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/templates/draft/fields/${essential.id}`,
        headers: { cookie, origin: ALLOWED_ORIGIN },
        payload: { requiredMode: 'OPTIONAL' },
      })
      expect(blocked.statusCode).toBe(400)
    }

    // Restore clean code-defined template as the active published baseline so
    // test-generated guidance cannot contaminate the demo business template.
    const { ensurePublishedTemplate } = await import(
      '../intake/template-service.js'
    )
    await ensurePublishedTemplate(prisma)
  })
})
