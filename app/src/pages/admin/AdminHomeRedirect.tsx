import { Navigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { getHomePath } from '../../lib/home-path'

/** Catch-all redirect that sends administrators to /admin. */
export function AdminHomeRedirect() {
  const { permissions } = useAuth()
  return <Navigate to={getHomePath(permissions)} replace />
}
