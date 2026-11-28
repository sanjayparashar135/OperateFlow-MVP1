import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import { createDraftRequest } from '../intake/request-service.js'
import { ensurePublishedTemplate } from '../intake/template-service.js'
import type { Env } from '../../config/env.js'
import { processIntakeMessage } from './orchestrator.js'

const testEnv: Env = {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: 3001,
  DATABASE_URL:
    process.env.DATABASE_URL ??
    'postgresql://operateflow:operateflow_dev_password@127.0.0.1:5432/operateflow?schema=public',
  LOG_LEVEL: 'silent',
  CORS_ORIGIN: 'http://127.0.0.1:5173',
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

describe('orchestrator greeting short-circuit (scenario F)', () => {
  const prisma = createPrismaClient(testEnv.DATABASE_URL)
  const suffix = `greet${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  let requesterId = ''
  let requestId = ''

  beforeAll(async () => {
    await ensurePublishedTemplate(prisma)
    const user = await prisma.user.create({
      data: {
        email: `greet-${suffix}@example.com`,
        name: 'Greeting Tester',
        role: 'REQUESTER',
        passwordHash: await hashPassword('TestPassword1!'),
      },
    })
    requesterId = user.id
    const draft = await createDraftRequest(prisma, {
      id: requesterId,
      name: 'Greeting Tester',
    })
    requestId = draft.id
  })

  afterAll(async () => {
    if (requestId) {
      await prisma.intakeRequest.deleteMany({ where: { id: requestId } })
    }
    if (requesterId) {
      await prisma.session.deleteMany({ where: { userId: requesterId } })
      await prisma.user.deleteMany({ where: { id: requesterId } })
    }
    await prisma.$disconnect()
  })

  it('handles Hi with zero LLM calls and no project field writes', async () => {
    const before = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: requestId },
    })

    const result = await processIntakeMessage({
      prisma,
      env: testEnv,
      requestId,
      userId: requesterId,
      correlationId: `corr-${suffix}`,
      userMessage: 'Hi',
    })

    expect(result.route).toBe('greeting')
    expect(result.message.content.toLowerCase()).toContain('hi')

    const trace = await prisma.aiTrace.findUniqueOrThrow({
      where: { id: result.traceId },
      include: { spans: true },
    })
    expect(trace.llmCallCount).toBe(0)
    expect(trace.spans.every((span) => span.operationType !== 'llm')).toBe(true)

    const after = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: requestId },
    })
    expect(after.projectValues).toEqual(before.projectValues)
    expect(after.contentRevision).toBe(before.contentRevision)
  })
})
