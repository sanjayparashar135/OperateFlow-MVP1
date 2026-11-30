import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { SecondaryButton } from '../ui/Field'

interface SideDrawerProps {
  open: boolean
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  headerActions?: ReactNode
  /** Wider drawer for observability-style technical detail. */
  size?: 'md' | 'lg' | 'xl'
  ariaLabel?: string
}

const SIZE_CLASS = {
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-[min(100vw,72vw)]',
} as const

export function SideDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  headerActions,
  size = 'md',
  ariaLabel,
}: SideDrawerProps) {
  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30">
      <button
        type="button"
        className="h-full flex-1 cursor-default"
        aria-label="Close drawer"
        onClick={onClose}
      />
      <aside
        className={`flex h-full w-full ${SIZE_CLASS[size]} flex-col border-l border-of-border bg-of-surface shadow-of-panel`}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? title}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-of-border px-5 py-4">
          <div className="min-w-0">
            <p className="of-subsection-title m-0">{title}</p>
            {subtitle ? (
              <p className="of-meta mt-1 m-0 truncate">{subtitle}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {headerActions}
            <SecondaryButton type="button" onClick={onClose} aria-label="Close">
              <X className="h-4 w-4" />
            </SecondaryButton>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex shrink-0 flex-wrap gap-2 border-t border-of-border px-5 py-4">
            {footer}
          </div>
        ) : null}
      </aside>
    </div>
  )
}
