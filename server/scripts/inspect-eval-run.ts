import { createPrismaClient } from '../src/db/prisma.js'
import { loadEnv } from '../src/config/env.js'

async function main() {
  loadEnv()
  const prisma = createPrismaClient()
  const runId = process.argv[2]
  if (!runId) throw new Error('run id required')
  try {
    const run = await prisma.evaluationRun.findUnique({
      where: { id: runId },
      include: { results: { include: { scenario: true } } },
    })
    for (const r of run?.results ?? []) {
      console.log(
        `${r.scenario.key}\t${r.status}\t${JSON.stringify(r.failedAssertions)}`,
      )
    }
    const workday = run?.results.find(
      (r) => r.scenario.key === 'workday-hcm-employee-sync',
    )
    console.log('--- WORKDAY ACTUAL ---')
    console.log(JSON.stringify(workday?.actual, null, 2))
    console.log('--- WORKDAY TRACES ---')
    console.log(workday?.traceIds)
  } finally {
    await prisma.$disconnect()
  }
}

void main()
