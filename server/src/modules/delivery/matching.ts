import type {
  IntegrationPlatform,
  SkillProficiency,
} from '../../generated/prisma/client.js'
import {
  DEFAULT_DAILY_CAPACITY_HOURS,
  findEarliestFeasibleSchedule,
  type DateRange,
} from './scheduling.js'
import {
  businessToday,
  formatDateOnly,
  nextWorkingDay,
  toDateOnly,
} from './working-calendar.js'

export interface ResourceSkillInput {
  technology: IntegrationPlatform
  proficiency: SkillProficiency
}

export interface ResourceMatchInput {
  id: string
  displayName: string
  isActive: boolean
  dailyCapacityHours: number
  skills: ResourceSkillInput[]
  /** Allocations + leave that block full working days. */
  blockedRanges: DateRange[]
}

export interface MatchCandidate {
  resourceId: string
  name: string
  skill: IntegrationPlatform
  proficiency: SkillProficiency
  dailyCapacity: number
  availableStartDate: string
  proposedCompletionDate: string
  workingDays: number
  allocatedHours: number
  workloadSummary: string
  goLiveFeasible: boolean
  recommendationBasis: string[]
}

export interface MatchResourcesInput {
  technology: IntegrationPlatform
  effortHours: number
  /** YYYY-MM-DD, TBD/__UNKNOWN__/empty → no hard deadline. */
  targetGoLiveDate?: string | null
  earliestStart?: Date | string
  resources: ResourceMatchInput[]
}

function parseGoLive(
  value: string | null | undefined,
): Date | null {
  if (!value) return null
  const trimmed = value.trim()
  if (
    !trimmed ||
    trimmed.toUpperCase() === 'TBD' ||
    trimmed === '__UNKNOWN__' ||
    trimmed.toUpperCase() === 'UNKNOWN'
  ) {
    return null
  }
  try {
    return toDateOnly(trimmed)
  } catch {
    return null
  }
}

function proficiencyRank(p: SkillProficiency): number {
  return p === 'ADVANCED' ? 0 : 1
}

/**
 * Deterministic resource matching for delivery planning.
 *
 * Eligibility:
 * 1. Active resources only
 * 2. Must have a matching technology skill (OIC | OMFT)
 *
 * Ranking (stable):
 * (a) canMeetGoLive first (true before false; TBD go-live → treated feasible)
 * (b) earliest proposedCompletionDate
 * (c) ADVANCED over INTERMEDIATE
 * (d) displayName ASC
 *
 * Never invents resources. If none are free immediately, still returns the
 * next feasible schedule for each eligible resource.
 */
export function matchDeliveryResources(
  input: MatchResourcesInput,
): MatchCandidate[] {
  if (input.technology !== 'OIC' && input.technology !== 'OMFT') {
    return []
  }

  const earliest = nextWorkingDay(input.earliestStart ?? businessToday())
  const goLive = parseGoLive(input.targetGoLiveDate ?? null)
  const candidates: MatchCandidate[] = []

  for (const resource of input.resources) {
    if (!resource.isActive) continue
    const skill = resource.skills.find((s) => s.technology === input.technology)
    if (!skill) continue

    const capacity =
      resource.dailyCapacityHours > 0
        ? resource.dailyCapacityHours
        : DEFAULT_DAILY_CAPACITY_HOURS

    const schedule = findEarliestFeasibleSchedule({
      effortHours: input.effortHours,
      dailyCapacityHours: capacity,
      earliestStart: earliest,
      blockedRanges: resource.blockedRanges,
    })

    if (!schedule) {
      // No feasible window within search horizon — omit rather than invent.
      continue
    }

    const completion = schedule.endDate
    const goLiveFeasible =
      goLive == null || completion.getTime() <= goLive.getTime()

    const blockedCount = resource.blockedRanges.length
    const workloadSummary =
      blockedCount === 0
        ? 'No current allocations or planned leave blocking capacity'
        : `${blockedCount} blocking allocation/leave range(s); next free window starts ${formatDateOnly(schedule.startDate)}`

    const recommendationBasis: string[] = [
      `Skill: ${input.technology} (${skill.proficiency})`,
      `Daily capacity: ${capacity}h`,
      `Proposed schedule: ${formatDateOnly(schedule.startDate)} → ${formatDateOnly(completion)} (${schedule.workingDays} working day(s), ${schedule.allocatedHours}h)`,
      goLive
        ? goLiveFeasible
          ? `Meets go-live ${formatDateOnly(goLive)}`
          : `Completes after go-live ${formatDateOnly(goLive)}`
        : 'No firm go-live date (TBD) — feasibility not constrained',
    ]

    candidates.push({
      resourceId: resource.id,
      name: resource.displayName,
      skill: input.technology,
      proficiency: skill.proficiency,
      dailyCapacity: capacity,
      availableStartDate: formatDateOnly(schedule.startDate),
      proposedCompletionDate: formatDateOnly(completion),
      workingDays: schedule.workingDays,
      allocatedHours: schedule.allocatedHours,
      workloadSummary,
      goLiveFeasible,
      recommendationBasis,
    })
  }

  candidates.sort((a, b) => {
    if (a.goLiveFeasible !== b.goLiveFeasible) {
      return a.goLiveFeasible ? -1 : 1
    }
    const completionCmp = a.proposedCompletionDate.localeCompare(
      b.proposedCompletionDate,
    )
    if (completionCmp !== 0) return completionCmp
    const proficiencyCmp =
      proficiencyRank(a.proficiency) - proficiencyRank(b.proficiency)
    if (proficiencyCmp !== 0) return proficiencyCmp
    return a.name.localeCompare(b.name)
  })

  return candidates
}

export function hashCandidateContext(payload: unknown): string {
  const json = JSON.stringify(payload)
  // FNV-1a 32-bit — stable, dependency-free context fingerprint.
  let hash = 0x811c9dc5
  for (let i = 0; i < json.length; i += 1) {
    hash ^= json.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}
