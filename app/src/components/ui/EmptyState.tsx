import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface EmptyStateProps {
  icon?: LucideIcon
  title: string
  description?: string
  action?: ReactNode
  compact?: boolean
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? 'px-3 py-5' : 'px-4 py-8'
      }`}
    >
      {Icon ? (
        <div
          className={`flex items-center justify-center rounded-lg bg-of-canvas text-of-ink-muted ${
            compact ? 'h-8 w-8' : 'h-10 w-10'
          }`}
        >
          <Icon className={compact ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
        </div>
      ) : null}
      <h2
        className={`m-0 font-medium tracking-tight text-of-ink ${
          Icon ? (compact ? 'mt-2' : 'mt-3') : ''
        } ${compact ? 'text-sm' : 'text-[0.9375rem]'}`}
      >
        {title}
      </h2>
      {description ? (
        <p
          className={`max-w-md text-of-ink-muted ${
            compact ? 'mt-1 text-xs' : 'mt-1.5 text-sm'
          }`}
        >
          {description}
        </p>
      ) : null}
      {action ? <div className={compact ? 'mt-3' : 'mt-4'}>{action}</div> : null}
    </div>
  )
}
