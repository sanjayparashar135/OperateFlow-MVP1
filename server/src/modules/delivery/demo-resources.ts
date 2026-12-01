import { randomBytes } from 'node:crypto'
import argon2 from 'argon2'
import type { PrismaClient } from '../../db/prisma.js'
import {
  addWorkingDays,
  businessToday,
  formatDateOnly,
  nextWorkingDay,
  toDateOnly,
} from './working-calendar.js'

/** Next working day strictly after `from`. */
function followingWorkingDay(from: Date): Date {
  const next = new Date(toDateOnly(from).getTime() + 24 * 60 * 60 * 1000)
  return nextWorkingDay(next)
}

export const DEMO_RESOURCE_DEFINITIONS = [
  {
    demoKey: 'riley',
    email: 'developer@demo.operateflow.local',
    name: 'David Developer',
    displayName: 'David Developer',
    reuseExistingPersona: true,
    skills: [
      { technology: 'OIC' as const, proficiency: 'ADVANCED' as const },
      { technology: 'OMFT' as const, proficiency: 'ADVANCED' as const },
    ],
    dailyCapacityHours: 6,
    baselineAllocation: null,
    plannedLeave: null,
  },
  {
    demoKey: 'taylor',
    email: 'taylor.dev@demo.operateflow.local',
    name: 'Taylor Reid',
    displayName: 'Taylor Reid',
    reuseExistingPersona: false,
    skills: [{ technology: 'OIC' as const, proficiency: 'ADVANCED' as const }],
    dailyCapacityHours: 6,
    baselineAllocation: {
      title: 'Asset Master Integration',
      technology: 'OIC' as const,
      workingDays: 18,
      offsetWorkingDays: 0,
      hours: 108,
    },
    plannedLeave: null,
  },
  {
    demoKey: 'avery',
    email: 'avery.dev@demo.operateflow.local',
    name: 'Avery Chen',
    displayName: 'Avery Chen',
    reuseExistingPersona: false,
    skills: [
      { technology: 'OIC' as const, proficiency: 'ADVANCED' as const },
      { technology: 'OMFT' as const, proficiency: 'INTERMEDIATE' as const },
    ],
    dailyCapacityHours: 6,
    baselineAllocation: {
      title: 'Supplier Synchronization',
      technology: 'OIC' as const,
      workingDays: 16,
      offsetWorkingDays: 0,
      hours: 96,
    },
    plannedLeave: null,
  },
  {
    demoKey: 'cameron',
    email: 'cameron.dev@demo.operateflow.local',
    name: 'Cameron Walsh',
    displayName: 'Cameron Walsh',
    reuseExistingPersona: false,
    skills: [
      { technology: 'OIC' as const, proficiency: 'INTERMEDIATE' as const },
      { technology: 'OMFT' as const, proficiency: 'ADVANCED' as const },
    ],
    dailyCapacityHours: 6,
    baselineAllocation: {
      title: 'Payroll File Transfer',
      technology: 'OMFT' as const,
      workingDays: 14,
      offsetWorkingDays: 0,
      hours: 84,
    },
    plannedLeave: null,
  },
  {
    demoKey: 'morgan-blake',
    email: 'morgan.dev@demo.operateflow.local',
    name: 'Morgan Blake',
    displayName: 'Morgan Blake',
    reuseExistingPersona: false,
    skills: [{ technology: 'OMFT' as const, proficiency: 'ADVANCED' as const }],
    dailyCapacityHours: 6,
    baselineAllocation: {
      title: 'Treasury File Transfer',
      technology: 'OMFT' as const,
      workingDays: 12,
      offsetWorkingDays: 0,
      hours: 72,
    },
    plannedLeave: null,
  },
  {
    demoKey: 'parker',
    email: 'parker.dev@demo.operateflow.local',
    name: 'Parker Singh',
    displayName: 'Parker Singh',
    reuseExistingPersona: false,
    skills: [
      { technology: 'OIC' as const, proficiency: 'ADVANCED' as const },
      { technology: 'OMFT' as const, proficiency: 'ADVANCED' as const },
    ],
    dailyCapacityHours: 6,
    baselineAllocation: null,
    plannedLeave: {
      reason: 'Planned Leave',
      workingDays: 10,
      offsetWorkingDays: 0,
    },
  },
] as const

async function unusablePasswordHash(): Promise<string> {
  return argon2.hash(randomBytes(32).toString('hex'), {
    type: argon2.argon2id,
  })
}

function allocationWindow(
  today: Date,
  offsetWorkingDays: number,
  workingDays: number,
): { startDate: Date; endDate: Date } {
  let start = today
  for (let i = 0; i < offsetWorkingDays; i += 1) {
    start = followingWorkingDay(start)
  }
  const end = addWorkingDays(start, workingDays)
  return { startDate: start, endDate: end }
}

/**
 * Idempotent demo resource directory + relative baseline workload/leave.
 * Availability is always derived from allocations and unavailability — never hardcoded.
 */
export async function ensureDemoDeliveryResources(
  prisma: PrismaClient,
  options?: { now?: Date },
): Promise<{ resourcesUpserted: number; baselinesRefreshed: number }> {
  const today = businessToday(options?.now ?? new Date())
  let resourcesUpserted = 0
  let baselinesRefreshed = 0

  for (const def of DEMO_RESOURCE_DEFINITIONS) {
    let user = await prisma.user.findUnique({ where: { email: def.email } })
    if (!user) {
      user = await prisma.user.create({
        data: {
          email: def.email,
          name: def.name,
          role: 'DEVELOPER',
          passwordHash: await unusablePasswordHash(),
          isActive: true,
          canAccessObservability: false,
        },
      })
    } else if (!def.reuseExistingPersona) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          name: def.name,
          role: 'DEVELOPER',
          isActive: true,
        },
      })
    } else if (user.name !== def.name) {
      // Keep linked persona display name aligned with the resource definition.
      user = await prisma.user.update({
        where: { id: user.id },
        data: { name: def.name, isActive: true },
      })
    }

    let resource = await prisma.deliveryResource.findFirst({
      where: {
        OR: [{ demoKey: def.demoKey }, { userId: user.id }],
      },
    })

    if (!resource) {
      resource = await prisma.deliveryResource.create({
        data: {
          userId: user.id,
          displayName: def.displayName,
          isActive: true,
          dailyCapacityHours: def.dailyCapacityHours,
          demoKey: def.demoKey,
        },
      })
      resourcesUpserted += 1
    } else {
      resource = await prisma.deliveryResource.update({
        where: { id: resource.id },
        data: {
          userId: user.id,
          displayName: def.displayName,
          isActive: true,
          dailyCapacityHours: def.dailyCapacityHours,
          demoKey: def.demoKey,
        },
      })
      resourcesUpserted += 1
    }

    for (const skill of def.skills) {
      await prisma.deliveryResourceSkill.upsert({
        where: {
          resourceId_technology: {
            resourceId: resource.id,
            technology: skill.technology,
          },
        },
        create: {
          resourceId: resource.id,
          technology: skill.technology,
          proficiency: skill.proficiency,
        },
        update: { proficiency: skill.proficiency },
      })
    }

    // Remove skills not in definition (demo baseline only).
    await prisma.deliveryResourceSkill.deleteMany({
      where: {
        resourceId: resource.id,
        technology: { notIn: def.skills.map((s) => s.technology) },
      },
    })

    if (def.baselineAllocation) {
      const window = allocationWindow(
        today,
        def.baselineAllocation.offsetWorkingDays,
        def.baselineAllocation.workingDays,
      )
      const existing = await prisma.resourceAllocation.findFirst({
        where: {
          resourceId: resource.id,
          isDemoBaseline: true,
          kind: 'BASELINE_WORKLOAD',
          title: def.baselineAllocation.title,
        },
      })
      const data = {
        resourceId: resource.id,
        kind: 'BASELINE_WORKLOAD' as const,
        title: def.baselineAllocation.title,
        startDate: toDateOnly(window.startDate),
        endDate: toDateOnly(window.endDate),
        allocatedHours: def.baselineAllocation.hours,
        technology: def.baselineAllocation.technology,
        isDemoBaseline: true,
        isDemoResetEligible: false,
        notes: `Demo baseline workload (${formatDateOnly(window.startDate)} – ${formatDateOnly(window.endDate)})`,
      }
      if (existing) {
        await prisma.resourceAllocation.update({
          where: { id: existing.id },
          data,
        })
      } else {
        await prisma.resourceAllocation.create({ data })
      }
      baselinesRefreshed += 1
    } else {
      await prisma.resourceAllocation.deleteMany({
        where: {
          resourceId: resource.id,
          isDemoBaseline: true,
          kind: 'BASELINE_WORKLOAD',
        },
      })
    }

    if (def.plannedLeave) {
      const window = allocationWindow(
        today,
        def.plannedLeave.offsetWorkingDays,
        def.plannedLeave.workingDays,
      )
      const existing = await prisma.resourceUnavailability.findFirst({
        where: {
          resourceId: resource.id,
          isDemoBaseline: true,
          reason: def.plannedLeave.reason,
        },
      })
      const data = {
        resourceId: resource.id,
        startDate: toDateOnly(window.startDate),
        endDate: toDateOnly(window.endDate),
        reason: def.plannedLeave.reason,
        isDemoBaseline: true,
      }
      if (existing) {
        await prisma.resourceUnavailability.update({
          where: { id: existing.id },
          data,
        })
      } else {
        await prisma.resourceUnavailability.create({ data })
      }
      baselinesRefreshed += 1
    }
  }

  return { resourcesUpserted, baselinesRefreshed }
}

/** Refresh relative dates on baseline workload/leave without touching business assignments. */
export async function refreshDemoBaselineDates(
  prisma: PrismaClient,
  options?: { now?: Date },
): Promise<number> {
  const result = await ensureDemoDeliveryResources(prisma, options)
  return result.baselinesRefreshed
}
