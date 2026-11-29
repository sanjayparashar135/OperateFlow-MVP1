import { Bell, LogOut, Menu, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { getNavItemByPath } from '../../data/navigation'
import { ApiError, type DemoPersona } from '../../lib/api'
import { getHomePath } from '../../lib/home-path'
import { formatRoleLabel } from '../../lib/roles'
import { Avatar } from '../ui/Avatar'
import { IconButton } from '../ui/IconButton'

interface HeaderProps {
  sidebarOpen: boolean
  onToggleSidebar: () => void
}

export function Header({ sidebarOpen, onToggleSidebar }: HeaderProps) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const currentNav = getNavItemByPath(pathname)
  const { user, authMode, logout, selectPersona, loadDemoPersonas } = useAuth()
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [personas, setPersonas] = useState<DemoPersona[]>([])
  const [switching, setSwitching] = useState(false)
  const [switchError, setSwitchError] = useState<string | null>(null)
  const panelId = useId()
  const notificationRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.title = `${currentNav.title} · OperateFlow`
  }, [currentNav.title])

  useEffect(() => {
    if (authMode !== 'demo') return
    void loadDemoPersonas()
      .then(setPersonas)
      .catch(() => setPersonas([]))
  }, [authMode, loadDemoPersonas])

  useEffect(() => {
    if (!notificationsOpen) return

    function handlePointerDown(event: MouseEvent) {
      if (
        notificationRef.current &&
        !notificationRef.current.contains(event.target as Node)
      ) {
        setNotificationsOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setNotificationsOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [notificationsOpen])

  const initials = (user?.name ?? 'U')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const currentPersonaKey =
    personas.find((persona) => persona.email === user?.email)?.key ?? ''

  async function onPersonaChange(personaKey: string) {
    if (!personaKey || personaKey === currentPersonaKey) return
    setSwitching(true)
    setSwitchError(null)
    try {
      const nextPermissions = await selectPersona(personaKey)
      navigate(getHomePath(nextPermissions), { replace: true })
    } catch (err) {
      setSwitchError(
        err instanceof ApiError ? err.message : 'Unable to switch persona',
      )
    } finally {
      setSwitching(false)
    }
  }

  return (
    <header className="flex h-16 min-w-0 shrink-0 items-center gap-2 border-b border-of-border bg-of-surface/95 px-3 backdrop-blur-sm sm:gap-4 sm:px-6">
      <IconButton
        label={sidebarOpen ? 'Close navigation' : 'Open navigation'}
        className="shrink-0 lg:hidden"
        onClick={onToggleSidebar}
      >
        {sidebarOpen ? (
          <X className="h-5 w-5" aria-hidden="true" />
        ) : (
          <Menu className="h-5 w-5" aria-hidden="true" />
        )}
      </IconButton>

      <div className="min-w-0 flex-1 overflow-hidden">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {pathname.startsWith('/admin') ? (
            <p className="m-0 text-[11px] font-semibold tracking-[0.08em] text-of-ink-muted uppercase">
              Administration
            </p>
          ) : (
            <p className="m-0 truncate text-[11px] font-semibold tracking-[0.08em] text-of-ink-muted uppercase">
              {currentNav.label}
            </p>
          )}
          {authMode === 'demo' ? (
            <span className="inline-flex shrink-0 items-center rounded border border-of-border px-1.5 py-0.5 text-[10px] font-semibold tracking-[0.06em] text-of-ink-muted uppercase">
              Demo
            </span>
          ) : null}
        </div>
        <h1 className="m-0 truncate text-lg font-semibold tracking-tight text-of-ink">
          {currentNav.title}
        </h1>
      </div>

      <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-3">
        {authMode === 'demo' && personas.length > 0 ? (
          <label className="flex min-w-0 max-w-[40vw] items-center gap-2 sm:max-w-none">
            <span className="sr-only">Switch persona</span>
            <select
              className="w-full max-w-[10rem] truncate rounded-lg border border-of-border bg-of-surface px-2.5 py-1.5 text-sm text-of-ink outline-none focus:border-of-primary focus:ring-2 focus:ring-of-primary/20 disabled:opacity-60 sm:max-w-[16rem] lg:max-w-[20rem]"
              value={currentPersonaKey}
              disabled={switching}
              onChange={(event) => void onPersonaChange(event.target.value)}
              aria-label="Switch demo persona"
            >
              {personas.map((persona) => (
                <option key={persona.key} value={persona.key}>
                  {persona.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}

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

        <IconButton
          label={authMode === 'demo' ? 'Leave persona' : 'Sign out'}
          onClick={() => {
            void logout().then(() => navigate('/', { replace: true }))
          }}
        >
          <LogOut className="h-5 w-5" aria-hidden="true" />
        </IconButton>

        <div className="hidden items-center gap-2.5 border-l border-of-border pl-3 sm:flex">
          <Avatar initials={initials} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-of-ink">
              {user?.name}
            </p>
            <p className="truncate text-xs text-of-ink-muted">
              {user ? formatRoleLabel(user.role) : ''}
            </p>
          </div>
        </div>

        <div className="sm:hidden">
          <Avatar initials={initials} size="sm" />
        </div>
      </div>

      {switchError ? (
        <p className="sr-only" role="alert">
          {switchError}
        </p>
      ) : null}
    </header>
  )
}
