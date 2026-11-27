import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import Fastify from 'fastify'
import type { Env } from './config/env.js'
import { parseCorsOrigins } from './config/env.js'
import { createPrismaClient, type PrismaClient } from './db/prisma.js'
import { adminRoutes } from './modules/admin/routes.js'
import { aiRoutes } from './modules/ai/routes.js'
import { architectRoutes } from './modules/architect/routes.js'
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
    serviceVersion: '0.4.0',
  })
  await app.register(authRoutes, { prisma, env: options.env })
  await app.register(intakeRoutes, { prisma })
  await app.register(aiRoutes, { prisma, env: options.env })
  await app.register(architectRoutes, { prisma, env: options.env })
  await app.register(integrationRoutes, { prisma })
  await app.register(observabilityRoutes, { prisma, env: options.env })
  await app.register(adminRoutes, { prisma })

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
