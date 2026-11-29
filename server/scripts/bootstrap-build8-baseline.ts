import { createPrismaClient } from '../src/db/prisma.js'
import { PROMPT_VERSION } from '../src/modules/ai/prompts/versions.js'
import { ensurePublishedPrompts } from '../src/modules/ai-admin/prompt-registry.js'
import { ensureEvaluationScenarioDataset } from '../src/modules/ai-admin/evaluation/dataset.js'
import { ensurePublishedTemplate } from '../src/modules/intake/template-service.js'

async function main() {
  const prisma = createPrismaClient(process.env.DATABASE_URL!)
  const template = await ensurePublishedTemplate(prisma)
  const promptsCreated = await ensurePublishedPrompts(prisma)
  const evalUpserted = await ensureEvaluationScenarioDataset(prisma)
  const prompts = await prisma.aiPromptVersion.findMany({
    where: { version: PROMPT_VERSION, status: 'PUBLISHED' },
    select: { agentId: true, version: true, status: true, publishedAt: true },
  })

  console.log(
    JSON.stringify(
      {
        template: {
          version: template.version,
          name: template.name,
          fieldCount: template.fields.length,
          fieldKeys: template.fields.map((field) => field.fieldKey),
        },
        promptsCreated,
        evalUpserted,
        promptVersion: PROMPT_VERSION,
        publishedPrompts: prompts,
      },
      null,
      2,
    ),
  )

  await prisma.$disconnect()
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
