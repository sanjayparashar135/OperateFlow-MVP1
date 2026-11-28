import { createPrismaClient } from '../src/db/prisma.js'

const prisma = createPrismaClient(process.env.DATABASE_URL!)

const drafts = await prisma.intakeRequest.findMany({
  where: { status: 'DRAFT' },
  select: {
    id: true,
    publicId: true,
    status: true,
    projectValues: true,
    createdAt: true,
    requester: { select: { email: true, name: true } },
    _count: { select: { flows: true } },
  },
  orderBy: { createdAt: 'asc' },
})

const submitted = await prisma.intakeRequest.findMany({
  where: { status: { not: 'DRAFT' } },
  select: { id: true, publicId: true, status: true },
})

console.log(
  JSON.stringify(
    {
      draftCount: drafts.length,
      drafts: drafts.map((d) => ({
        id: d.id,
        publicId: d.publicId,
        email: d.requester.email,
        flows: d._count.flows,
        project:
          d.projectValues &&
          typeof d.projectValues === 'object' &&
          !Array.isArray(d.projectValues)
            ? ((d.projectValues as Record<string, unknown>).projectName ?? null)
            : null,
        createdAt: d.createdAt,
      })),
      submittedCount: submitted.length,
      submitted,
    },
    null,
    2,
  ),
)

await prisma.$disconnect()
