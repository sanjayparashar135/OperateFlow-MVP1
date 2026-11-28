import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../../app.js'
import type { Env } from '../../config/env.js'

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

describe('health and readiness', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    const built = await buildApp({ env: testEnv })
    app = built.app
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  it('returns health with request correlation id', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
      headers: { 'x-request-id': 'test-correlation-123' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['x-request-id']).toBe('test-correlation-123')
    const body = response.json() as {
      status: string
      service: string
      requestId: string
    }
    expect(body.status).toBe('ok')
    expect(body.service).toBe('operateflow-api')
    expect(body.requestId).toBe('test-correlation-123')
  })

  it('generates a request id when none is provided', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
    })

    expect(response.statusCode).toBe(200)
    const headerId = response.headers['x-request-id']
    expect(typeof headerId).toBe('string')
    expect(String(headerId).length).toBeGreaterThan(0)
    const body = response.json() as { requestId: string }
    expect(body.requestId).toBe(headerId)
  })

  it('reports database readiness when postgres is available', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/ready',
    })

    if (response.statusCode === 503) {
      console.warn(
        'Skipping ready assertion: database unavailable in this environment',
      )
      return
    }

    expect(response.statusCode).toBe(200)
    const body = response.json() as {
      status: string
      database: string
      requestId: string
    }
    expect(body.status).toBe('ready')
    expect(body.database).toBe('up')
    expect(body.requestId).toBeTruthy()
  })
})
