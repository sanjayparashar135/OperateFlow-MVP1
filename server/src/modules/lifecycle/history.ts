import type { Prisma } from '../../generated/prisma/client.js'
import type {
  RequestHistoryEventType,
  UserRole,
} from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'

type Db = PrismaClient | Prisma.TransactionClient

export async function recordRequestHistory(
  prisma: Db,
  input: {
    requestId: string
    flowId?: string | null
    eventType: RequestHistoryEventType
    actorId?: string | null
    actorRole?: UserRole | string | null
    previousStatus?: string | null
    newStatus?: string | null
    estimationVersion?: number | null
    effortHours?: number | null
    detail?: string | null
    payload?: Prisma.InputJsonValue
    createdAt?: Date
  },
) {
  return prisma.requestHistoryEvent.create({
    data: {
      requestId: input.requestId,
      flowId: input.flowId ?? null,
      eventType: input.eventType,
      actorId: input.actorId ?? null,
      actorRole: input.actorRole ? String(input.actorRole) : null,
      previousStatus: input.previousStatus ?? null,
      newStatus: input.newStatus ?? null,
      estimationVersion: input.estimationVersion ?? null,
      effortHours: input.effortHours ?? null,
      detail: input.detail ?? null,
      payload: input.payload,
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    },
  })
}

export async function listRequestHistory(
  prisma: PrismaClient,
  requestId: string,
) {
  return prisma.requestHistoryEvent.findMany({
    where: { requestId },
    include: {
      actor: { select: { id: true, name: true, email: true, role: true } },
    },
    orderBy: { createdAt: 'asc' },
  })
}
