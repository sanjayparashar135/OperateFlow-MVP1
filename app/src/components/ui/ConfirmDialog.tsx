import { useEffect, useId, useRef } from 'react'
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
  confirmDisabled?: boolean
  children?: ReactNode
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
  confirmDisabled = false,
  children,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const cancelId = useId()
  const onCancelRef = useRef(onCancel)
  const busyRef = useRef(busy)

  useEffect(() => {
    onCancelRef.current = onCancel
    busyRef.current = busy
  }, [onCancel, busy])

  useEffect(() => {
    if (!open) return

    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null

    // Focus management must run only when the dialog opens.
    // Do not re-focus on parent re-renders (e.g. controlled textarea typing).
    document.getElementById(cancelId)?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busyRef.current) {
        onCancelRef.current()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (
        previouslyFocused &&
        document.contains(previouslyFocused) &&
        typeof previouslyFocused.focus === 'function'
      ) {
        previouslyFocused.focus()
      }
    }
  }, [open, cancelId])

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
        className={`relative z-10 w-full rounded-2xl border border-of-border bg-of-surface p-5 shadow-of-panel ${
          children ? 'max-w-lg' : 'max-w-md'
        }`}
      >
        <h2 id={titleId} className="text-base font-semibold text-of-ink">
          {title}
        </h2>
        <div id={descriptionId} className="mt-2 text-sm text-of-ink-muted">
          {message}
        </div>
        {children ? <div className="mt-4">{children}</div> : null}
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
            <DangerButton
              type="button"
              disabled={busy || confirmDisabled}
              onClick={onConfirm}
            >
              {busy ? 'Working…' : confirmLabel}
            </DangerButton>
          ) : (
            <PrimaryButton
              type="button"
              disabled={busy || confirmDisabled}
              onClick={onConfirm}
            >
              {busy ? 'Working…' : confirmLabel}
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>
  )
}
