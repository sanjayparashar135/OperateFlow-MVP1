import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { AGENT_IDS } from '../src/modules/ai-admin/agent-ids.js'
import { getPublishedPrompt } from '../src/modules/ai-admin/prompt-registry.js'

async function main() {
  loadEnv()
  const prisma = createPrismaClient()
  try {
    const published = await getPublishedPrompt(
      prisma,
      AGENT_IDS.INTELLIGENT_INTAKE,
    )
    console.log({
      version: published?.version,
      status: published?.status,
    })
  } finally {
    await prisma.$disconnect()
  }
}

void main()
