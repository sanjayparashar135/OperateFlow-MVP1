import { useEffect, useId } from 'react'
import type { ReactNode } from 'react'
import { DangerButton, PrimaryButton, SecondaryButton } from './Field'

interface ConfirmDialogProps {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel: string
  cancelLabel?: string
  busy?: boolean
  destructive?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  busy = false,
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const cancelId = useId()

  useEffect(() => {
    if (!open) return
    document.getElementById(cancelId)?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, busy, onCancel, cancelId])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
      role="presentation"
    >
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        aria-label="Dismiss dialog"
        disabled={busy}
        onClick={() => {
          if (!busy) onCancel()
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative z-10 w-full max-w-md rounded-2xl border border-of-border bg-of-surface p-5 shadow-of-panel"
      >
        <h2 id={titleId} className="text-base font-semibold text-of-ink">
          {title}
        </h2>
        <div id={descriptionId} className="mt-2 text-sm text-of-ink-muted">
          {message}
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <SecondaryButton
            id={cancelId}
            type="button"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </SecondaryButton>
          {destructive ? (
            <DangerButton type="button" disabled={busy} onClick={onConfirm}>
              {busy ? 'Working…' : confirmLabel}
            </DangerButton>
          ) : (
            <PrimaryButton type="button" disabled={busy} onClick={onConfirm}>
              {busy ? 'Working…' : confirmLabel}
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>
  )
}
