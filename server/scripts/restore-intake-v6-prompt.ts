import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { AGENT_IDS } from '../src/modules/ai-admin/agent-ids.js'
import { rollbackPromptVersion } from '../src/modules/ai-admin/prompt-registry.js'
import { PROMPT_VERSION } from '../src/modules/ai/prompts/versions.js'

async function main() {
  loadEnv()
  const prisma = createPrismaClient()
  try {
    const admin = await prisma.user.findFirst({
      where: { role: 'ADMINISTRATOR', isActive: true },
    })
    const target = await prisma.aiPromptVersion.findUnique({
      where: {
        agentId_version: {
          agentId: AGENT_IDS.INTELLIGENT_INTAKE,
          version: PROMPT_VERSION,
        },
      },
    })
    if (!target) throw new Error(`Missing ${PROMPT_VERSION}`)
    if (!admin) throw new Error('Missing administrator')
    const restored = await rollbackPromptVersion(prisma, {
      actorId: admin.id,
      id: target.id,
      reason: 'Restore bootstrap intake-v6 as published baseline after test cleanup',
    })
    console.log({ version: restored.version, status: restored.status })
  } finally {
    await prisma.$disconnect()
  }
}

void main()
