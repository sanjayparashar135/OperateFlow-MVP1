import { randomUUID } from 'node:crypto'
import type { FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'

declare module 'fastify' {
  interface FastifyRequest {
    requestId: string
  }
}

const REQUEST_ID_HEADER = 'x-request-id'

const requestIdPluginImpl: FastifyPluginAsync = async (app) => {
  app.decorateRequest('requestId', '')

  app.addHook('onRequest', async (request, reply) => {
    const incoming = request.headers[REQUEST_ID_HEADER]
    const requestId =
      typeof incoming === 'string' && incoming.trim().length > 0
        ? incoming.trim()
        : randomUUID()

    request.requestId = requestId
    void reply.header(REQUEST_ID_HEADER, requestId)
  })

  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
      {
        requestId: request.requestId,
        method: request.method,
        url: request.url,
        statusCode: reply.statusCode,
        responseTime: reply.elapsedTime,
      },
      'request completed',
    )
  })
}

export const requestIdPlugin = fp(requestIdPluginImpl, {
  name: 'request-id',
})
