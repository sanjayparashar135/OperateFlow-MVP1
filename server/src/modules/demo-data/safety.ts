import type { Env } from '../../config/env.js'

export interface DemoDataEnvironment {
  nodeEnv: string
  authMode: string
  databaseUrl: string
  host: string
  dbName: string
}

/**
 * Local demo-only gate for destructive Backend Data Management operations.
 */
export function assertDemoDataManagementAllowed(env: Env): DemoDataEnvironment {
  const nodeEnv = env.NODE_ENV
  const authMode = env.AUTH_MODE
  const databaseUrl = env.DATABASE_URL

  if (nodeEnv === 'production') {
    throw Object.assign(
      new Error('Backend Data Management is disabled in production'),
      { statusCode: 403 },
    )
  }
  if (authMode !== 'demo') {
    throw Object.assign(
      new Error('Backend Data Management requires AUTH_MODE=demo'),
      { statusCode: 403 },
    )
  }
  if (!databaseUrl) {
    throw Object.assign(new Error('DATABASE_URL is not configured'), {
      statusCode: 500,
    })
  }

  let parsed: URL
  try {
    parsed = new URL(databaseUrl)
  } catch {
    throw Object.assign(new Error('DATABASE_URL is not a valid URL'), {
      statusCode: 500,
    })
  }

  const host = parsed.hostname
  const dbName = parsed.pathname.replace(/^\//, '').split('?')[0] ?? ''
  const localHosts = new Set(['127.0.0.1', 'localhost', '::1'])
  if (!localHosts.has(host)) {
    throw Object.assign(
      new Error(
        `Database host "${host}" is not a recognized local demo host`,
      ),
      { statusCode: 403 },
    )
  }
  if (!/^operateflow/i.test(dbName)) {
    throw Object.assign(
      new Error(
        `Database name "${dbName}" is not the OperateFlow demo database`,
      ),
      { statusCode: 403 },
    )
  }

  return { nodeEnv, authMode, databaseUrl, host, dbName }
}
