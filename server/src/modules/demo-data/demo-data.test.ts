import { describe, expect, it } from 'vitest'
import { DEMO_TABLE_CATALOG, getDemoTable } from './catalog.js'
import { assertDemoDataManagementAllowed } from './safety.js'
import type { Env } from '../../config/env.js'

function env(overrides: Partial<Env> = {}): Env {
  return {
    NODE_ENV: 'development',
    AUTH_MODE: 'demo',
    DATABASE_URL:
      'postgresql://operateflow:operateflow_dev_password@127.0.0.1:5432/operateflow?schema=public',
    ...overrides,
  } as Env
}

describe('demo data management guards', () => {
  it('allows recognized local demo environment', () => {
    const result = assertDemoDataManagementAllowed(env())
    expect(result.dbName).toBe('operateflow')
    expect(result.host).toBe('127.0.0.1')
  })

  it('rejects production', () => {
    expect(() =>
      assertDemoDataManagementAllowed(env({ NODE_ENV: 'production' })),
    ).toThrow(/production/i)
  })

  it('rejects non-demo auth mode', () => {
    expect(() =>
      assertDemoDataManagementAllowed(env({ AUTH_MODE: 'local' })),
    ).toThrow(/AUTH_MODE/i)
  })

  it('rejects non-local hosts', () => {
    expect(() =>
      assertDemoDataManagementAllowed(
        env({
          DATABASE_URL:
            'postgresql://operateflow:x@db.example.com:5432/operateflow',
        }),
      ),
    ).toThrow(/local demo host/i)
  })
})

describe('demo table catalog', () => {
  it('includes business, AI, and configuration categories', () => {
    const categories = new Set(DEMO_TABLE_CATALOG.map((table) => table.category))
    expect(categories.has('business_transactions')).toBe(true)
    expect(categories.has('ai_operations')).toBe(true)
    expect(categories.has('configuration_administration')).toBe(true)
  })

  it('protects sessions from viewing confidential values', () => {
    const sessions = getDemoTable('session')
    expect(sessions?.canView).toBe(false)
    expect(sessions?.protectedValues).toBe(true)
  })

  it('blocks individual staging deletes via canDelete=false', () => {
    expect(getDemoTable('jiraStg')?.canDelete).toBe(false)
    expect(getDemoTable('serviceNowStg')?.canDelete).toBe(false)
    expect(getDemoTable('intakeRequest')?.canDelete).toBe(true)
  })
})
