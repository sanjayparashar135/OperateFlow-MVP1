import { loadEnv } from './config/env.js'
import { buildApp } from './app.js'

async function main() {
  const env = loadEnv()
  const { app } = await buildApp({ env })

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutting down')
    try {
      await app.close()
      process.exit(0)
    } catch (error) {
      app.log.error(
        { err: error instanceof Error ? error.message : 'unknown' },
        'error during shutdown',
      )
      process.exit(1)
    }
  }

  process.on('SIGINT', () => {
    void shutdown('SIGINT')
  })
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM')
  })

  await app.listen({ host: env.HOST, port: env.PORT })
  app.log.info(
    { host: env.HOST, port: env.PORT },
    'OperateFlow API listening',
  )
}

main().catch((error: unknown) => {
  console.error(
    'Failed to start OperateFlow API:',
    error instanceof Error ? error.message : error,
  )
  process.exit(1)
})
