/**
 * Bounded Build 7 live evaluation against published configuration.
 * Requires OPENAI_API_KEY. Uses fictional scenarios only.
 *
 * Usage: npm run ai:admin-live-eval -w server
 */
import { loadEnv, isOpenAiConfigured } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { createAndStartEvaluationRun } from '../src/modules/ai-admin/evaluation/runner.js'
import { ensurePublishedPromptAndConfigRegistry } from '../src/modules/ai-admin/bootstrap.js'
import { ensureEvaluationScenarioDataset } from '../src/modules/ai-admin/evaluation/dataset.js'
import { setDebugCaptureSettings } from '../src/modules/ai-admin/settings.js'

const PRIORITY_KEYS = [
  'general-greeting',
  'asset-maximo-erp',
  'workday-hcm-employee-sync',
  'oic-enhancement',
  'omft-new-transfer',
  'multiple-flows-one-project',
  'user-correction',
  'acceptance-criteria-completion',
]

async function waitForRun(
  prisma: ReturnType<typeof createPrismaClient>,
  runId: string,
) {
  for (let i = 0; i < 180; i += 1) {
    const run = await prisma.evaluationRun.findUnique({
      where: { id: runId },
      include: { results: true },
    })
    if (!run) throw new Error('Run disappeared')
    if (!['PENDING', 'RUNNING'].includes(run.status)) return run
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  throw new Error('Timed out waiting for evaluation run')
}

async function main() {
  const env = loadEnv()
  if (!isOpenAiConfigured(env)) {
    console.error('OPENAI_API_KEY is not configured. Live evaluation skipped.')
    process.exitCode = 2
    return
  }

  const prisma = createPrismaClient()
  try {
    await ensurePublishedPromptAndConfigRegistry(prisma, env)
    await ensureEvaluationScenarioDataset(prisma)

    const admin = await prisma.user.findFirst({
      where: { role: 'ADMINISTRATOR', isActive: true },
    })
    if (!admin) {
      throw new Error('No administrator user found. Run seed:demo-personas.')
    }

    await setDebugCaptureSettings(prisma, {
      actorId: admin.id,
      mode: 'enabled',
      retentionDays: 14,
    })

    const scenarios = await prisma.evaluationScenario.findMany({
      where: { key: { in: PRIORITY_KEYS }, enabled: true },
    })
    console.log(
      `Starting bounded live evaluation with ${scenarios.length} scenarios…`,
    )

    const run = await createAndStartEvaluationRun({
      prisma,
      env,
      actorId: admin.id,
      name: `Build7 live baseline ${new Date().toISOString()}`,
      scenarioIds: scenarios.map((s) => s.id),
      includeHeldOut: true,
      confirmCost: true,
      maxScenarios: scenarios.length,
      maxTurns: 4,
      maxApiCalls: 30,
    })

    const finished = await waitForRun(prisma, run.id)
    console.log(JSON.stringify({
      runId: finished.id,
      status: finished.status,
      summaryMetrics: finished.summaryMetrics,
      estimatedCostCad: finished.estimatedCostCad,
      results: finished.results.map((r) => ({
        scenarioId: r.scenarioId,
        arm: r.arm,
        status: r.status,
        failedAssertions: r.failedAssertions,
        latencyMs: r.latencyMs,
        estimatedCostCad: r.estimatedCostCad,
        traceIds: r.traceIds,
      })),
    }, null, 2))
  } finally {
    await prisma.$disconnect()
  }
}

void main()
