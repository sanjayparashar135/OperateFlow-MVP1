/**
 * Build 8 — scoped transactional demo-data cleanup.
 *
 * Preserves personas, published prompts/templates/configs, evaluation scenario
 * definitions, schema, and credentials. Removes business transactions and AI
 * execution artifacts so the demo starts clean.
 *
 * Safety:
 * - Requires AUTH_MODE=demo
 * - Refuses NODE_ENV=production
 * - Verifies DATABASE_URL targets the local OperateFlow demo database
 * - Creates a local pg_dump backup before deleting
 *
 * Usage (from server/):
 *   npx tsx scripts/clean-demo-data.ts
 *   npx tsx scripts/clean-demo-data.ts --execute
 */
import { createPrismaClient } from '../src/db/prisma.js'
import { loadEnv } from '../src/config/env.js'
import {
  countResetTargets,
  createLocalDatabaseBackup,
  executeDemoReset,
  previewDemoReset,
} from '../src/modules/demo-data/service.js'

function parseArgs(argv: string[]) {
  return {
    execute: argv.includes('--execute'),
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const env = loadEnv()
  const prisma = createPrismaClient(env.DATABASE_URL)

  console.log('=== OperateFlow Build 8 demo-data cleanup ===')
  const preview = await previewDemoReset(prisma, env)
  console.log(`NODE_ENV=${preview.environment.nodeEnv}`)
  console.log(`AUTH_MODE=${preview.environment.authMode}`)
  console.log(
    `Database=${preview.environment.dbName} @ ${preview.environment.host}`,
  )
  console.log(`Mode=${args.execute ? 'EXECUTE' : 'DRY-RUN'}`)

  const before = await countResetTargets(prisma)
  console.log('\nRecords that will be removed:')
  for (const [group, values] of Object.entries(before)) {
    console.log(`  [${group}]`)
    for (const [key, value] of Object.entries(values)) {
      console.log(`    ${key}: ${value}`)
    }
  }

  console.log('\nRecords preserved:')
  for (const [key, value] of Object.entries(preview.preserved)) {
    console.log(`  ${key}: ${value}`)
  }

  if (!args.execute) {
    console.log('\nDry run only. Re-run with --execute after reviewing counts.')
    await prisma.$disconnect()
    return
  }

  // Explicit backup before reset (executeDemoReset also backs up; keep CLI behavior clear).
  const backupPath = createLocalDatabaseBackup(preview.environment.databaseUrl)
  console.log(`\nBackup created: ${backupPath}`)

  const result = await executeDemoReset(prisma, env, null, {
    confirmation: 'RESET DEMO DATA',
    includeAiOperations: true,
    skipBackup: true,
  })

  console.log('\nDeleted counts:')
  for (const [key, value] of Object.entries(result.deleted)) {
    console.log(`  ${key}: ${value}`)
  }
  console.log(`\nBackup retained at: ${result.backupPath}`)
  console.log('Cleanup complete.')

  await prisma.$disconnect()
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
