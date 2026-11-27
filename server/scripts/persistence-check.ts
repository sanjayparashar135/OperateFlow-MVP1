/**
 * Validates SchemaProbe CRUD persistence against PostgreSQL.
 * Creates isolated test records and always cleans them up.
 * Not exposed as a public HTTP API.
 */
import { randomUUID } from 'node:crypto'
import { createPrismaClient } from '../src/db/prisma.js'

async function run() {
  const prisma = createPrismaClient()
  const probeKey = `persistence-check-${randomUUID()}`
  let probeId: string | undefined

  try {
    console.log('SchemaProbe persistence check starting…')

    const created = await prisma.schemaProbe.create({
      data: {
        key: probeKey,
        value: 'created',
      },
    })
    probeId = created.id
    console.log(`CREATE ok — id=${created.id}`)

    const retrieved = await prisma.schemaProbe.findUniqueOrThrow({
      where: { id: created.id },
    })
    if (retrieved.key !== probeKey || retrieved.value !== 'created') {
      throw new Error('READ mismatch after create')
    }
    console.log('READ ok')

    const updated = await prisma.schemaProbe.update({
      where: { id: created.id },
      data: { value: 'updated' },
    })
    if (updated.value !== 'updated') {
      throw new Error('UPDATE mismatch')
    }
    console.log('UPDATE ok')

    const afterUpdate = await prisma.schemaProbe.findUniqueOrThrow({
      where: { id: created.id },
    })
    if (afterUpdate.value !== 'updated') {
      throw new Error('READ after UPDATE mismatch')
    }

    await prisma.schemaProbe.delete({ where: { id: created.id } })
    probeId = undefined
    console.log('DELETE ok')

    const gone = await prisma.schemaProbe.findUnique({
      where: { id: created.id },
    })
    if (gone !== null) {
      throw new Error('Record still present after DELETE')
    }

    console.log('SchemaProbe persistence check PASSED')
  } catch (error) {
    console.error(
      'SchemaProbe persistence check FAILED:',
      error instanceof Error ? error.message : error,
    )
    process.exitCode = 1
  } finally {
    if (probeId) {
      await prisma.schemaProbe
        .delete({ where: { id: probeId } })
        .catch(() => undefined)
    }
    await prisma.$disconnect()
  }
}

void run()
