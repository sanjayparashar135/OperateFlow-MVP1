import { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import {
  SecondaryButton,
  TextSelect,
} from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { ApiError } from '../lib/api'
import {
  fetchDeliverySchedule,
  fetchResources,
  type ScheduleBar,
  type ScheduleResourceRow,
} from '../lib/delivery-api'
import { formatCompactDate, formatDisplayDate } from '../lib/format'
import { formatTechnologyAbbrev } from '../lib/intake-display'

const DAY_MS = 24 * 60 * 60 * 1000
const DEFAULT_WINDOW_DAYS = 28

function toDateOnlyString(date: Date): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function parseDateOnly(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!m) return new Date(value)
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
}

function startOfUtcWeek(date: Date): Date {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  )
  const day = d.getUTCDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setUTCDate(d.getUTCDate() + diff)
  return d
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS)
}

function enumerateDays(from: string, to: string): string[] {
  const days: string[] = []
  let cursor = parseDateOnly(from)
  const end = parseDateOnly(to)
  while (cursor.getTime() <= end.getTime()) {
    days.push(toDateOnlyString(cursor))
    cursor = addDays(cursor, 1)
  }
  return days
}

function isWeekend(dateStr: string): boolean {
  const day = parseDateOnly(dateStr).getUTCDay()
  return day === 0 || day === 6
}

function todayUtc(): string {
  return toDateOnlyString(new Date())
}

function barStyle(bar: ScheduleBar): {
  className: string
  label: string
} {
  if (bar.kind === 'AVAILABLE') {
    return {
      className:
        'border border-emerald-200/70 bg-emerald-50/70 text-emerald-800',
      label: 'Available',
    }
  }
  if (bar.kind === 'PLANNED_LEAVE' || bar.kind === 'UNAVAILABILITY') {
    return {
      className:
        'border border-slate-300 bg-[repeating-linear-gradient(135deg,#e2e8f0_0px,#e2e8f0_4px,#f8fafc_4px,#f8fafc_8px)] text-slate-600',
      label: 'Leave',
    }
  }
  if (bar.kind === 'BASELINE_WORKLOAD' || bar.isBaseline) {
    return {
      className:
        'border border-slate-300 border-dashed bg-slate-100/90 text-slate-600',
      label: 'Baseline',
    }
  }
  if (bar.technology === 'OMFT') {
    return {
      className: 'border border-teal-300 bg-teal-100/90 text-teal-950',
      label: 'OMFT assignment',
    }
  }
  return {
    className: 'border border-sky-300 bg-sky-100/90 text-sky-950',
    label: 'OIC assignment',
  }
}

function clampBar(
  bar: ScheduleBar,
  days: string[],
): { left: number; width: number } | null {
  if (days.length === 0) return null
  const startIdx = days.findIndex((day) => day >= bar.startDate.slice(0, 10))
  const endIdx = (() => {
    const end = bar.endDate.slice(0, 10)
    for (let i = days.length - 1; i >= 0; i -= 1) {
      if (days[i]! <= end) return i
    }
    return -1
  })()
  if (startIdx < 0 || endIdx < 0 || endIdx < startIdx) return null
  return {
    left: (startIdx / days.length) * 100,
    width: ((endIdx - startIdx + 1) / days.length) * 100,
  }
}

function toDisplayBars(row: ScheduleResourceRow): ScheduleBar[] {
  const leaveAndWork = row.bars.map((bar) =>
    bar.kind === 'UNAVAILABILITY'
      ? { ...bar, kind: 'PLANNED_LEAVE' as const }
      : bar,
  )
  const availableBars: ScheduleBar[] = (row.availabilityGaps ?? []).map(
    (gap, index) => ({
      id: `${row.id}-avail-${index}`,
      kind: 'AVAILABLE',
      title: 'Available',
      startDate: gap.startDate,
      endDate: gap.endDate,
      isBaseline: false,
      isDemoResetEligible: false,
      technology: null,
      requestId: null,
      flowId: null,
      allocatedHours: null,
    }),
  )
  return [...availableBars, ...leaveAndWork]
}

export function DeliverySchedulePage() {
  const { permissions } = useAuth()
  const [windowStart, setWindowStart] = useState(() =>
    startOfUtcWeek(new Date()),
  )
  const [technology, setTechnology] = useState('')
  const [resourceId, setResourceId] = useState('')
  const [resourceOptions, setResourceOptions] = useState<
    Array<{ id: string; name: string }>
  >([])
  const [rows, setRows] = useState<ScheduleResourceRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [hoverBar, setHoverBar] = useState<{
    resourceName: string
    bar: ScheduleBar
  } | null>(null)

  const from = toDateOnlyString(windowStart)
  const to = toDateOnlyString(addDays(windowStart, DEFAULT_WINDOW_DAYS - 1))
  const days = useMemo(() => enumerateDays(from, to), [from, to])
  const today = todayUtc()

  useEffect(() => {
    if (!permissions?.canPlanDelivery) return
    void fetchResources()
      .then((data) => {
        setResourceOptions(
          data.resources.map((item) => ({
            id: item.id,
            name: item.displayName,
          })),
        )
      })
      .catch(() => undefined)
  }, [permissions?.canPlanDelivery])

  useEffect(() => {
    if (!permissions?.canPlanDelivery) return
    let cancelled = false
    setLoading(true)
    void fetchDeliverySchedule({
      from,
      to,
      ...(technology ? { technology } : {}),
      ...(resourceId ? { resourceId } : {}),
    })
      .then((data) => {
        if (!cancelled) {
          setRows(data.schedule.resources)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Unable to load delivery schedule',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [permissions?.canPlanDelivery, from, to, technology, resourceId])

  const availabilitySummary = useMemo(() => {
    let available = 0
    let allocated = 0
    let leave = 0
    for (const row of rows) {
      const blockedToday = row.bars.some(
        (bar) =>
          bar.startDate.slice(0, 10) <= today &&
          bar.endDate.slice(0, 10) >= today,
      )
      const availableToday = (row.availabilityGaps ?? []).some(
        (gap) => gap.startDate <= today && gap.endDate >= today,
      )
      const onLeaveToday = row.bars.some(
        (bar) =>
          (bar.kind === 'PLANNED_LEAVE' || bar.kind === 'UNAVAILABILITY') &&
          bar.startDate.slice(0, 10) <= today &&
          bar.endDate.slice(0, 10) >= today,
      )
      if (availableToday && !blockedToday) available += 1
      else if (onLeaveToday) leave += 1
      else if (blockedToday) allocated += 1
    }
    return { available, allocated, leave, total: rows.length }
  }, [rows, today])

  if (!permissions?.canPlanDelivery) {
    return <Navigate to="/dashboard" replace />
  }

  const rangeLabel = `${formatDisplayDate(from)} – ${formatDisplayDate(to)}`

  return (
    <div className="of-page space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader description="Capacity, leave, and planned OperateFlow assignments." />
        <div className="flex flex-wrap items-center gap-2">
          <SecondaryButton
            type="button"
            aria-label="Previous period"
            onClick={() =>
              setWindowStart((current) => addDays(current, -DEFAULT_WINDOW_DAYS))
            }
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </SecondaryButton>
          <SecondaryButton
            type="button"
            onClick={() => setWindowStart(startOfUtcWeek(new Date()))}
          >
            Today
          </SecondaryButton>
          <SecondaryButton
            type="button"
            aria-label="Next period"
            onClick={() =>
              setWindowStart((current) => addDays(current, DEFAULT_WINDOW_DAYS))
            }
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </SecondaryButton>
        </div>
      </div>

      <Panel>
        <PanelHeader
          title="Schedule"
          description={rangeLabel}
          action={
            <div className="flex flex-wrap gap-2">
              <TextSelect
                value={technology}
                onChange={(event) => setTechnology(event.target.value)}
                aria-label="Filter by technology"
                className="!w-36"
              >
                <option value="">All technologies</option>
                <option value="OIC">OIC</option>
                <option value="OMFT">OMFT</option>
              </TextSelect>
              <TextSelect
                value={resourceId}
                onChange={(event) => setResourceId(event.target.value)}
                aria-label="Filter by resource"
                className="!w-48"
              >
                <option value="">All resources</option>
                {resourceOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </TextSelect>
            </div>
          }
        />

        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-of-ink-secondary">
          <span>
            Available now{' '}
            <strong className="text-of-ink">{availabilitySummary.available}</strong>
          </span>
          <span>
            Committed{' '}
            <strong className="text-of-ink">{availabilitySummary.allocated}</strong>
          </span>
          <span>
            On leave{' '}
            <strong className="text-of-ink">{availabilitySummary.leave}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-sky-200 ring-1 ring-sky-300" />
            OIC
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-teal-200 ring-1 ring-teal-300" />
            OMFT
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-slate-400 bg-slate-100" />
            Baseline
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[repeating-linear-gradient(135deg,#e2e8f0_0px,#e2e8f0_3px,#f8fafc_3px,#f8fafc_6px)] ring-1 ring-slate-300" />
            Leave
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-100 ring-1 ring-emerald-200" />
            Available
          </span>
        </div>

        {error ? (
          <p className="mb-3 text-sm text-of-danger" role="alert">
            {error}
          </p>
        ) : null}

        {loading ? (
          <p className="m-0 text-sm text-of-ink-muted">Loading schedule…</p>
        ) : rows.length === 0 ? (
          <p className="m-0 text-sm text-of-ink-muted">
            No schedule rows for this period.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-of-border">
            <div
              className="min-w-[58rem]"
              style={{
                display: 'grid',
                gridTemplateColumns: `11rem repeat(${days.length}, minmax(1.35rem, 1fr))`,
              }}
            >
              <div className="sticky left-0 z-20 border-b border-r border-of-border bg-of-surface px-2 py-1.5 text-xs font-semibold text-of-ink-muted">
                Resource
              </div>
              {days.map((day) => {
                const date = parseDateOnly(day)
                const weekend = isWeekend(day)
                const isToday = day === today
                return (
                  <div
                    key={day}
                    className={`border-b border-of-border px-0.5 py-1.5 text-center ${
                      weekend ? 'bg-slate-100/90' : 'bg-of-canvas/40'
                    } ${isToday ? 'ring-1 ring-inset ring-of-primary/50' : ''}`}
                  >
                    <div className="text-[9px] font-medium uppercase text-of-ink-muted">
                      {date.toLocaleDateString(undefined, {
                        weekday: 'narrow',
                        timeZone: 'UTC',
                      })}
                    </div>
                    <div
                      className={`text-[11px] font-semibold ${
                        isToday ? 'text-of-primary' : 'text-of-ink'
                      }`}
                    >
                      {date.getUTCDate()}
                    </div>
                  </div>
                )
              })}

              {rows.map((row) => (
                <ScheduleRow
                  key={row.id}
                  row={row}
                  days={days}
                  today={today}
                  onHover={setHoverBar}
                />
              ))}
            </div>
          </div>
        )}

        {hoverBar ? (
          <div className="mt-3 rounded-lg border border-of-border bg-of-canvas/70 px-3 py-2 text-sm text-of-ink">
            <p className="m-0 font-medium">
              {hoverBar.resourceName} · {hoverBar.bar.title}
            </p>
            <p className="of-meta m-0 mt-1">
              {formatCompactDate(hoverBar.bar.startDate)} –{' '}
              {formatCompactDate(hoverBar.bar.endDate)}
              {hoverBar.bar.technology
                ? ` · ${formatTechnologyAbbrev(hoverBar.bar.technology)}`
                : ''}
              {hoverBar.bar.requestId ? ` · ${hoverBar.bar.requestId}` : ''}
              {hoverBar.bar.kind === 'BASELINE_WORKLOAD' ||
              hoverBar.bar.isBaseline
                ? ' · Baseline workload'
                : hoverBar.bar.kind === 'DELIVERY_ASSIGNMENT'
                  ? ' · OperateFlow assignment'
                  : hoverBar.bar.kind === 'PLANNED_LEAVE' ||
                      hoverBar.bar.kind === 'UNAVAILABILITY'
                    ? ' · Planned leave'
                    : ' · Available'}
            </p>
          </div>
        ) : null}
      </Panel>
    </div>
  )
}

function ScheduleRow({
  row,
  days,
  today,
  onHover,
}: {
  row: ScheduleResourceRow
  days: string[]
  today: string
  onHover: (value: { resourceName: string; bar: ScheduleBar } | null) => void
}) {
  const displayBars = toDisplayBars(row)
  const availableNow =
    (row.availabilityGaps ?? []).some(
      (gap) => gap.startDate <= today && gap.endDate >= today,
    ) &&
    !row.bars.some(
      (bar) =>
        bar.startDate.slice(0, 10) <= today &&
        bar.endDate.slice(0, 10) >= today,
    )

  return (
    <>
      <div
        className={`sticky left-0 z-10 border-b border-r border-of-border px-2 py-1.5 ${
          availableNow ? 'bg-emerald-50/70' : 'bg-of-surface'
        }`}
      >
        <p className="m-0 truncate text-xs font-semibold text-of-ink">
          {row.displayName}
        </p>
        <div className="mt-0.5 flex flex-wrap gap-0.5">
          {row.skills.map((skill) => (
            <Badge key={`${row.id}-${skill.technology}`} tone="neutral">
              {formatTechnologyAbbrev(skill.technology)}
            </Badge>
          ))}
        </div>
      </div>
      <div
        className="relative border-b border-of-border"
        style={{
          gridColumn: `2 / span ${days.length}`,
          minHeight: '2.35rem',
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 grid"
          style={{
            gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
          }}
        >
          {days.map((day) => (
            <div
              key={`${row.id}-${day}`}
              className={`border-r border-of-border/50 ${
                isWeekend(day)
                  ? 'bg-slate-100/80'
                  : day === today
                    ? 'bg-of-primary-soft/30'
                    : ''
              }`}
            />
          ))}
        </div>
        <div className="relative h-full px-0.5 py-1">
          {displayBars.map((bar) => {
            const geometry = clampBar(bar, days)
            if (!geometry) return null
            const style = barStyle(bar)
            const isAvailable = bar.kind === 'AVAILABLE'
            return (
              <button
                key={bar.id}
                type="button"
                title={bar.title}
                className={`absolute top-1 overflow-hidden rounded px-1 text-left text-[10px] font-medium ${
                  isAvailable ? 'h-5 opacity-90' : 'h-6 shadow-sm'
                } ${style.className}`}
                style={{
                  left: `calc(${geometry.left}% + 1px)`,
                  width: `calc(${geometry.width}% - 2px)`,
                  zIndex: isAvailable ? 1 : 2,
                }}
                onMouseEnter={() =>
                  onHover({ resourceName: row.displayName, bar })
                }
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover({ resourceName: row.displayName, bar })}
                onBlur={() => onHover(null)}
              >
                <span className="block truncate">{bar.title}</span>
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
