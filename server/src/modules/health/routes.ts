import type { FastifyPluginAsync } from 'fastify'
import type { PrismaClient } from '../../db/prisma.js'

interface HealthRoutesOptions {
  prisma: PrismaClient
  serviceVersion: string
}

export const healthRoutes: FastifyPluginAsync<HealthRoutesOptions> = async (
  app,
  options,
) => {
  app.get('/api/v1/health', async (request) => {
    return {
      status: 'ok' as const,
      service: 'operateflow-api',
      version: options.serviceVersion,
      requestId: request.requestId,
      timestamp: new Date().toISOString(),
    }
  })

  app.get('/api/v1/ready', async (request, reply) => {
    try {
      await options.prisma.$queryRaw`SELECT 1`
      return {
        status: 'ready' as const,
        database: 'up' as const,
        requestId: request.requestId,
        timestamp: new Date().toISOString(),
      }
    } catch (error) {
      request.log.error(
        {
          requestId: request.requestId,
          err: {
            message: error instanceof Error ? error.message : 'unknown',
          },
        },
        'database readiness check failed',
      )
      return reply.status(503).send({
        status: 'not_ready' as const,
        database: 'down' as const,
        requestId: request.requestId,
        timestamp: new Date().toISOString(),
      })
    }
  })
}
