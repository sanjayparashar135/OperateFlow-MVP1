import { useState } from 'react'

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.left = '-9999px'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export function formatCompactJson(value: unknown): string {
  if (value == null) return 'Unavailable'
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function JsonBlock({
  value,
  label,
  wrap = true,
  collapsedMaxClass = 'max-h-72',
  expandedMaxClass = 'max-h-[36rem]',
}: {
  value: unknown
  label: string
  wrap?: boolean
  collapsedMaxClass?: string
  expandedMaxClass?: string
}) {
  const text = formatCompactJson(value)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [expanded, setExpanded] = useState(false)

  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-xs font-semibold uppercase tracking-wide text-of-ink-muted">
          {label}
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="text-xs text-of-ink-secondary underline"
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? 'Collapse' : 'Expand'}
          </button>
          {value != null ? (
            <button
              type="button"
              className="text-xs text-of-primary underline"
              onClick={() => {
                void copyTextToClipboard(text).then((ok) => {
                  setCopyState(ok ? 'copied' : 'failed')
                  window.setTimeout(() => setCopyState('idle'), 1600)
                })
              }}
            >
              {copyState === 'copied'
                ? 'Copied'
                : copyState === 'failed'
                  ? 'Copy failed'
                  : 'Copy'}
            </button>
          ) : null}
        </div>
      </div>
      <pre
        className={`overflow-auto rounded-lg bg-of-canvas p-3 text-xs text-of-ink ${
          expanded ? expandedMaxClass : collapsedMaxClass
        } ${wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}
      >
        {text}
      </pre>
    </div>
  )
}
