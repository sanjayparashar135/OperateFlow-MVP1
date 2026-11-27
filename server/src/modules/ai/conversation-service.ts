import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'

export async function getOrCreateConversation(
  prisma: PrismaClient,
  requestId: string,
) {
  const existing = await prisma.intakeConversation.findFirst({
    where: { requestId },
    orderBy: { updatedAt: 'desc' },
  })
  if (existing) return existing
  return prisma.intakeConversation.create({
    data: { requestId },
  })
}

export async function listMessages(
  prisma: PrismaClient,
  conversationId: string,
) {
  return prisma.intakeMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: 'asc' },
  })
}

export async function appendMessage(
  prisma: PrismaClient,
  conversationId: string,
  input: {
    role: 'USER' | 'ASSISTANT' | 'SYSTEM'
    content: string
    metadata?: Prisma.InputJsonValue
  },
) {
  const message = await prisma.intakeMessage.create({
    data: {
      conversationId,
      role: input.role,
      content: input.content,
      metadata: input.metadata,
    },
  })
  await prisma.intakeConversation.update({
    where: { id: conversationId },
    data: { updatedAt: new Date() },
  })
  return message
}
