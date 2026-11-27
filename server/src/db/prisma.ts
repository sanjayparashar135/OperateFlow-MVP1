import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../generated/prisma/client.js'

export function createPrismaClient(
  databaseUrl: string = process.env.DATABASE_URL ?? '',
): PrismaClient {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to initialize Prisma Client')
  }

  const adapter = new PrismaPg({
    connectionString: databaseUrl,
  })

  return new PrismaClient({
    adapter,
    log:
      process.env.NODE_ENV === 'development'
        ? ['error', 'warn']
        : ['error'],
  })
}

export type { PrismaClient }
