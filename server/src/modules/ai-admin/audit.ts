import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'

export async function recordAdminAudit(
  prisma: PrismaClient,
  input: {
    actorId: string
    action: string
    targetType: string
    targetId?: string | null
    details?: Prisma.InputJsonValue
  },
) {
  return prisma.adminAuditEvent.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      details: input.details,
    },
  })
}
