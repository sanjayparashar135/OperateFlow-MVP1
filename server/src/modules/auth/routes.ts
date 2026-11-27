import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  DEMO_PERSONAS,
  getDemoPersonaByKey,
} from './demo-personas.js'
import { permissionsFor } from './permissions.js'
import { verifyPassword } from './password.js'
import {
  createSession,
  revokeSessionByToken,
  SESSION_COOKIE,
} from './session.js'

interface AuthRoutesOptions {
  prisma: PrismaClient
  env: Env
}

const loginBodySchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(200),
})

const demoSelectSchema = z.object({
  personaKey: z.string().min(1).max(64),
})

const GENERIC_LOGIN_ERROR = 'Invalid email or password'

function toAuthUser(user: {
  id: string
  email: string
  name: string
  role: Parameters<typeof permissionsFor>[0]['role']
  isActive: boolean
  canAccessObservability: boolean
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    isActive: user.isActive,
    canAccessObservability: user.canAccessObservability,
  }
}

function setSessionCookie(
  reply: { setCookie: (name: string, value: string, options: object) => void },
  token: string,
  expiresAt: Date,
  env: Env,
) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    expires: expiresAt,
  })
}

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (
  app,
  options,
) => {
  const isDemo = options.env.AUTH_MODE === 'demo'

  app.get('/api/v1/auth/mode', async (request) => {
    return {
      authMode: options.env.AUTH_MODE,
      requestId: request.requestId,
    }
  })

  app.get('/api/v1/auth/demo/personas', async (request, reply) => {
    if (!isDemo) {
      return reply.status(404).send({
        error: 'not_found',
        message: 'Demo Mode is not enabled',
        requestId: request.requestId,
      })
    }

    return {
      personas: DEMO_PERSONAS.map((persona) => ({
        key: persona.key,
        title: persona.title,
        name: persona.name,
        email: persona.email,
        role: persona.role,
        description: persona.description,
      })),
      requestId: request.requestId,
    }
  })

  app.post('/api/v1/auth/demo/select', async (request, reply) => {
    if (!isDemo) {
      return reply.status(404).send({
        error: 'not_found',
        message: 'Demo Mode is not enabled',
        requestId: request.requestId,
      })
    }

    const body = demoSelectSchema.parse(request.body)
    const persona = getDemoPersonaByKey(body.personaKey)
    if (!persona) {
      return reply.status(400).send({
        error: 'validation_error',
        message: 'Unknown demo persona',
        requestId: request.requestId,
      })
    }

    const user = await options.prisma.user.findUnique({
      where: { email: persona.email },
    })
    if (!user || !user.isActive) {
      return reply.status(503).send({
        error: 'unavailable',
        message:
          'Demo persona is not available. Run npm run seed:demo-personas.',
        requestId: request.requestId,
      })
    }

    const existingToken = request.cookies[SESSION_COOKIE]
    if (existingToken) {
      await revokeSessionByToken(options.prisma, existingToken)
    }

    const { token, expiresAt } = await createSession(
      options.prisma,
      user.id,
      options.env.SESSION_TTL_HOURS,
    )
    setSessionCookie(reply, token, expiresAt, options.env)

    const authUser = toAuthUser(user)
    return {
      user: authUser,
      permissions: permissionsFor(authUser),
      requestId: request.requestId,
    }
  })

  app.post('/api/v1/auth/login', async (request, reply) => {
    const body = loginBodySchema.parse(request.body)
    const email = body.email.trim().toLowerCase()

    const user = await options.prisma.user.findUnique({ where: { email } })
    if (!user || !user.isActive) {
      return reply.status(401).send({
        error: 'unauthorized',
        message: GENERIC_LOGIN_ERROR,
        requestId: request.requestId,
      })
    }

    const valid = await verifyPassword(user.passwordHash, body.password)
    if (!valid) {
      return reply.status(401).send({
        error: 'unauthorized',
        message: GENERIC_LOGIN_ERROR,
        requestId: request.requestId,
      })
    }

    const { token, expiresAt } = await createSession(
      options.prisma,
      user.id,
      options.env.SESSION_TTL_HOURS,
    )
    setSessionCookie(reply, token, expiresAt, options.env)

    const authUser = toAuthUser(user)
    return {
      user: authUser,
      permissions: permissionsFor(authUser),
      requestId: request.requestId,
    }
  })

  app.post(
    '/api/v1/auth/logout',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const token = request.cookies[SESSION_COOKIE]
      if (token) {
        await revokeSessionByToken(options.prisma, token)
      }
      reply.clearCookie(SESSION_COOKIE, { path: '/' })
      return { status: 'ok', requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/auth/me',
    { preHandler: [app.authenticate] },
    async (request) => {
      return {
        user: request.user,
        permissions: request.permissions,
        authMode: options.env.AUTH_MODE,
        requestId: request.requestId,
      }
    },
  )
}
