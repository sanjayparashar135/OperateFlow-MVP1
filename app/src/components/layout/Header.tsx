import { LogOut, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { getNavItemByPath } from '../../data/navigation'
import { ApiError, type DemoPersona } from '../../lib/api'
import { resolvePostPersonaPath } from '../../lib/persona-navigation'
import { formatRoleLabel } from '../../lib/roles'
import { Avatar } from '../ui/Avatar'
import { IconButton } from '../ui/IconButton'
import { PersonaMenu } from './PersonaMenu'

interface HeaderProps {
  sidebarOpen: boolean
  onToggleSidebar: () => void
}

export function Header({ sidebarOpen, onToggleSidebar }: HeaderProps) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const currentNav = getNavItemByPath(pathname)
  const { user, authMode, logout, selectPersona, loadDemoPersonas } = useAuth()
  const [personas, setPersonas] = useState<DemoPersona[]>([])
  const [switching, setSwitching] = useState(false)
  const [switchError, setSwitchError] = useState<string | null>(null)

  useEffect(() => {
    document.title = `${currentNav.title} · OperateFlow`
  }, [currentNav.title])

  useEffect(() => {
    if (authMode !== 'demo') return
    void loadDemoPersonas()
      .then(setPersonas)
      .catch(() => setPersonas([]))
  }, [authMode, loadDemoPersonas])

  const initials = (user?.name ?? 'U')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const currentPersona =
    personas.find((persona) => persona.email === user?.email) ?? null
  const currentPersonaKey = currentPersona?.key ?? ''
  const currentPersonaTitle =
    currentPersona?.title ?? (user ? formatRoleLabel(user.role) : 'Persona')

  async function onPersonaChange(personaKey: string) {
    if (!personaKey || personaKey === currentPersonaKey) return
    setSwitching(true)
    setSwitchError(null)
    try {
      const next = await selectPersona(personaKey)
      navigate(
        resolvePostPersonaPath(pathname, next.permissions, next.user.role),
        { replace: true },
      )
    } catch (err) {
      setSwitchError(
        err instanceof ApiError ? err.message : 'Unable to switch persona',
      )
    } finally {
      setSwitching(false)
    }
  }

  const isAdmin = pathname.startsWith('/admin')
  // Avoid repeating the same word as both eyebrow and title on business pages.
  const eyebrow = isAdmin
    ? 'Administration'
    : currentNav.label !== currentNav.title
      ? currentNav.label
      : 'Workspace'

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
          <p className="m-0 truncate text-xs font-medium text-of-ink-muted">
            {eyebrow}
          </p>
          {authMode === 'demo' ? (
            <span className="inline-flex shrink-0 items-center rounded border border-of-border px-1.5 py-0.5 text-[10px] font-medium text-of-ink-muted">
              Demo
            </span>
          ) : null}
        </div>
        <h1 className="m-0 truncate text-[1.375rem] font-semibold tracking-tight text-of-ink sm:text-[1.5rem]">
          {currentNav.title}
        </h1>
      </div>

      <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-3">
        {authMode === 'demo' && personas.length > 0 ? (
          <PersonaMenu
            personas={personas}
            currentKey={currentPersonaKey}
            currentTitle={currentPersonaTitle}
            disabled={switching}
            onSelect={(key) => void onPersonaChange(key)}
          />
        ) : null}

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
