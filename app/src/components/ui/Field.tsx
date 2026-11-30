import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react'

export function FieldLabel({
  htmlFor,
  children,
  required,
  showOptionalHint = true,
}: {
  htmlFor?: string
  children: ReactNode
  required?: boolean
  /** When false, omit the muted “Optional” hint for compact filter/toolbar labels. */
  showOptionalHint?: boolean
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-of-ink"
    >
      {children}
      {required ? (
        <span className="ml-1 text-rose-600" aria-hidden="true">
          *
        </span>
      ) : showOptionalHint ? (
        <span className="ml-2 text-xs font-normal text-of-ink-muted">
          Optional
        </span>
      ) : null}
    </label>
  )
}

export function FieldHint({ children }: { children: ReactNode }) {
  return (
    <p className="mt-1.5 text-xs leading-relaxed text-of-ink-muted">{children}</p>
  )
}

const controlClass =
  'w-full rounded-lg border border-of-border bg-of-surface px-3 py-2 text-sm text-of-ink shadow-sm outline-none transition-colors placeholder:text-of-ink-muted focus:border-of-primary focus:ring-2 focus:ring-of-primary/20 disabled:bg-of-canvas disabled:text-of-ink-muted'

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${controlClass} ${props.className ?? ''}`} />
}

export function TextTextarea(
  props: TextareaHTMLAttributes<HTMLTextAreaElement>,
) {
  return (
    <textarea
      {...props}
      className={`${controlClass} min-h-24 ${props.className ?? ''}`}
    />
  )
}

export function TextSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${controlClass} ${props.className ?? ''}`} />
}

export function PrimaryButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center rounded-lg bg-of-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-of-primary-hover disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      {children}
    </button>
  )
}

export function SecondaryButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center rounded-lg border border-of-border bg-of-surface px-4 py-2.5 text-sm font-semibold text-of-ink transition-colors hover:bg-of-canvas disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      {children}
    </button>
  )
}

/** Destructive business actions — visually distinct from primary CTAs. */
export function DangerButton({
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center rounded-lg bg-of-danger px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-of-danger-hover disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
    >
      {children}
    </button>
  )
}

/** Readable presentation for finalized / non-editable content. */
export function ReadOnlyText({
  label,
  value,
  empty = '—',
}: {
  label?: string
  value: string | null | undefined
  empty?: string
}) {
  const display = value?.trim() ? value : empty
  return (
    <div>
      {label ? (
        <p className="mb-1.5 text-sm font-medium text-of-ink">{label}</p>
      ) : null}
      <div className="of-readonly">{display}</div>
    </div>
  )
}
