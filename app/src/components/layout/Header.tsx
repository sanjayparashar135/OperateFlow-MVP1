import { Bell, Menu, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { getNavItemByPath } from '../../data/navigation'
import { Avatar } from '../ui/Avatar'
import { IconButton } from '../ui/IconButton'

interface HeaderProps {
  sidebarOpen: boolean
  onToggleSidebar: () => void
}

export function Header({ sidebarOpen, onToggleSidebar }: HeaderProps) {
  const { pathname } = useLocation()
  const currentNav = getNavItemByPath(pathname)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const panelId = useId()
  const notificationRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.title = `${currentNav.title} · OperateFlow`
  }, [currentNav.title])

  useEffect(() => {
    if (!notificationsOpen) {
      return
    }

    function handlePointerDown(event: MouseEvent) {
      if (
        notificationRef.current &&
        !notificationRef.current.contains(event.target as Node)
      ) {
        setNotificationsOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setNotificationsOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [notificationsOpen])

  return (
    <header className="flex h-16 shrink-0 items-center gap-4 border-b border-of-border bg-of-surface/95 px-4 backdrop-blur-sm sm:px-6">
      <IconButton
        label={sidebarOpen ? 'Close navigation' : 'Open navigation'}
        className="lg:hidden"
        onClick={onToggleSidebar}
      >
        {sidebarOpen ? (
          <X className="h-5 w-5" aria-hidden="true" />
        ) : (
          <Menu className="h-5 w-5" aria-hidden="true" />
        )}
      </IconButton>

      <div className="min-w-0 flex-1">
        <p className="m-0 text-[11px] font-semibold tracking-[0.08em] text-of-ink-muted uppercase">
          {currentNav.label}
        </p>
        <h1 className="m-0 truncate text-lg font-semibold tracking-tight text-of-ink">
          {currentNav.title}
        </h1>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <div className="relative" ref={notificationRef}>
          <IconButton
            label="Notifications"
            aria-expanded={notificationsOpen}
            aria-controls={panelId}
            onClick={() => setNotificationsOpen((open) => !open)}
          >
            <Bell className="h-5 w-5" aria-hidden="true" />
          </IconButton>

          {notificationsOpen ? (
            <div
              id={panelId}
              role="dialog"
              aria-label="Notifications"
              className="absolute right-0 z-50 mt-2 w-72 rounded-xl border border-of-border bg-of-surface p-4 shadow-of-panel"
            >
              <p className="text-sm font-semibold text-of-ink">Notifications</p>
              <p className="mt-2 text-sm leading-relaxed text-of-ink-muted">
                No new notifications
              </p>
            </div>
          ) : null}
        </div>

        <div className="hidden items-center gap-2.5 border-l border-of-border pl-3 sm:flex">
          <Avatar initials="LD" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-of-ink">
              Local Developer
            </p>
            <p className="truncate text-xs text-of-ink-muted">
              Auth deferred
            </p>
          </div>
        </div>

        <div className="sm:hidden">
          <Avatar initials="LD" size="sm" />
        </div>
      </div>
    </header>
  )
}
