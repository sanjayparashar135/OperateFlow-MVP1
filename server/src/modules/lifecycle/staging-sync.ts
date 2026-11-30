import type { Prisma } from '../../generated/prisma/client.js'
import type { IntakeRequestStatus } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  jiraStatusForRequest,
  serviceNowStatusForRequest,
} from './status.js'

type Db = PrismaClient | Prisma.TransactionClient

export async function appendStagingComment(
  prisma: Db,
  input: {
    requestId: string
    serviceNowId?: string | null
    jiraId?: string | null
    body: string
    authorId?: string | null
  },
) {
  return prisma.stagingComment.create({
    data: {
      requestId: input.requestId,
      serviceNowId: input.serviceNowId ?? null,
      jiraId: input.jiraId ?? null,
      body: input.body,
      authorId: input.authorId ?? null,
    },
  })
}

export function formatDecisionComment(input: {
  headline: string
  reason?: string | null
  publicId: string
  actorName: string
  at: Date
}): string {
  const lines = [
    input.headline,
    '',
    ...(input.reason ? [`Reason: ${input.reason}`, ''] : []),
    `OperateFlow request: ${input.publicId}`,
    `By: ${input.actorName}`,
    `Date: ${input.at.toISOString()}`,
  ]
  return lines.join('\n')
}

export async function syncStagingStatusesForRequest(
  prisma: Db,
  input: {
    requestId: string
    status: IntakeRequestStatus
    comment?: string | null
    authorId?: string | null
  },
) {
  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: input.requestId },
    include: {
      serviceNowRecord: true,
      flows: {
        include: { jiraRecord: true },
        orderBy: { sortOrder: 'asc' },
      },
    },
  })

  if (request.serviceNowRecord) {
    await prisma.serviceNowStg.update({
      where: { id: request.serviceNowRecord.id },
      data: { status: serviceNowStatusForRequest(input.status) },
    })
    if (input.comment) {
      await appendStagingComment(prisma, {
        requestId: request.id,
        serviceNowId: request.serviceNowRecord.id,
        body: input.comment,
        authorId: input.authorId,
      })
    }
  }

  for (const flow of request.flows) {
    if (!flow.jiraRecord) continue
    await prisma.jiraStg.update({
      where: { id: flow.jiraRecord.id },
      data: {
        status: jiraStatusForRequest(input.status, flow.assessmentStatus),
      },
    })
    if (input.comment) {
      await appendStagingComment(prisma, {
        requestId: request.id,
        jiraId: flow.jiraRecord.id,
        body: input.comment,
        authorId: input.authorId,
      })
    }
  }
}

export async function closeStagingRecordsForWithdrawal(
  prisma: Db,
  input: {
    requestId: string
    publicId: string
    reason: string
    actorId: string
    actorName: string
    at: Date
  },
) {
  const comment = formatDecisionComment({
    headline: 'Request withdrawn by the requester.',
    reason: input.reason,
    publicId: input.publicId,
    actorName: input.actorName,
    at: input.at,
  })

  await syncStagingStatusesForRequest(prisma, {
    requestId: input.requestId,
    status: 'WITHDRAWN',
    comment,
    authorId: input.actorId,
  })
}
