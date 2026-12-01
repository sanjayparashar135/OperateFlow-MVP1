/** Shared display helpers for business-facing screens. */

export function formatDisplayDate(
  isoDate: string | Date | null | undefined,
): string {
  if (!isoDate) return '—'
  if (isoDate instanceof Date) {
    if (Number.isNaN(isoDate.getTime())) return '—'
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(isoDate)
  }
  const trimmed = isoDate.trim()
  const dayPart = /^\d{4}-\d{2}-\d{2}/.test(trimmed)
    ? trimmed.slice(0, 10)
    : trimmed
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dayPart)
    ? new Date(`${dayPart}T00:00:00`)
    : new Date(trimmed)
  if (Number.isNaN(date.getTime())) {
    return isoDate
  }

  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date)
}

/** Compact date for dense planning/schedule tables (e.g. Nov 30). */
export function formatCompactDate(
  isoDate: string | null | undefined,
): string {
  if (!isoDate) return '—'
  const date = new Date(`${isoDate}T00:00:00`)
  if (Number.isNaN(date.getTime())) {
    return isoDate
  }

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(date)
}

/** Format persisted effort hours for display (does not change stored values). */
export function formatHours(
  value: number | null | undefined,
  options?: { digits?: number; empty?: string },
): string {
  if (value == null || Number.isNaN(value)) return options?.empty ?? '—'
  const digits = options?.digits ?? 1
  const rounded = Number(value.toFixed(digits))
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits)
}

export function formatHoursLabel(
  value: number | null | undefined,
  options?: { digits?: number; empty?: string },
): string {
  if (value == null || Number.isNaN(value)) return options?.empty ?? '—'
  return `${formatHours(value, options)}h`
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

export function formatGoLiveDisplay(value: unknown): string {
  if (value == null) return '—'
  if (typeof value !== 'string') return String(value)
  const trimmed = value.trim()
  if (!trimmed || trimmed === '__UNKNOWN__') return 'TBD'
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return formatDisplayDate(trimmed.slice(0, 10))
  }
  return trimmed
}
