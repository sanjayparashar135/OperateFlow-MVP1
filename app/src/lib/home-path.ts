import type { Permissions } from './api'

/** Default landing path after login or persona switch. */
export function getHomePath(permissions: Permissions | null | undefined): string {
  if (permissions?.canAccessAdminWorkspace) return '/admin'
  return '/dashboard'
}
