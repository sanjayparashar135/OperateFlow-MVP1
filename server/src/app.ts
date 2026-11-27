import cors from '@fastify/cors'
import Fastify from 'fastify'
import type { Env } from './config/env.js'
import { parseCorsOrigins } from './config/env.js'
import { createPrismaClient, type PrismaClient } from './db/prisma.js'
import { healthRoutes } from './modules/health/routes.js'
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
          'DATABASE_URL',
          'password',
          'POSTGRES_PASSWORD',
        ],
        remove: true,
      },
    },
  })

  await app.register(requestIdPlugin)
  await app.register(errorHandlerPlugin)
  await app.register(cors, {
    origin: parseCorsOrigins(options.env.CORS_ORIGIN),
  })

  app.decorate('prisma', prisma)

  await app.register(healthRoutes, {
    prisma,
    serviceVersion: '0.1.0',
  })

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
