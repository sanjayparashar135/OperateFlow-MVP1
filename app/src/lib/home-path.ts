import type { AuthUser, Permissions } from './api'

/** Default landing path after login or persona switch. */
export function getHomePath(
  permissions: Permissions | null | undefined,
  role?: AuthUser['role'] | null,
): string {
  if (permissions?.canAccessAdminWorkspace) return '/admin'
  if (role === 'DEVELOPER' && permissions?.canExecuteDelivery) {
    return '/my-assignments'
  }
  if (role === 'OPERATIONS_LEAD' && permissions?.canExecuteOperations) {
    return '/operations-work'
  }
  if (role === 'DEVELOPMENT_LEAD' && permissions?.canHandleEscalations) {
    return '/escalations'
  }
  return '/dashboard'
}
