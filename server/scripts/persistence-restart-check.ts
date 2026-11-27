/**
 * Validates SchemaProbe persistence across a PostgreSQL container restart.
 * Steps: create → docker compose restart postgres → read → delete.
 * Requires Docker Compose and an already-migrated database.
 */
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createPrismaClient } from '../src/db/prisma.js'

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
)

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForDatabase(
  prisma: ReturnType<typeof createPrismaClient>,
  attempts = 30,
) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      await prisma.$queryRaw`SELECT 1`
      return
    } catch {
      await sleep(1000)
    }
  }
  throw new Error('Database did not become ready after container restart')
}

async function run() {
  const prisma = createPrismaClient()
  const probeKey = `restart-check-${randomUUID()}`
  let probeId: string | undefined

  try {
    console.log('SchemaProbe restart persistence check starting…')

    const created = await prisma.schemaProbe.create({
      data: { key: probeKey, value: 'before-restart' },
    })
    probeId = created.id
    console.log(`CREATE ok — id=${created.id}`)

    await prisma.$disconnect()

    console.log('Restarting postgres container…')
    execSync('docker compose restart postgres', {
      cwd: rootDir,
      stdio: 'inherit',
    })

    const prismaAfter = createPrismaClient()
    try {
      await waitForDatabase(prismaAfter)
      const retrieved = await prismaAfter.schemaProbe.findUniqueOrThrow({
        where: { id: created.id },
      })
      if (
        retrieved.key !== probeKey ||
        retrieved.value !== 'before-restart'
      ) {
        throw new Error('Record mismatch after container restart')
      }
      console.log('READ after restart ok')

      await prismaAfter.schemaProbe.delete({ where: { id: created.id } })
      probeId = undefined
      console.log('DELETE ok')
      console.log('SchemaProbe restart persistence check PASSED')
    } finally {
      if (probeId) {
        await prismaAfter.schemaProbe
          .delete({ where: { id: probeId } })
          .catch(() => undefined)
      }
      await prismaAfter.$disconnect()
    }
  } catch (error) {
    console.error(
      'SchemaProbe restart persistence check FAILED:',
      error instanceof Error ? error.message : error,
    )
    process.exitCode = 1
    await prisma.$disconnect().catch(() => undefined)
  }
}

void run()
