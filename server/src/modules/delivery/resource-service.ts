import type {
  IntegrationPlatform,
  Prisma,
  SkillProficiency,
} from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  findEarliestFeasibleSchedule,
  DEFAULT_DAILY_CAPACITY_HOURS,
} from './scheduling.js'
import {
  businessToday,
  formatDateOnly,
  toDateOnly,
} from './working-calendar.js'

type Db = PrismaClient | Prisma.TransactionClient

function blockedForResource(
  allocations: Array<{ startDate: Date; endDate: Date }>,
  unavailability: Array<{ startDate: Date; endDate: Date }>,
) {
  return [
    ...allocations.map((a) => ({
      startDate: toDateOnly(a.startDate),
      endDate: toDateOnly(a.endDate),
    })),
    ...unavailability.map((u) => ({
      startDate: toDateOnly(u.startDate),
      endDate: toDateOnly(u.endDate),
    })),
  ]
}

export async function listResources(
  prisma: PrismaClient,
  input?: { q?: string },
) {
  const q = input?.q?.trim()
  const resources = await prisma.deliveryResource.findMany({
    where: q
      ? {
          OR: [
            { displayName: { contains: q, mode: 'insensitive' } },
            { user: { email: { contains: q, mode: 'insensitive' } } },
            { user: { name: { contains: q, mode: 'insensitive' } } },
          ],
        }
      : undefined,
    include: {
      skills: { orderBy: { technology: 'asc' } },
      unavailability: { orderBy: { startDate: 'asc' } },
      allocations: {
        orderBy: { startDate: 'asc' },
        include: {
          request: { select: { id: true, publicId: true } },
          flow: { select: { id: true, flowKey: true, name: true } },
        },
      },
      user: { select: { id: true, email: true, name: true, role: true } },
    },
    orderBy: { displayName: 'asc' },
  })

  const today = businessToday()

  return resources.map((resource) => {
    const blocked = blockedForResource(
      resource.allocations,
      resource.unavailability,
    )
    const next = findEarliestFeasibleSchedule({
      effortHours: resource.dailyCapacityHours || DEFAULT_DAILY_CAPACITY_HOURS,
      dailyCapacityHours: resource.dailyCapacityHours,
      earliestStart: today,
      blockedRanges: blocked,
    })

    const currentAssignments = resource.allocations
      .filter((a) => a.kind === 'DELIVERY_ASSIGNMENT')
      .filter((a) => toDateOnly(a.endDate).getTime() >= today.getTime())
      .map((a) => ({
        id: a.id,
        title: a.title,
        startDate: formatDateOnly(a.startDate),
        endDate: formatDateOnly(a.endDate),
        requestId: a.requestId,
        publicId: a.request?.publicId ?? null,
        flowId: a.flowId,
        flowKey: a.flow?.flowKey ?? null,
        flowName: a.flow?.name ?? null,
      }))

    const occupiedToday = isDateBlockedToday(today, blocked)
    const availableNow = resource.isActive && !occupiedToday

    return {
      id: resource.id,
      userId: resource.userId,
      displayName: resource.displayName,
      isActive: resource.isActive,
      dailyCapacityHours: resource.dailyCapacityHours,
      demoKey: resource.demoKey,
      skills: resource.skills.map((s) => ({
        technology: s.technology,
        proficiency: s.proficiency,
      })),
      unavailability: resource.unavailability.map((u) => ({
        id: u.id,
        startDate: formatDateOnly(u.startDate),
        endDate: formatDateOnly(u.endDate),
        reason: u.reason,
        isDemoBaseline: u.isDemoBaseline,
      })),
      availableNow,
      nextAvailableDate: next ? formatDateOnly(next.startDate) : null,
      currentAssignments,
      user: resource.user,
    }
  })
}

function isDateBlockedToday(
  today: Date,
  blocked: Array<{ startDate: Date; endDate: Date }>,
): boolean {
  const t = today.getTime()
  return blocked.some(
    (range) =>
      toDateOnly(range.startDate).getTime() <= t &&
      toDateOnly(range.endDate).getTime() >= t,
  )
}

export async function getResource(prisma: PrismaClient, id: string) {
  const listed = await listResources(prisma)
  const resource = listed.find((item) => item.id === id)
  if (!resource) {
    throw Object.assign(new Error('Resource not found'), { statusCode: 404 })
  }
  return resource
}

export async function updateResource(
  prisma: PrismaClient,
  input: {
    id: string
    displayName?: string
    isActive?: boolean
    dailyCapacityHours?: number
    skills?: Array<{
      technology: IntegrationPlatform
      proficiency: SkillProficiency
    }>
    unavailability?: Array<{
      startDate: string
      endDate: string
      reason: string
      isDemoBaseline?: boolean
    }>
  },
) {
  const existing = await prisma.deliveryResource.findUnique({
    where: { id: input.id },
  })
  if (!existing) {
    throw Object.assign(new Error('Resource not found'), { statusCode: 404 })
  }

  if (
    input.dailyCapacityHours != null &&
    (input.dailyCapacityHours <= 0 || input.dailyCapacityHours > 24)
  ) {
    throw Object.assign(new Error('dailyCapacityHours must be between 0 and 24'), {
      statusCode: 400,
    })
  }

  return prisma.$transaction(async (tx) => {
    await tx.deliveryResource.update({
      where: { id: input.id },
      data: {
        ...(input.displayName != null
          ? { displayName: input.displayName.trim() }
          : {}),
        ...(input.isActive != null ? { isActive: input.isActive } : {}),
        ...(input.dailyCapacityHours != null
          ? { dailyCapacityHours: input.dailyCapacityHours }
          : {}),
      },
    })

    if (input.skills) {
      await tx.deliveryResourceSkill.deleteMany({
        where: { resourceId: input.id },
      })
      if (input.skills.length) {
        await tx.deliveryResourceSkill.createMany({
          data: input.skills.map((skill) => ({
            resourceId: input.id,
            technology: skill.technology,
            proficiency: skill.proficiency,
          })),
        })
      }
    }

    if (input.unavailability) {
      // Replace non-baseline rows; preserve demo baseline leave unless explicitly included.
      await tx.resourceUnavailability.deleteMany({
        where: { resourceId: input.id, isDemoBaseline: false },
      })
      for (const row of input.unavailability) {
        const startDate = toDateOnly(row.startDate)
        const endDate = toDateOnly(row.endDate)
        if (endDate.getTime() < startDate.getTime()) {
          throw Object.assign(
            new Error('unavailability endDate must be on/after startDate'),
            { statusCode: 400 },
          )
        }
        if (row.isDemoBaseline) {
          // Skip creating baseline via API — baseline is seed-managed.
          continue
        }
        await tx.resourceUnavailability.create({
          data: {
            resourceId: input.id,
            startDate,
            endDate,
            reason: row.reason.trim() || 'Unavailable',
            isDemoBaseline: false,
          },
        })
      }
    }

    return getResource(tx as PrismaClient, input.id)
  })
}

/** Derive next available date for a resource (test/helper). */
export async function deriveNextAvailableDate(
  prisma: Db,
  resourceId: string,
  effortHours = DEFAULT_DAILY_CAPACITY_HOURS,
) {
  const resource = await prisma.deliveryResource.findUniqueOrThrow({
    where: { id: resourceId },
    include: {
      allocations: true,
      unavailability: true,
    },
  })
  const schedule = findEarliestFeasibleSchedule({
    effortHours,
    dailyCapacityHours: resource.dailyCapacityHours,
    earliestStart: businessToday(),
    blockedRanges: blockedForResource(
      resource.allocations,
      resource.unavailability,
    ),
  })
  return schedule ? formatDateOnly(schedule.startDate) : null
}
