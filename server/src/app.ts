import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import Fastify from 'fastify'
import type { Env } from './config/env.js'
import { parseCorsOrigins } from './config/env.js'
import { createPrismaClient, type PrismaClient } from './db/prisma.js'
import { adminRoutes } from './modules/admin/routes.js'
import { aiAdminRoutes } from './modules/ai-admin/routes.js'
import { demoDataRoutes } from './modules/demo-data/routes.js'
import { deliveryRoutes } from './modules/delivery/routes.js'
import { aiRoutes } from './modules/ai/routes.js'
import { architectRoutes } from './modules/architect/routes.js'
import { lifecycleRoutes } from './modules/lifecycle/routes.js'
import { authRoutes } from './modules/auth/routes.js'
import { loginRateLimitPlugin } from './modules/auth/login-rate-limit.js'
import { healthRoutes } from './modules/health/routes.js'
import { intakeRoutes } from './modules/intake/routes.js'
import { integrationRoutes } from './modules/integrations/routes.js'
import { observabilityRoutes } from './modules/observability/routes.js'
import { authPlugin } from './plugins/auth.js'
import { csrfOriginPlugin } from './plugins/csrf-origin.js'
import { errorHandlerPlugin } from './plugins/error-handler.js'
import { requestIdPlugin } from './plugins/request-id.js'

export interface BuildAppOptions {
  env: Env
  prisma?: PrismaClient
}

export async function buildApp(options: BuildAppOptions) {
  const prisma =
    options.prisma ?? createPrismaClient(options.env.DATABASE_URL)

  const app = Fastify({
    logger: {
      level: options.env.LOG_LEVEL,
      transport:
        options.env.NODE_ENV === 'development'
          ? {
              target: 'pino-pretty',
              options: {
                colorize: true,
                translateTime: 'SYS:standard',
              },
            }
          : undefined,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.body.password',
          'DATABASE_URL',
          'password',
          'passwordHash',
          'POSTGRES_PASSWORD',
          'SESSION_SECRET',
          'OPENAI_API_KEY',
          'token',
        ],
        remove: true,
      },
    },
  })

  await app.register(requestIdPlugin)
  await app.register(errorHandlerPlugin)
  await app.register(cors, {
    origin: parseCorsOrigins(options.env.CORS_ORIGIN),
    credentials: true,
  })
  await app.register(cookie)
  await app.register(csrfOriginPlugin, {
    corsOrigin: options.env.CORS_ORIGIN,
  })
  await app.register(loginRateLimitPlugin, { prisma })
  await app.register(authPlugin, { prisma, env: options.env })

  app.decorate('prisma', prisma)

  await app.register(healthRoutes, {
    prisma,
    serviceVersion: '0.7.0',
  })
  await app.register(authRoutes, { prisma, env: options.env })
  await app.register(intakeRoutes, { prisma })
  await app.register(aiRoutes, { prisma, env: options.env })
  await app.register(architectRoutes, { prisma, env: options.env })
  await app.register(lifecycleRoutes, { prisma })
  await app.register(deliveryRoutes, { prisma, env: options.env })
  await app.register(integrationRoutes, { prisma })
  await app.register(observabilityRoutes, { prisma, env: options.env })
  await app.register(adminRoutes, { prisma })
  await app.register(aiAdminRoutes, { prisma, env: options.env })
  await app.register(demoDataRoutes, { prisma, env: options.env })

  // Bootstrap prompt/config registry + evaluation dataset on startup (idempotent).
  const { ensurePublishedPromptAndConfigRegistry } = await import(
    './modules/ai-admin/bootstrap.js'
  )
  const { ensureEvaluationScenarioDataset } = await import(
    './modules/ai-admin/evaluation/dataset.js'
  )
  await ensurePublishedPromptAndConfigRegistry(prisma, options.env)
  await ensureEvaluationScenarioDataset(prisma)

  // Best-effort demo identifier migration (OF-* → JIRA-*). Skips on collision.
  if (options.env.AUTH_MODE === 'demo' && options.env.NODE_ENV !== 'production') {
    try {
      const { migrateJiraIssueKeyPrefix } = await import(
        './modules/demo-data/service.js'
      )
      await migrateJiraIssueKeyPrefix(prisma)
    } catch (error) {
      app.log.warn(
        { err: error },
        'Jira identifier prefix migration skipped',
      )
    }
    try {
      const { ensureDemoDeliveryResources } = await import(
        './modules/delivery/demo-resources.js'
      )
      await ensureDemoDeliveryResources(prisma)
    } catch (error) {
      app.log.warn(
        { err: error },
        'Demo delivery resource seed skipped',
      )
    }
  }

  app.addHook('onClose', async () => {
    await prisma.$disconnect()
  })

  return { app, prisma }
}

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient
  }
}
