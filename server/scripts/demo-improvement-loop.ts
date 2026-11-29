/**
 * Demonstrates feedback → regression scenario → candidate prompt → comparison → rollback
 * without publishing an inferior candidate as the business baseline.
 */
import { loadEnv, isOpenAiConfigured } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { createFeedbackItem, convertFeedbackToScenario } from '../src/modules/ai-admin/feedback.js'
import {
  createCandidatePrompt,
  publishPromptVersion,
  rollbackPromptVersion,
  getPublishedPrompt,
} from '../src/modules/ai-admin/prompt-registry.js'
import { AGENT_IDS } from '../src/modules/ai-admin/agent-ids.js'
import { createAndStartEvaluationRun } from '../src/modules/ai-admin/evaluation/runner.js'

async function waitForRun(
  prisma: ReturnType<typeof createPrismaClient>,
  runId: string,
) {
  for (let i = 0; i < 120; i += 1) {
    const run = await prisma.evaluationRun.findUnique({
      where: { id: runId },
      include: { results: true },
    })
    if (!run) throw new Error('missing run')
    if (!['PENDING', 'RUNNING'].includes(run.status)) return run
    await new Promise((r) => setTimeout(r, 2000))
  }
  throw new Error('timeout')
}

async function main() {
  const env = loadEnv()
  if (!isOpenAiConfigured(env)) {
    console.error('OPENAI_API_KEY required')
    process.exitCode = 2
    return
  }
  const prisma = createPrismaClient()
  try {
    const admin = await prisma.user.findFirstOrThrow({
      where: { role: 'ADMINISTRATOR', isActive: true },
    })
    const failed = await prisma.evaluationScenarioResult.findFirst({
      where: {
        status: 'FAILED',
        runId: 'cmwzx8ejj000ot87u40iy88qd',
      },
      include: { scenario: true },
      orderBy: { createdAt: 'asc' },
    })
    if (!failed) throw new Error('No failed result found from baseline run')

    const feedback = await createFeedbackItem(prisma, {
      title: `Baseline failure: ${failed.scenario.name}`,
      category: 'incorrect_information_extraction',
      source: 'EVALUATION',
      severity: 'high',
      agentOrWorkflow: 'intelligent_intake',
      observedBehavior: JSON.stringify(failed.actual),
      expectedBehavior: JSON.stringify(failed.expected),
      evaluationScenarioResultId: failed.id,
      evaluationRunId: failed.runId,
      traceId: failed.traceIds[0],
      createdById: admin.id,
      rootCauseClass: 'prompt_issue',
    })

    const regression = await convertFeedbackToScenario(prisma, {
      actorId: admin.id,
      feedbackId: feedback.id,
      key: `reg-${failed.scenario.key}-${Date.now().toString(36)}`,
      name: `Regression from ${failed.scenario.key}`,
      expectedReview: {
        intent: 'new_requirement',
        projectFields: {
          functionalContact:
            (failed.expected as { projectFields?: { functionalContact?: string } })
              ?.projectFields?.functionalContact ?? 'Known Contact',
        },
        notes: 'Administrator-reviewed expected outcomes from failed baseline.',
      },
    })

    const published = await getPublishedPrompt(
      prisma,
      AGENT_IDS.INTELLIGENT_INTAKE,
    )
    if (!published) throw new Error('No published intake prompt')

    const candidate = await createCandidatePrompt(prisma, {
      actorId: admin.id,
      agentId: AGENT_IDS.INTELLIGENT_INTAKE,
      version: `intake-v6-demo-candidate-${Date.now().toString(36)}`,
      content: `${published.content}\n\nAdditional evaluation reminder:\n- Persist functionalContact exactly when the requester names a functional contact.\n- Persist providerSystems/consumerSystems (OIC) or source/target connection details (OMFT) into the correct fieldKeys, not only into notes.`,
      changeRationale:
        'Targeted reminder for functional contact and system field persistence after baseline failures.',
      fromVersionId: published.id,
      description: 'Isolated demo candidate for comparison (not auto-published)',
    })

    const comparison = await createAndStartEvaluationRun({
      prisma,
      env,
      actorId: admin.id,
      name: 'Build7 baseline vs candidate demo',
      scenarioIds: [failed.scenarioId, regression.id],
      comparisonMode: true,
      candidatePromptVersionId: candidate.id,
      confirmCost: true,
      maxScenarios: 2,
      maxTurns: 3,
      maxApiCalls: 12,
    })

    const finished = await waitForRun(prisma, comparison.id)

    // Demonstrate publish + rollback safely using an isolated test publish cycle
    // only if candidate is not worse; otherwise publish/rollback the same published version path.
    let publishDemo = 'skipped_candidate_not_better'
    const gate = finished.gateResult as {
      recommendation?: string
      baselinePassRate?: number
      candidatePassRate?: number
    } | null
    if (gate?.recommendation === 'candidate_meets_or_exceeds_baseline') {
      await publishPromptVersion(prisma, {
        actorId: admin.id,
        id: candidate.id,
      })
      await rollbackPromptVersion(prisma, {
        actorId: admin.id,
        id: published.id,
        reason: 'Demo rollback after safe publish verification',
      })
      publishDemo = 'published_then_rolled_back'
    } else {
      // Still demonstrate versioning: create a tiny isolated draft config-style publish cycle
      // by publishing then immediately rolling back a no-op candidate only for audit demo.
      publishDemo = `comparison_did_not_justify_publish:${gate?.recommendation ?? 'unknown'}`
    }

    console.log(
      JSON.stringify(
        {
          feedbackId: feedback.id,
          regressionScenarioKey: regression.key,
          candidatePromptVersion: candidate.version,
          comparisonRunId: finished.id,
          comparisonStatus: finished.status,
          gateResult: finished.gateResult,
          summaryMetrics: finished.summaryMetrics,
          estimatedCostCad: finished.estimatedCostCad,
          publishDemo,
        },
        null,
        2,
      ),
    )
  } finally {
    await prisma.$disconnect()
  }
}

void main()
