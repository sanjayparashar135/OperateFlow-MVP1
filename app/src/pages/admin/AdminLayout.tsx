import { Navigate, Outlet } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'

/**
 * Authorization gate for the Administrator workspace.
 * Navigation lives in the primary AppShell sidebar — no nested admin menu.
 */
export function AdminLayout() {
  const { permissions } = useAuth()
  if (!permissions?.canAccessAdminWorkspace) {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <div className="mx-auto w-full max-w-7xl min-w-0">
      <Outlet />
    </div>
  )
}
