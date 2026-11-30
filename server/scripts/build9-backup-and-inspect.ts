/**
 * Build 9: safe local backup + inspect historical estimation eligibility.
 * Does not modify business records.
 */
import { createLocalDatabaseBackup } from '../src/modules/demo-data/service.js'
import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'
import {
  calculateHistoricalEstimation,
  calculateHistoricalStatistics,
  retrieveHistoricalEstimates,
} from '../src/modules/estimation/historical.js'

async function main() {
  const env = loadEnv()
  const backupPath = createLocalDatabaseBackup(env.DATABASE_URL)
  console.log('BACKUP_OK', backupPath)

  const prisma = createPrismaClient(env.DATABASE_URL)
  try {
    const requests = await prisma.intakeRequest.findMany({
      where: { status: { not: 'DRAFT' }, isEvaluation: false },
      include: {
        flows: {
          include: {
            assessment: true,
            jiraRecord: true,
          },
          orderBy: { sortOrder: 'asc' },
        },
        jiraRecords: true,
      },
      orderBy: { submittedAt: 'asc' },
    })

    console.log('\n=== SUBMITTED REQUESTS ===')
    for (const req of requests) {
      const title =
        (req.projectValues as Record<string, unknown>)?.projectName ?? '(no title)'
      console.log(
        `${req.publicId} status=${req.status} isEval=${req.isEvaluation} title=${JSON.stringify(title)} totalHours=${req.totalEstimatedHours}`,
      )
      for (const flow of req.flows) {
        const a = flow.assessment
        console.log(
          `  flow=${flow.flowKey} platform=${flow.platform} type=${flow.requestType} assessStatus=${flow.assessmentStatus} jira=${flow.jiraRecord?.issueKey ?? 'none'}`,
        )
        if (a) {
          console.log(
            `    assessment status=${a.status} total=${a.totalHours} finalizedAt=${a.finalizedAt?.toISOString() ?? 'n/a'} hours=[d:${a.discoveryHours},dev:${a.developmentHours},sit:${a.sitHours},uat:${a.uatHours},prod:${a.productionHours}]`,
          )
        }
        if (flow.jiraRecord) {
          console.log(
            `    jira hours=${flow.jiraRecord.estimatedEffortHours} breakdown=${JSON.stringify(flow.jiraRecord.estimationBreakdown)}`,
          )
        }
      }
    }

    const categories = [
      { platform: 'OIC' as const, requestType: 'NEW' as const },
      { platform: 'OIC' as const, requestType: 'ENHANCEMENT' as const },
      { platform: 'OMFT' as const, requestType: 'NEW' as const },
      { platform: 'OMFT' as const, requestType: 'ENHANCEMENT' as const },
    ]

    console.log('\n=== ELIGIBILITY BY CATEGORY ===')
    for (const cat of categories) {
      const records = await retrieveHistoricalEstimates(prisma, {
        platform: cat.platform,
        requestType: cat.requestType,
        limit: 10,
      })
      const stats = calculateHistoricalStatistics(records)
      console.log(
        `${cat.platform}+${cat.requestType}: count=${records.length} avg=${stats.averageTotal} min=${stats.minTotal} max=${stats.maxTotal}`,
      )
      for (const r of records) {
        console.log(
          `  ${r.issueKey} total=${r.estimatedEffortHours} finalizedAt=${r.finalizedAt?.toISOString() ?? 'n/a'} title=${r.summary}`,
        )
      }
      const full = await calculateHistoricalEstimation(prisma, cat)
      console.log(`  available=${full.available} message=${full.message}`)
    }

    const allFinalized = await prisma.flowAssessment.findMany({
      where: { status: 'FINALIZED' },
      include: {
        flow: true,
        jiraRecord: true,
        request: { select: { isEvaluation: true, publicId: true } },
      },
    })
    console.log('\n=== ALL FINALIZED ASSESSMENTS ===')
    for (const a of allFinalized) {
      const reasons: string[] = []
      if (a.request.isEvaluation) reasons.push('isEvaluation')
      if (!a.jiraRecord) reasons.push('noJira')
      if (a.jiraRecord && a.jiraRecord.estimatedEffortHours == null) {
        reasons.push('nullJiraHours')
      }
      if (!a.finalizedAt) reasons.push('missingFinalizedAt')
      if (
        a.discoveryHours == null ||
        a.developmentHours == null ||
        a.sitHours == null ||
        a.uatHours == null ||
        a.productionHours == null
      ) {
        reasons.push('incompletePhaseHours')
      }
      console.log(
        `${a.jiraRecord?.issueKey ?? 'no-jira'} ${a.request.publicId} ${a.flow.platform}/${a.flow.requestType} total=${a.totalHours} excluded=${reasons.length ? reasons.join(',') : 'eligible'}`,
      )
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
