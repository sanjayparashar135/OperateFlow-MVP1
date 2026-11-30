/**
 * Build 9 live RequestAssessmentAgent validation against isolated evaluation context.
 * Does not create/modify demo business requests.
 */
import { loadEnv, isOpenAiConfigured } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import { createOpenAiClient } from '../src/modules/ai/openai-client.js'
import { startTrace, finishTrace } from '../src/modules/ai/tracing.js'
import {
  runRequestAssessmentAgent,
  validateRequestAssessmentOutput,
  toAssessmentHistoricalContext,
} from '../src/modules/estimation/assessment-agent.js'
import { retrieveHistoricalEstimates } from '../src/modules/estimation/historical.js'
import { ensurePublishedPromptAndConfigRegistry } from '../src/modules/ai-admin/bootstrap.js'

const scenarios = [
  {
    id: 'A',
    title: 'OIC New with historical refs',
    platform: 'OIC' as const,
    requestType: 'NEW' as const,
    useHistory: true,
    businessLogic:
      'Nightly synchronize Maximo asset master data into Oracle ERP, including status and location attributes.',
  },
  {
    id: 'B',
    title: 'OIC Enhancement sparse history',
    platform: 'OIC' as const,
    requestType: 'ENHANCEMENT' as const,
    useHistory: true,
    businessLogic:
      'Add three new attributes to the existing nightly Maximo asset synchronization.',
  },
  {
    id: 'C',
    title: 'OMFT New sparse history',
    platform: 'OMFT' as const,
    requestType: 'NEW' as const,
    useHistory: true,
    businessLogic:
      'Transfer Workday payroll files to Oracle HCM via managed file transfer on a nightly schedule.',
  },
  {
    id: 'D',
    title: 'OMFT Enhancement sparse history',
    platform: 'OMFT' as const,
    requestType: 'ENHANCEMENT' as const,
    useHistory: true,
    businessLogic:
      'Archive the transferred asset file after successful OMFT delivery.',
  },
  {
    id: 'E',
    title: 'No historical records',
    platform: 'OIC' as const,
    requestType: 'NEW' as const,
    useHistory: false,
    businessLogic:
      'Integrate a new custom inventory system with Oracle ERP for daily stock levels.',
  },
  {
    id: 'F',
    title: 'TBD business logic',
    platform: 'OMFT' as const,
    requestType: 'NEW' as const,
    useHistory: false,
    businessLogic: '__UNKNOWN__',
  },
]

async function main() {
  const env = loadEnv()
  if (!isOpenAiConfigured(env)) {
    console.error('OPENAI_API_KEY not configured')
    process.exit(2)
  }
  const prisma = createPrismaClient(env.DATABASE_URL)
  const client = createOpenAiClient(env)
  try {
    await ensurePublishedPromptAndConfigRegistry(prisma, env)
    const actor =
      (await prisma.user.findFirst({
        where: { role: 'SOLUTION_ARCHITECT' },
        select: { id: true },
      })) ??
      (await prisma.user.findFirst({ select: { id: true } }))
    if (!actor) throw new Error('No user available for live validation traces')
    for (const scenario of scenarios) {
      const historical = scenario.useHistory
        ? await retrieveHistoricalEstimates(prisma, {
            platform: scenario.platform,
            requestType: scenario.requestType,
            limit: 3,
          })
        : []
      const trace = await startTrace(prisma, {
        correlationId: `build9-live-${scenario.id}-${Date.now()}`,
        userId: actor.id,
        workflowName: 'request_assessment_live_validation',
        executionType: 'EVALUATION',
        agentName: 'RequestAssessmentAgent',
      })
      try {
        const out = await runRequestAssessmentAgent({
          prisma,
          env,
          client,
          traceId: trace.id,
          currentRequest: {
            requestTitle: scenario.title,
            projectCode: `LIVE-${scenario.id}`,
            expectedGoLiveDate: '2027-09-01',
            expectedBusinessLogic: scenario.businessLogic,
            platform: scenario.platform,
            requestType: scenario.requestType,
          },
          historicalAssessments: toAssessmentHistoricalContext(historical),
          forceDebugCapture: true,
        })
        const validated = validateRequestAssessmentOutput(out.result)
        await finishTrace(prisma, trace.id, {
          status: validated.ok ? 'SUCCEEDED' : 'FAILED',
          usdToCad: env.OPENAI_USD_TO_CAD,
          agentName: 'RequestAssessmentAgent',
          promptVersion: out.promptVersion,
        })
        console.log(`\n=== Scenario ${scenario.id}: ${scenario.title} ===`)
        console.log('historicalRefs:', historical.map((h) => h.issueKey).join(', ') || '(none)')
        console.log('valid:', validated.ok)
        if (!validated.ok) console.log('errors:', validated.errors)
        else {
          console.log('approach:', validated.result.solutionApproach)
          console.log('assumptions:', validated.result.assumptions)
          console.log('dependencies:', validated.result.dependencies)
          console.log('risks:', validated.result.risks)
        }
      } catch (error) {
        await finishTrace(prisma, trace.id, {
          status: 'FAILED',
          usdToCad: env.OPENAI_USD_TO_CAD,
          errorCategory: 'live_validation',
        }).catch(() => undefined)
        console.error(`Scenario ${scenario.id} failed:`, error)
      }
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
