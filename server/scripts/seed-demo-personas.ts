/**
 * Idempotent Demo Mode persona bootstrap.
 * Creates database-backed users for AUTH_MODE=demo without password env vars.
 * Does not seed fictional requests, tickets, or estimates.
 */
import { randomBytes } from 'node:crypto'
import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { ensurePublishedPromptAndConfigRegistry } from '../src/modules/ai-admin/bootstrap.js'
import { ensureEvaluationScenarioDataset } from '../src/modules/ai-admin/evaluation/dataset.js'
import { DEMO_PERSONAS } from '../src/modules/auth/demo-personas.js'
import { hashPassword } from '../src/modules/auth/password.js'
import { ensurePublishedTemplate } from '../src/modules/intake/template-service.js'

async function run() {
  loadEnv()
  const prisma = createPrismaClient()

  try {
    const template = await ensurePublishedTemplate(prisma)
    console.log(
      `Template ready: ${template.key} v${template.version} (${template.fields.length} fields)`,
    )

    for (const persona of DEMO_PERSONAS) {
      const existing = await prisma.user.findUnique({
        where: { email: persona.email },
      })

      if (existing) {
        const user = await prisma.user.update({
          where: { email: persona.email },
          data: {
            name: persona.name,
            role: persona.role,
            isActive: true,
            canAccessObservability: persona.canAccessObservability,
          },
        })
        console.log(`Updated persona ${user.email} (${user.role})`)
        continue
      }

      // Unusable random password hash — Demo Mode uses persona selection only.
      const passwordHash = await hashPassword(
        randomBytes(32).toString('base64url'),
      )
      const user = await prisma.user.create({
        data: {
          email: persona.email,
          name: persona.name,
          role: persona.role,
          passwordHash,
          isActive: true,
          canAccessObservability: persona.canAccessObservability,
        },
      })
      console.log(`Created persona ${user.email} (${user.role})`)
    }

    const registry = await ensurePublishedPromptAndConfigRegistry(prisma)
    console.log(
      `Prompt/config registry ready (${registry.prompts} prompts, ${registry.configs} configs)`,
    )

    const scenarios = await ensureEvaluationScenarioDataset(prisma)
    console.log(`Evaluation scenarios ready (${scenarios} scenarios)`)

    const { ensureDemoDeliveryResources } = await import(
      '../src/modules/delivery/demo-resources.js'
    )
    const resources = await ensureDemoDeliveryResources(prisma)
    console.log(
      `Demo delivery resources ready (${resources.resourcesUpserted} upserted, ${resources.baselinesRefreshed} baselines)`,
    )

    console.log('Demo personas ready')
    console.log(
      'OperateFlow Administrator holds Administration, Observability, and AI improvement permissions.',
    )
  } finally {
    await prisma.$disconnect()
  }
}

void run()
