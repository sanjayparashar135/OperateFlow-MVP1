import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import { permissionsFor } from '../auth/permissions.js'
import { redactSecrets } from './redaction.js'
import { scoreScenario } from './evaluation/scoring.js'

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

describe('ai administration authorization and core services', () => {
  let app: FastifyInstance
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  const suffix = Date.now().toString(36)
  const adminEmail = `admin-ai-${suffix}@example.com`
  const requesterEmail = `req-ai-${suffix}@example.com`
  const clientIp = `203.0.113.${(Date.now() % 200) + 1}`

  beforeAll(async () => {
    const passwordHash = await hashPassword('TestPassword1!')
    await prisma.user.createMany({
      data: [
        {
          email: adminEmail,
          name: 'AI Admin',
          role: 'ADMINISTRATOR',
          passwordHash,
          canAccessObservability: true,
        },
        {
          email: requesterEmail,
          name: 'Requester',
          role: 'REQUESTER',
          passwordHash,
          canAccessObservability: false,
        },
      ],
    })
    app = (await buildApp({ env: testEnv, prisma })).app
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
    await prisma.session.deleteMany({
      where: { user: { email: { contains: suffix } } },
    })
    await prisma.user.deleteMany({ where: { email: { contains: suffix } } })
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

  it('grants AI admin permissions only to administrators', () => {
    expect(
      permissionsFor({
        id: '1',
        email: 'a',
        name: 'a',
        role: 'ADMINISTRATOR',
        isActive: true,
        canAccessObservability: true,
      }).canManageAiAdministration,
    ).toBe(true)
    expect(
      permissionsFor({
        id: '2',
        email: 'b',
        name: 'b',
        role: 'DEVELOPMENT_LEAD',
        isActive: true,
        canAccessObservability: true,
      }).canAccessAdminWorkspace,
    ).toBe(false)
  })

  it('rejects non-admin access to AI admin APIs', async () => {
    const requesterCookie = await login(requesterEmail)
    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/dashboard',
      headers: { cookie: requesterCookie },
    })
    expect(denied.statusCode).toBe(403)

    const debugDenied = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/prompts',
      headers: { cookie: requesterCookie },
    })
    expect(debugDenied.statusCode).toBe(403)
  })

  it('allows administrator dashboard and prompt listing', async () => {
    const adminCookie = await login(adminEmail)
    const dashboard = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/dashboard',
      headers: { cookie: adminCookie },
    })
    expect(dashboard.statusCode).toBe(200)

    const prompts = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/prompts',
      headers: { cookie: adminCookie },
    })
    expect(prompts.statusCode).toBe(200)
    const body = prompts.json() as { prompts: Array<{ status: string }> }
    expect(body.prompts.some((p) => p.status === 'PUBLISHED')).toBe(true)
  })

  it('supports prompt candidate create/publish/rollback immutability', async () => {
    const adminCookie = await login(adminEmail)
    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/prompts?agentId=intelligent_intake',
      headers: { cookie: adminCookie },
    })
    const published = (
      list.json() as {
        prompts: Array<{ id: string; version: string; content: string; status: string }>
      }
    ).prompts.find((p) => p.status === 'PUBLISHED')
    expect(published).toBeTruthy()

    const version = `test-candidate-${suffix}`
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/ai/prompts/candidates',
      headers: { cookie: adminCookie, origin: ALLOWED_ORIGIN },
      payload: {
        agentId: 'intelligent_intake',
        version,
        content: `${published?.content ?? 'test'}\n\n# candidate note`,
        changeRationale: 'test candidate',
        fromVersionId: published?.id,
      },
    })
    expect(created.statusCode).toBe(200)
    const candidateId = (created.json() as { prompt: { id: string } }).prompt.id

    const publishedResp = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/ai/prompts/${candidateId}/publish`,
      headers: { cookie: adminCookie, origin: ALLOWED_ORIGIN },
      payload: {},
    })
    expect(publishedResp.statusCode).toBe(200)

    const editDenied = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/ai/prompts/${candidateId}`,
      headers: { cookie: adminCookie, origin: ALLOWED_ORIGIN },
      payload: { content: 'should fail' },
    })
    expect(editDenied.statusCode).toBe(400)

    const rolled = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/ai/prompts/${published!.id}/rollback`,
      headers: { cookie: adminCookie, origin: ALLOWED_ORIGIN },
      payload: { reason: 'restore baseline for tests' },
    })
    expect(rolled.statusCode).toBe(200)
    expect(
      (rolled.json() as { prompt: { version: string; status: string } }).prompt
        .status,
    ).toBe('PUBLISHED')
    expect(
      (rolled.json() as { prompt: { version: string } }).prompt.version,
    ).toBe(published!.version)
  })

  it('redacts secrets from debug payloads but preserves token metrics', () => {
    const redacted = redactSecrets({
      authorization: 'Bearer secret-token',
      apiKey: 'sk-abcdefghijklmnopqrstuvwxyz',
      nested: { password: 'hunter2', message: 'ok' },
      inputTokens: 120,
      outputTokens: 40,
      timeToFirstTokenMs: 850,
      sessionToken: 'should-redact',
    }) as Record<string, unknown>
    expect(redacted.authorization).toBe('[REDACTED]')
    expect(redacted.apiKey).toBe('[REDACTED]')
    expect((redacted.nested as Record<string, unknown>).password).toBe(
      '[REDACTED]',
    )
    expect(redacted.inputTokens).toBe(120)
    expect(redacted.outputTokens).toBe(40)
    expect(redacted.timeToFirstTokenMs).toBe(850)
    expect(redacted.sessionToken).toBe('[REDACTED]')
  })

  it('scores evaluation scenarios deterministically', () => {
    const result = scoreScenario({
      definition: {
        userMessages: ['test'],
        expected: {
          projectFields: {
            projectName: 'Employee Master Sync',
            expectedBusinessLogic: 'Sync employees from Workday to HCM nightly',
          },
          flowCount: 1,
          flows: [
            {
              platform: 'OIC',
              requestType: 'NEW',
            },
          ],
          businessLogicContains: ['Workday', 'HCM'],
        },
      },
      intents: ['new_requirement'],
      assistantMessages: ['Captured your employee sync request.'],
      followUpQuestions: [],
      actual: {
        projectValues: {
          projectName: 'Employee Master Sync',
          expectedBusinessLogic: 'Sync employees from Workday to HCM nightly',
        },
        flows: [
          {
            platform: 'OIC',
            requestType: 'NEW',
            values: {},
          },
        ],
        missingRequired: [],
        submissionReady: false,
        llmCallCount: 1,
        exchangeCount: 1,
      },
    })
    expect(result.passed).toBe(true)
  })

  it('fails when expected flow identity is missing from persisted state', () => {
    const result = scoreScenario({
      definition: {
        userMessages: ['test'],
        expected: {
          flows: [
            {
              platform: 'OIC',
              requestType: 'NEW',
            },
          ],
        },
      },
      intents: ['new_requirement'],
      assistantMessages: ['ok'],
      followUpQuestions: [],
      actual: {
        projectValues: {},
        flows: [
          {
            platform: 'UNKNOWN',
            requestType: 'UNKNOWN',
            values: {},
          },
        ],
        missingRequired: [],
        submissionReady: false,
        llmCallCount: 1,
        exchangeCount: 1,
      },
    })
    expect(result.passed).toBe(false)
    expect(
      result.failedAssertions.some((a) => a.toLowerCase().includes('platform')),
    ).toBe(true)
  })

  it('lists evaluation scenarios for administrators', async () => {
    const adminCookie = await login(adminEmail)
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/ai/evaluations/scenarios',
      headers: { cookie: adminCookie },
    })
    expect(response.statusCode).toBe(200)
    const body = response.json() as { scenarios: unknown[] }
    expect(body.scenarios.length).toBeGreaterThanOrEqual(10)
  })
})
