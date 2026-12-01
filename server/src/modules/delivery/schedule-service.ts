import type { IntegrationPlatform } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  enumerateWorkingDays,
  formatDateOnly,
  isWorkingDay,
  toDateOnly,
} from './working-calendar.js'

export async function getDeliverySchedule(
  prisma: PrismaClient,
  input: {
    from: string
    to: string
    technology?: IntegrationPlatform | null
    resourceId?: string | null
  },
) {
  const from = toDateOnly(input.from)
  const to = toDateOnly(input.to)
  if (to.getTime() < from.getTime()) {
    throw Object.assign(new Error('to must be on/after from'), {
      statusCode: 400,
    })
  }

  const resources = await prisma.deliveryResource.findMany({
    where: {
      isActive: true,
      ...(input.resourceId ? { id: input.resourceId } : {}),
      ...(input.technology
        ? { skills: { some: { technology: input.technology } } }
        : {}),
    },
    include: {
      skills: true,
      allocations: {
        where: {
          startDate: { lte: to },
          endDate: { gte: from },
        },
        orderBy: { startDate: 'asc' },
      },
      unavailability: {
        where: {
          startDate: { lte: to },
          endDate: { gte: from },
        },
        orderBy: { startDate: 'asc' },
      },
      user: { select: { id: true, email: true, name: true } },
    },
    orderBy: { displayName: 'asc' },
  })

  const workingDays = enumerateWorkingDays(from, to).map(formatDateOnly)

  return {
    from: formatDateOnly(from),
    to: formatDateOnly(to),
    workingDays,
    resources: resources.map((resource) => {
      const bars: Array<{
        id: string
        kind:
          | 'BASELINE_WORKLOAD'
          | 'DELIVERY_ASSIGNMENT'
          | 'PLANNED_LEAVE'
          | 'UNAVAILABILITY'
        title: string
        startDate: string
        endDate: string
        isBaseline: boolean
        isDemoResetEligible: boolean
        technology: IntegrationPlatform | null
        requestId: string | null
        flowId: string | null
        allocatedHours: number | null
      }> = []

      for (const alloc of resource.allocations) {
        bars.push({
          id: alloc.id,
          kind: alloc.kind,
          title: alloc.title,
          startDate: formatDateOnly(alloc.startDate),
          endDate: formatDateOnly(alloc.endDate),
          isBaseline: alloc.isDemoBaseline,
          isDemoResetEligible: alloc.isDemoResetEligible,
          technology: alloc.technology,
          requestId: alloc.requestId,
          flowId: alloc.flowId,
          allocatedHours: alloc.allocatedHours,
        })
      }

      for (const leave of resource.unavailability) {
        bars.push({
          id: leave.id,
          kind: 'UNAVAILABILITY',
          title: leave.reason,
          startDate: formatDateOnly(leave.startDate),
          endDate: formatDateOnly(leave.endDate),
          isBaseline: leave.isDemoBaseline,
          isDemoResetEligible: false,
          technology: null,
          requestId: null,
          flowId: null,
          allocatedHours: null,
        })
      }

      bars.sort((a, b) => a.startDate.localeCompare(b.startDate))

      // Availability gaps: working days in range not covered by any bar.
      const covered = new Set<string>()
      for (const bar of bars) {
        for (const day of enumerateWorkingDays(bar.startDate, bar.endDate)) {
          const key = formatDateOnly(day)
          if (key >= formatDateOnly(from) && key <= formatDateOnly(to)) {
            covered.add(key)
          }
        }
      }
      const availabilityGaps: Array<{ startDate: string; endDate: string }> = []
      let gapStart: string | null = null
      let prev: string | null = null
      for (const day of workingDays) {
        if (!covered.has(day)) {
          if (!gapStart) gapStart = day
          prev = day
        } else if (gapStart && prev) {
          availabilityGaps.push({ startDate: gapStart, endDate: prev })
          gapStart = null
          prev = null
        }
      }
      if (gapStart && prev) {
        availabilityGaps.push({ startDate: gapStart, endDate: prev })
      }

      return {
        id: resource.id,
        displayName: resource.displayName,
        dailyCapacityHours: resource.dailyCapacityHours,
        skills: resource.skills.map((s) => ({
          technology: s.technology,
          proficiency: s.proficiency,
        })),
        user: resource.user,
        bars,
        /** True availability windows (not a hardcoded flag). */
        availabilityGaps,
      }
    }),
  }
}

/** Exported for tests — weekends never appear in availability gaps. */
export function isScheduleWorkingDay(date: string): boolean {
  return isWorkingDay(date)
}
