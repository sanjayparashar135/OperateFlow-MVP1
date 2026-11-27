import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import { parseCorsOrigins } from '../config/env.js'
import { SESSION_COOKIE } from '../modules/auth/session.js'

interface CsrfOriginOptions {
  corsOrigin: string
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function originFromReferer(referer: string): string | null {
  try {
    return new URL(referer).origin
  } catch {
    return null
  }
}

function hasSessionCookie(cookieHeader: string | undefined): boolean {
  if (!cookieHeader) return false
  return cookieHeader
    .split(';')
    .some((part) => part.trim().startsWith(`${SESSION_COOKIE}=`))
}

const csrfOriginPluginImpl: FastifyPluginAsync<CsrfOriginOptions> = async (
  app,
  options,
) => {
  const allowed = new Set(parseCorsOrigins(options.corsOrigin))

  app.addHook('onRequest', async (request, reply) => {
    if (!UNSAFE_METHODS.has(request.method)) {
      return
    }

    const originHeader = request.headers.origin
    if (typeof originHeader === 'string' && originHeader.length > 0) {
      if (!allowed.has(originHeader)) {
        return reply.status(403).send({
          error: 'forbidden',
          message: 'Invalid request origin',
          requestId: request.requestId,
        })
      }
      return
    }

    const refererHeader = request.headers.referer
    if (typeof refererHeader === 'string' && refererHeader.length > 0) {
      const refererOrigin = originFromReferer(refererHeader)
      if (!refererOrigin || !allowed.has(refererOrigin)) {
        return reply.status(403).send({
          error: 'forbidden',
          message: 'Invalid request origin',
          requestId: request.requestId,
        })
      }
      return
    }

    // Cookie-authenticated mutations from browsers must carry Origin/Referer.
    if (hasSessionCookie(request.headers.cookie)) {
      return reply.status(403).send({
        error: 'forbidden',
        message: 'Missing request origin',
        requestId: request.requestId,
      })
    }
  })
}

export const csrfOriginPlugin = fp(csrfOriginPluginImpl, {
  name: 'csrf-origin',
})
