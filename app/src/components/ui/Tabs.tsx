import type { KeyboardEvent, ReactNode } from 'react'

export interface TabItem<T extends string = string> {
  id: T
  label: string
}

interface TabsProps<T extends string> {
  tabs: Array<TabItem<T>>
  value: T
  onChange: (id: T) => void
  ariaLabel: string
  className?: string
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  ariaLabel,
  className = '',
}: TabsProps<T>) {
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const currentIndex = tabs.findIndex((tab) => tab.id === value)
    if (currentIndex < 0) return

    let nextIndex = currentIndex
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % tabs.length
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1
    } else {
      return
    }

    event.preventDefault()
    onChange(tabs[nextIndex]!.id)
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex flex-wrap gap-1 border-b border-of-border ${className}`}
      onKeyDown={handleKeyDown}
    >
      {tabs.map((tab) => {
        const selected = tab.id === value
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`tabpanel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            className={`-mb-px rounded-t-lg border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
              selected
                ? 'border-of-primary text-of-primary'
                : 'border-transparent text-of-ink-muted hover:text-of-ink'
            }`}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        )
      })}
    </div>
  )
}

interface TabPanelProps {
  id: string
  active: boolean
  children: ReactNode
  className?: string
}

export function TabPanel({
  id,
  active,
  children,
  className = '',
}: TabPanelProps) {
  if (!active) return null
  return (
    <div
      role="tabpanel"
      id={`tabpanel-${id}`}
      aria-labelledby={`tab-${id}`}
      className={className}
    >
      {children}
    </div>
  )
}
