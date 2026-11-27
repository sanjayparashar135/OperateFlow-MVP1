import type { FastifyError, FastifyPluginAsync } from 'fastify'
import fp from 'fastify-plugin'
import { ZodError } from 'zod'

function isFastifyError(error: unknown): error is FastifyError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    typeof (error as { statusCode?: unknown }).statusCode === 'number'
  )
}

const errorHandlerPluginImpl: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((error, request, reply) => {
    const requestId = request.requestId

    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'validation_error',
        message: 'Request validation failed',
        requestId,
        details: error.issues,
      })
    }

    const statusCode = isFastifyError(error)
      ? (error.statusCode ?? 500)
      : 500

    const message =
      error instanceof Error ? error.message : 'Request failed'

    if (statusCode >= 500) {
      request.log.error(
        {
          requestId,
          err: {
            message,
            name: error instanceof Error ? error.name : 'Error',
          },
        },
        'unhandled error',
      )
    }

    return reply.status(statusCode).send({
      error: statusCode >= 500 ? 'internal_error' : 'request_error',
      message: statusCode >= 500 ? 'An unexpected error occurred' : message,
      requestId,
    })
  })

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      error: 'not_found',
      message: `Route ${request.method} ${request.url} not found`,
      requestId: request.requestId,
    })
  })
}

export const errorHandlerPlugin = fp(errorHandlerPluginImpl, {
  name: 'error-handler',
})
