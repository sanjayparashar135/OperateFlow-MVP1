import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import fp from 'fastify-plugin'
import type { Env } from '../config/env.js'
import type { PrismaClient } from '../db/prisma.js'
import {
  type AuthUser,
  permissionsFor,
  type Permissions,
} from '../modules/auth/permissions.js'
import {
  findUserBySessionToken,
  SESSION_COOKIE,
} from '../modules/auth/session.js'

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null
    permissions: Permissions | null
  }

  interface FastifyInstance {
    authenticate: (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => Promise<void>
    requirePermission: (
      check: (permissions: Permissions, user: AuthUser) => boolean,
    ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>
  }
}

interface AuthPluginOptions {
  prisma: PrismaClient
  env: Env
}

const authPluginImpl: FastifyPluginAsync<AuthPluginOptions> = async (
  app,
  options,
) => {
  app.decorateRequest('user', null)
  app.decorateRequest('permissions', null)

  app.addHook('onRequest', async (request) => {
    const token = request.cookies[SESSION_COOKIE]
    if (!token) {
      request.user = null
      request.permissions = null
      return
    }
    const user = await findUserBySessionToken(options.prisma, token)
    if (!user) {
      request.user = null
      request.permissions = null
      return
    }
    const authUser: AuthUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      isActive: user.isActive,
      canAccessObservability: user.canAccessObservability,
    }
    request.user = authUser
    request.permissions = permissionsFor(authUser)
  })

  app.decorate(
    'authenticate',
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!request.user || !request.permissions) {
        return reply.status(401).send({
          error: 'unauthorized',
          message: 'Authentication required',
          requestId: request.requestId,
        })
      }
    },
  )

  app.decorate(
    'requirePermission',
    (check: (permissions: Permissions, user: AuthUser) => boolean) => {
      return async (request: FastifyRequest, reply: FastifyReply) => {
        await app.authenticate(request, reply)
        if (reply.sent) return
        if (
          !request.user ||
          !request.permissions ||
          !check(request.permissions, request.user)
        ) {
          return reply.status(403).send({
            error: 'forbidden',
            message: 'Insufficient permissions',
            requestId: request.requestId,
          })
        }
      }
    },
  )
}

export const authPlugin = fp(authPluginImpl, {
  name: 'auth',
  dependencies: ['@fastify/cookie'],
})
