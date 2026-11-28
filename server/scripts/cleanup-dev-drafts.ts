/**
 * One-shot cleanup of development DRAFT intake requests.
 * Preserves submitted requests, templates, personas, and schema.
 */
import { createPrismaClient } from '../src/db/prisma.js'

const prisma = createPrismaClient(process.env.DATABASE_URL!)

const drafts = await prisma.intakeRequest.findMany({
  where: { status: 'DRAFT' },
  select: {
    id: true,
    publicId: true,
    requester: { select: { email: true } },
  },
  orderBy: { publicId: 'asc' },
})

const submitted = await prisma.intakeRequest.count({
  where: { status: { not: 'DRAFT' } },
})

console.log(`Found ${drafts.length} draft(s); ${submitted} submitted (preserved).`)
for (const draft of drafts) {
  console.log(`  - ${draft.publicId} (${draft.requester.email})`)
}

if (drafts.length === 0) {
  console.log('Nothing to delete.')
  await prisma.$disconnect()
  process.exit(0)
}

const ids = drafts.map((d) => d.id)
const result = await prisma.intakeRequest.deleteMany({
  where: { id: { in: ids }, status: 'DRAFT' },
})

console.log(`Deleted ${result.count} draft request(s). Cascaded flows/conversations.`)
console.log('AI traces retain nullable requestId (SetNull). Submitted records untouched.')

await prisma.$disconnect()
