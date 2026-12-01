/**
 * Working-day calendar helpers using UTC date-only values (YYYY-MM-DD)
 * to avoid timezone drift when persisting Prisma `@db.Date` fields.
 */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})/

/** Normalize any Date/string to a UTC midnight date-only Date. */
export function toDateOnly(input: Date | string): Date {
  if (typeof input === 'string') {
    const match = DATE_ONLY.exec(input.trim())
    if (!match) {
      throw new Error(`Invalid date-only value: ${input}`)
    }
    return new Date(
      Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
    )
  }
  return new Date(
    Date.UTC(
      input.getUTCFullYear(),
      input.getUTCMonth(),
      input.getUTCDate(),
    ),
  )
}

/** Format as YYYY-MM-DD (UTC). */
export function formatDateOnly(date: Date | string): string {
  return toDateOnly(date).toISOString().slice(0, 10)
}

/** Monday–Friday only (UTC weekday). */
export function isWorkingDay(date: Date | string): boolean {
  const day = toDateOnly(date).getUTCDay()
  return day >= 1 && day <= 5
}

/** Next calendar day that is a working day (inclusive if already working). */
export function nextWorkingDay(date: Date | string): Date {
  let cursor = toDateOnly(date)
  while (!isWorkingDay(cursor)) {
    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000)
  }
  return cursor
}

/** Add N working days (N >= 0). 0 returns the next working day on/after date. */
export function addWorkingDays(date: Date | string, workingDays: number): Date {
  if (workingDays < 0) {
    throw new Error('workingDays must be >= 0')
  }
  let cursor = nextWorkingDay(date)
  let remaining = workingDays
  while (remaining > 0) {
    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000)
    if (isWorkingDay(cursor)) remaining -= 1
  }
  return cursor
}

/** Inclusive enumeration of working days between from and to (UTC date-only). */
export function enumerateWorkingDays(
  from: Date | string,
  to: Date | string,
): Date[] {
  const start = toDateOnly(from)
  const end = toDateOnly(to)
  if (end.getTime() < start.getTime()) return []

  const days: Date[] = []
  let cursor = start
  while (cursor.getTime() <= end.getTime()) {
    if (isWorkingDay(cursor)) {
      days.push(new Date(cursor.getTime()))
    }
    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000)
  }
  return days
}

/** Today's date as UTC date-only (business "today"). */
export function businessToday(now: Date = new Date()): Date {
  return toDateOnly(now)
}
