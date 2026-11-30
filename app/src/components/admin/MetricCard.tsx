import type { ReactNode } from 'react'

export function MetricCard({
  label,
  value,
  hint,
  emphasize = false,
}: {
  label: string
  value: ReactNode
  hint?: string
  emphasize?: boolean
}) {
  return (
    <div
      className={`rounded-lg border px-3 py-2.5 ${
        emphasize
          ? 'border-of-primary/30 bg-of-primary-soft/40'
          : 'border-of-border bg-of-surface'
      }`}
    >
      <p className="of-meta m-0 font-medium">{label}</p>
      <p
        className={`mt-0.5 m-0 tracking-tight text-of-ink tabular-nums ${
          emphasize ? 'text-xl font-semibold' : 'text-lg font-semibold'
        }`}
      >
        {value === null || value === undefined || value === '' ? '—' : value}
      </p>
      {hint ? <p className="of-meta mt-0.5 m-0">{hint}</p> : null}
    </div>
  )
}

export function MetricStrip({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-4 ${className}`}>
      {children}
    </div>
  )
}
