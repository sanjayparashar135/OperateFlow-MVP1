import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'

async function main() {
  const prisma = createPrismaClient(loadEnv().DATABASE_URL)
  try {
    const r = await prisma.intakeRequest.findFirst({
      where: { publicId: 'OF-REQ-00019' },
      include: { requester: true },
    })
    console.log(r?.id, r?.requester)
  } finally {
    await prisma.$disconnect()
  }
}
main()
