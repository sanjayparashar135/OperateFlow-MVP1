import {
  addWorkingDays,
  enumerateWorkingDays,
  formatDateOnly,
  isWorkingDay,
  nextWorkingDay,
  toDateOnly,
} from './working-calendar.js'

export const DEFAULT_DAILY_CAPACITY_HOURS = 6

export interface DateRange {
  startDate: Date | string
  endDate: Date | string
}

export interface ScheduleResult {
  startDate: Date
  endDate: Date
  workingDays: number
  allocatedHours: number
}

/**
 * Deterministic capacity scheduling (sequential model).
 *
 * Rules:
 * - One active allocation (or leave) blocks a resource for the full working day.
 * - Daily capacity defaults to 6h; effort spans ceil(effort/capacity) working days.
 * - Partial final day still consumes the full day slot (no same-day stacking).
 * - Weekends are never scheduled.
 *
 * Ranking consumers should prefer schedules that:
 *   (a) meet go-live when a deadline exists
 *   (b) finish earliest
 *   (c) prefer ADVANCED proficiency
 *   (d) stable displayName ASC tie-break
 */

function rangesOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart.getTime() <= bEnd.getTime() && bStart.getTime() <= aEnd.getTime()
}

export function isDateBlocked(
  date: Date | string,
  blockedRanges: DateRange[],
): boolean {
  const day = toDateOnly(date)
  for (const range of blockedRanges) {
    const start = toDateOnly(range.startDate)
    const end = toDateOnly(range.endDate)
    if (day.getTime() >= start.getTime() && day.getTime() <= end.getTime()) {
      return true
    }
  }
  return false
}

/**
 * Build a contiguous working-day schedule starting at earliestStart,
 * skipping blocked days. Returns null if no valid start can be found
 * within a hard search horizon (prevents infinite loops).
 */
export function calculateSchedule(input: {
  effortHours: number
  dailyCapacityHours?: number
  earliestStart: Date | string
  blockedRanges: DateRange[]
  /** Max calendar days to search for a free start (default 730). */
  searchHorizonDays?: number
}): ScheduleResult | null {
  const effort = Math.max(0, input.effortHours)
  const capacity =
    input.dailyCapacityHours && input.dailyCapacityHours > 0
      ? input.dailyCapacityHours
      : DEFAULT_DAILY_CAPACITY_HOURS

  if (effort === 0) {
    // Zero-effort still needs a free working day anchor for planning UX.
    return findScheduleForDays({
      daysNeeded: 1,
      allocatedHours: 0,
      earliestStart: input.earliestStart,
      blockedRanges: input.blockedRanges,
      searchHorizonDays: input.searchHorizonDays,
    })
  }

  const daysNeeded = Math.ceil(effort / capacity)
  return findScheduleForDays({
    daysNeeded,
    allocatedHours: effort,
    earliestStart: input.earliestStart,
    blockedRanges: input.blockedRanges,
    searchHorizonDays: input.searchHorizonDays,
  })
}

function findScheduleForDays(input: {
  daysNeeded: number
  allocatedHours: number
  earliestStart: Date | string
  blockedRanges: DateRange[]
  searchHorizonDays?: number
}): ScheduleResult | null {
  const horizon = input.searchHorizonDays ?? 730
  let candidateStart = nextWorkingDay(input.earliestStart)
  const limit = new Date(
    toDateOnly(input.earliestStart).getTime() + horizon * 24 * 60 * 60 * 1000,
  )

  while (candidateStart.getTime() <= limit.getTime()) {
    if (isDateBlocked(candidateStart, input.blockedRanges)) {
      candidateStart = addWorkingDays(candidateStart, 1)
      continue
    }

    const occupied: Date[] = []
    let cursor = candidateStart
    let collected = 0
    let safety = 0
    while (collected < input.daysNeeded && safety < horizon + input.daysNeeded) {
      safety += 1
      if (!isWorkingDay(cursor)) {
        cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000)
        continue
      }
      if (isDateBlocked(cursor, input.blockedRanges)) {
        break
      }
      occupied.push(new Date(cursor.getTime()))
      collected += 1
      cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000)
    }

    if (collected === input.daysNeeded && occupied.length > 0) {
      return {
        startDate: occupied[0]!,
        endDate: occupied[occupied.length - 1]!,
        workingDays: occupied.length,
        allocatedHours: input.allocatedHours,
      }
    }

    candidateStart = addWorkingDays(candidateStart, 1)
  }

  return null
}

/**
 * Walk forward from earliestStart until a contiguous free working-day
 * window fits the effort without overlapping blocked ranges.
 */
export function findEarliestFeasibleSchedule(input: {
  effortHours: number
  dailyCapacityHours?: number
  earliestStart: Date | string
  blockedRanges: DateRange[]
  searchHorizonDays?: number
}): ScheduleResult | null {
  return calculateSchedule(input)
}

/** True when proposed [start,end] overlaps any blocked range on a working day. */
export function scheduleOverlapsBlocked(
  startDate: Date | string,
  endDate: Date | string,
  blockedRanges: DateRange[],
): boolean {
  const days = enumerateWorkingDays(startDate, endDate)
  return days.some((day) => isDateBlocked(day, blockedRanges))
}

/** Convenience: compare two date-only values as YYYY-MM-DD strings. */
export function compareDateOnly(
  a: Date | string,
  b: Date | string,
): number {
  return formatDateOnly(a).localeCompare(formatDateOnly(b))
}

export function scheduleOverlapsRange(
  schedule: { startDate: Date | string; endDate: Date | string },
  range: DateRange,
): boolean {
  return rangesOverlap(
    toDateOnly(schedule.startDate),
    toDateOnly(schedule.endDate),
    toDateOnly(range.startDate),
    toDateOnly(range.endDate),
  )
}
