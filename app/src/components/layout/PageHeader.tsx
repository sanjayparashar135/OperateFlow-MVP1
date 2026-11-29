import type { ReactNode } from 'react'

interface PageHeaderProps {
  /** When omitted, only the description (and actions) render — use when the shell already shows the page title. */
  title?: string
  description: string
  actions?: ReactNode
}

export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 max-w-3xl flex-1">
        {title ? (
          <h2 className="m-0 text-xl font-semibold tracking-tight text-of-ink sm:text-2xl">
            {title}
          </h2>
        ) : null}
        <p
          className={`text-sm leading-relaxed text-of-ink-muted sm:text-[15px] ${
            title ? 'mt-1.5' : 'm-0'
          }`}
        >
          {description}
        </p>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  )
}
