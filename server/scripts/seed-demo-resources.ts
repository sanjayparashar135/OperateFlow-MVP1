/**
 * Idempotent demo delivery resource directory + relative baseline workload.
 */
import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { ensureDemoDeliveryResources } from '../src/modules/delivery/demo-resources.js'

async function run() {
  loadEnv()
  const prisma = createPrismaClient()
  try {
    const result = await ensureDemoDeliveryResources(prisma)
    console.log(
      `Demo delivery resources ready (${result.resourcesUpserted} upserted, ${result.baselinesRefreshed} baselines refreshed)`,
    )
  } finally {
    await prisma.$disconnect()
  }
}

void run()
