import type { ReactNode } from 'react'

interface PageHeaderProps {
  /** When omitted, only the description (and actions) render — use when the shell already shows the page title. */
  title?: string
  description?: string
  actions?: ReactNode
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  if (!title && !description && !actions) return null

  return (
    <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 max-w-3xl flex-1">
        {title ? (
          <h2 className="of-page-title m-0">{title}</h2>
        ) : null}
        {description ? (
          <p
            className={`text-sm leading-relaxed text-of-ink-muted ${
              title ? 'mt-1.5' : 'm-0'
            }`}
          >
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  )
}
