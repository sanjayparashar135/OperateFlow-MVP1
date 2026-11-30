import { loadEnv } from '../src/config/env.js'
import { createPrismaClient } from '../src/db/prisma.js'

async function main() {
  const env = loadEnv()
  const prisma = createPrismaClient(env.DATABASE_URL)
  try {
    const jiras = await prisma.jiraStg.findMany({
      where: { request: { isEvaluation: false } },
      select: {
        issueKey: true,
        estimatedEffortHours: true,
        platform: true,
        requestType: true,
      },
      orderBy: { issueKey: 'asc' },
    })
    console.log('jira', jiras)
    const prompts = await prisma.aiPromptVersion.findMany({
      where: {
        agentId: { in: ['request_assessment', 'estimation_analysis'] },
      },
      select: { agentId: true, version: true, status: true },
    })
    console.log('prompts', prompts)
    const pending = await prisma.intakeFlow.findFirst({
      where: {
        jiraRecord: { issueKey: 'JIRA-1017' },
      },
      select: {
        indicativeEstimationSnapshot: true,
        assessmentStatus: true,
        request: { select: { publicId: true, id: true } },
      },
    })
    console.log(
      'pending',
      pending?.request.publicId,
      pending?.assessmentStatus,
      Boolean(pending?.indicativeEstimationSnapshot),
    )
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
