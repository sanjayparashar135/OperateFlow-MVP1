import { createHash, randomBytes } from 'node:crypto'
import type { PrismaClient } from '../../db/prisma.js'

export const SESSION_COOKIE = 'of_session'

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function createSessionToken(): string {
  return randomBytes(32).toString('base64url')
}

export async function createSession(
  prisma: PrismaClient,
  userId: string,
  ttlHours: number,
): Promise<{ token: string; expiresAt: Date }> {
  const token = createSessionToken()
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000)
  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashSessionToken(token),
      expiresAt,
    },
  })
  return { token, expiresAt }
}

export async function revokeSessionByToken(
  prisma: PrismaClient,
  token: string,
): Promise<void> {
  await prisma.session.deleteMany({
    where: { tokenHash: hashSessionToken(token) },
  })
}

export async function revokeAllUserSessions(
  prisma: PrismaClient,
  userId: string,
): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } })
}

export async function findUserBySessionToken(
  prisma: PrismaClient,
  token: string,
) {
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: true },
  })
  if (!session) return null
  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined)
    return null
  }
  if (!session.user.isActive) {
    await prisma.session.deleteMany({ where: { userId: session.userId } })
    return null
  }
  return session.user
}
