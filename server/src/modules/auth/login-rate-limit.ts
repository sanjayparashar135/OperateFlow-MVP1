import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import fp from 'fastify-plugin'
import type { PrismaClient } from '../../db/prisma.js'

interface LoginRateLimitOptions {
  prisma: PrismaClient
  maxAttempts?: number
  windowMs?: number
  blockMs?: number
}

function clientKey(request: FastifyRequest): string {
  const forwarded = request.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0]!.trim()
  }
  return request.ip || 'unknown'
}

const loginRateLimitPluginImpl: FastifyPluginAsync<
  LoginRateLimitOptions
> = async (app, options) => {
  const maxAttempts = options.maxAttempts ?? 10
  const windowMs = options.windowMs ?? 15 * 60 * 1000
  const blockMs = options.blockMs ?? 15 * 60 * 1000

  app.addHook('preHandler', async (request, reply) => {
    if (request.method !== 'POST' || request.url !== '/api/v1/auth/login') {
      return
    }

    const key = `login:${clientKey(request)}`
    const now = new Date()
    let record = await options.prisma.loginRateLimit.findUnique({
      where: { key },
    })

    if (record?.blockedUntil && record.blockedUntil > now) {
      return reply.status(429).send({
        error: 'rate_limited',
        message: 'Too many login attempts. Try again later.',
        requestId: request.requestId,
      })
    }

    if (!record || now.getTime() - record.windowStart.getTime() > windowMs) {
      record = await options.prisma.loginRateLimit.upsert({
        where: { key },
        create: { key, attempts: 1, windowStart: now, blockedUntil: null },
        update: { attempts: 1, windowStart: now, blockedUntil: null },
      })
      return
    }

    const attempts = record.attempts + 1
    const blockedUntil =
      attempts >= maxAttempts ? new Date(now.getTime() + blockMs) : null

    await options.prisma.loginRateLimit.update({
      where: { key },
      data: { attempts, blockedUntil },
    })

    if (blockedUntil) {
      return reply.status(429).send({
        error: 'rate_limited',
        message: 'Too many login attempts. Try again later.',
        requestId: request.requestId,
      })
    }
  })
}

export const loginRateLimitPlugin = fp(loginRateLimitPluginImpl, {
  name: 'login-rate-limit',
})
