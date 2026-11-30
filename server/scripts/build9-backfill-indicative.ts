import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { persistIndicativeEstimationsForRequest } from '../src/modules/estimation/baseline-service.js'

async function main() {
  const env = loadEnv()
  const prisma = createPrismaClient(env.DATABASE_URL)
  try {
    const reqs = await prisma.intakeRequest.findMany({
      where: { status: { not: 'DRAFT' }, isEvaluation: false },
      select: { id: true, publicId: true },
    })
    for (const r of reqs) {
      await persistIndicativeEstimationsForRequest(prisma, r.id)
      console.log('indicative', r.publicId)
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
