import { Link, NavLink, useLocation } from 'react-router-dom'
import { OperateFlowMark } from '../brand/OperateFlowMark'
import { useAuth } from '../../context/AuthContext'
import {
  ADMIN_NAV_SECTIONS,
  isAdminWorkspaceUser,
  visibleNavItems,
} from '../../data/navigation'
import { getHomePath } from '../../lib/home-path'

interface SidebarProps {
  open: boolean
  onNavigate: () => void
}

function isNavActive(pathname: string, itemPath: string): boolean {
  if (itemPath === '/admin') return pathname === '/admin'
  return pathname === itemPath || pathname.startsWith(`${itemPath}/`)
}

export function Sidebar({ open, onNavigate }: SidebarProps) {
  const { pathname } = useLocation()
  const { permissions } = useAuth()
  const adminMode = isAdminWorkspaceUser(permissions)
  const businessItems = visibleNavItems(permissions)
  const homePath = getHomePath(permissions)

  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-of-border bg-of-sidebar transition-transform duration-200 lg:static lg:translate-x-0 ${
        open ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      <div className="flex h-16 items-center border-b border-of-border px-5">
        <Link
          to={homePath}
          onClick={onNavigate}
          className="flex min-w-0 items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-of-primary"
          aria-label="OperateFlow home"
        >
          <OperateFlowMark className="h-9 w-9 shrink-0" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-of-ink">
              OperateFlow
            </p>
            <p className="truncate text-xs text-of-ink-muted">
              {adminMode
                ? 'Administrator Workspace'
                : 'AI-Powered Delivery Coordination'}
            </p>
          </div>
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Primary">
        {adminMode ? (
          <div className="space-y-5">
            {ADMIN_NAV_SECTIONS.map((section) => (
              <div key={section.id}>
                <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-[0.08em] text-of-ink-muted uppercase">
                  {section.label}
                </p>
                <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {section.items.map((item) => {
                    const Icon = item.icon
                    const active = isNavActive(pathname, item.path)
                    return (
                      <li key={item.path}>
                        <NavLink
                          to={item.path}
                          end={item.path === '/admin'}
                          onClick={onNavigate}
                          className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                            active
                              ? 'bg-of-primary-soft text-of-primary shadow-sm ring-1 ring-of-primary-border/70'
                              : 'text-of-ink-secondary hover:bg-white hover:text-of-ink'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active
                                ? 'text-of-primary'
                                : 'text-of-ink-muted group-hover:text-of-ink-secondary'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {item.label}
                          </span>
                        </NavLink>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <>
            <p className="mb-2 px-3 text-[11px] font-semibold tracking-[0.08em] text-of-ink-muted uppercase">
              Workspace
            </p>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {businessItems.map((item) => {
                const Icon = item.icon
                const active = isNavActive(pathname, item.path)
                return (
                  <li key={item.id}>
                    <NavLink
                      to={item.path}
                      end={item.path === '/dashboard'}
                      onClick={onNavigate}
                      className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-of-primary-soft text-of-primary shadow-sm ring-1 ring-of-primary-border/70'
                          : 'text-of-ink-secondary hover:bg-white hover:text-of-ink'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active
                            ? 'text-of-primary'
                            : 'text-of-ink-muted group-hover:text-of-ink-secondary'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {!item.available ? (
                        <span className="rounded-md bg-of-canvas px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-of-ink-muted uppercase ring-1 ring-of-border">
                          Soon
                        </span>
                      ) : null}
                    </NavLink>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </nav>

      <div className="border-t border-of-border px-5 py-4">
        <p className="text-xs font-medium text-of-ink-secondary">OperateFlow</p>
        <p className="mt-1 text-xs leading-relaxed text-of-ink-muted">
          {adminMode
            ? 'AI operations and administration'
            : 'AI-Powered Delivery Coordination'}
        </p>
      </div>
    </aside>
  )
}
