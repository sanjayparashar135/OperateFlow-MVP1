import { Check, ChevronDown, Users } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { DemoPersona } from '../../lib/api'
import { Avatar } from '../ui/Avatar'

interface PersonaMenuProps {
  personas: DemoPersona[]
  currentKey: string
  currentTitle: string
  disabled?: boolean
  onSelect: (personaKey: string) => void
}

export function PersonaMenu({
  personas,
  currentKey,
  currentTitle,
  disabled = false,
  onSelect,
}: PersonaMenuProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  useEffect(() => {
    if (!open) return

    function handlePointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div className="relative min-w-0" ref={rootRef}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`Active persona: ${currentTitle}. Switch demo persona`}
        onClick={() => setOpen((value) => !value)}
        className="flex max-w-[min(100%,18rem)] items-center gap-2 rounded-lg border border-of-border bg-of-surface px-2.5 py-1.5 text-left text-sm text-of-ink shadow-sm outline-none transition-colors hover:bg-of-canvas focus-visible:border-of-primary focus-visible:ring-2 focus-visible:ring-of-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Users className="h-4 w-4 shrink-0 text-of-ink-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium">{currentTitle}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-of-ink-muted transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Demo personas"
          className="absolute right-0 z-50 mt-2 max-h-[min(24rem,70vh)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-of-border bg-of-surface p-1.5 shadow-of-panel"
        >
          {personas.map((persona) => {
            const active = persona.key === currentKey
            const initials = persona.name
              .split(' ')
              .map((part) => part[0])
              .join('')
              .slice(0, 2)
              .toUpperCase()
            return (
              <li key={persona.key} role="option" aria-selected={active}>
                <button
                  type="button"
                  disabled={disabled}
                  className={`flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-of-primary-soft text-of-ink'
                      : 'hover:bg-of-canvas'
                  }`}
                  onClick={() => {
                    setOpen(false)
                    if (!active) onSelect(persona.key)
                  }}
                >
                  <Avatar initials={initials} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">
                        {persona.title}
                      </span>
                      {active ? (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-of-primary"
                          aria-hidden="true"
                        />
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-of-ink-muted">
                      {persona.name}
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-of-ink-secondary">
                      {persona.description}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
