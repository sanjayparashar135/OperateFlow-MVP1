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

/**
 * Appends a user message, or reuses the latest one on retry when content matches.
 * Removes a trailing failed assistant message so retry does not duplicate turns.
 */
export async function appendUserMessageForTurn(
  prisma: PrismaClient,
  conversationId: string,
  content: string,
) {
  const recent = await prisma.intakeMessage.findMany({
    where: { conversationId },
    orderBy: { createdAt: 'desc' },
    take: 2,
  })
  const latest = recent[0]
  const previous = recent[1]

  if (
    latest?.role === 'ASSISTANT' &&
    latest.metadata &&
    typeof latest.metadata === 'object' &&
    !Array.isArray(latest.metadata) &&
    'errorCategory' in (latest.metadata as Record<string, unknown>) &&
    previous?.role === 'USER' &&
    previous.content === content
  ) {
    await prisma.intakeMessage.delete({ where: { id: latest.id } })
    return previous
  }

  if (latest?.role === 'USER' && latest.content === content) {
    return latest
  }

  return appendMessage(prisma, conversationId, {
    role: 'USER',
    content,
  })
}
