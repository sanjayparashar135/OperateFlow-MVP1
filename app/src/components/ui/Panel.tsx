import type { ReactNode } from 'react'

interface PanelProps {
  children: ReactNode
  className?: string
  padding?: 'sm' | 'md' | 'lg'
}

export function Panel({
  children,
  className = '',
  padding = 'md',
}: PanelProps) {
  const pad =
    padding === 'lg' ? 'p-6' : padding === 'sm' ? 'p-3.5' : 'p-4 sm:p-[1.125rem]'
  return (
    <section
      className={`rounded-xl border border-of-border bg-of-surface shadow-of-panel ${pad} ${className}`}
    >
      {children}
    </section>
  )
}

interface PanelHeaderProps {
  title: string
  description?: string
  action?: ReactNode
  count?: number
}

export function PanelHeader({
  title,
  description,
  action,
  count,
}: PanelHeaderProps) {
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="of-section-title m-0">
          {title}
          {typeof count === 'number' ? (
            <span className="font-medium text-of-ink-muted">{` (${count})`}</span>
          ) : null}
        </h2>
        {description ? (
          <p className="mt-1 text-sm text-of-ink-muted">{description}</p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}
