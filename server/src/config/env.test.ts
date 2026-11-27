import { describe, expect, it } from 'vitest'
import { loadEnv } from './env.js'

const base = {
  DATABASE_URL:
    'postgresql://operateflow:operateflow_dev_password@127.0.0.1:5432/operateflow?schema=public',
  SESSION_SECRET: 'test-session-secret-operateflow-32chars!!',
}

describe('loadEnv AUTH_MODE', () => {
  it('defaults to local and allows explicit demo in development', () => {
    expect(loadEnv({ ...base }).AUTH_MODE).toBe('local')
    expect(
      loadEnv({ ...base, NODE_ENV: 'development', AUTH_MODE: 'demo' }).AUTH_MODE,
    ).toBe('demo')
  })

  it('rejects demo mode when NODE_ENV is production', () => {
    expect(() =>
      loadEnv({
        ...base,
        NODE_ENV: 'production',
        AUTH_MODE: 'demo',
      }),
    ).toThrow(/AUTH_MODE=demo is not allowed/)
  })
})
