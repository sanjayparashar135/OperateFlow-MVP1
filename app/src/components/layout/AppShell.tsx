import { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { Header } from './Header'
import { Sidebar } from './Sidebar'

export function AppShell() {
  const { user, sessionEpoch } = useAuth()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const closeSidebar = () => setSidebarOpen(false)
  const isIntake = location.pathname.startsWith('/intake')

  return (
    <div className="flex h-full min-h-0 bg-of-canvas">
      {sidebarOpen ? (
        <button
          type="button"
          aria-label="Close navigation overlay"
          className="fixed inset-0 z-30 bg-of-ink/25 lg:hidden"
          onClick={closeSidebar}
        />
      ) : null}

      <Sidebar open={sidebarOpen} onNavigate={closeSidebar} />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Header
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((open) => !open)}
        />
        <main
          key={`${user?.id ?? 'anon'}:${sessionEpoch}`}
          className={
            isIntake
              ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden px-3 py-3 sm:px-4 lg:px-6'
              : 'min-w-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8'
          }
        >
          <Outlet />
        </main>
      </div>
    </div>
  )
}
