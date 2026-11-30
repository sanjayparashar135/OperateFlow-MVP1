import type { Permissions } from './api'
import { getHomePath } from './home-path'

/**
 * Resolve where to send the user after a demo persona switch.
 * Preserves request context using route params when the destination
 * role can access an equivalent surface; otherwise falls back to home.
 */
export function resolvePostPersonaPath(
  pathname: string,
  permissions: Permissions | null | undefined,
): string {
  const requestsMatch = pathname.match(/^\/requests\/([^/]+)\/?$/)
  const architectMatch = pathname.match(/^\/architect\/([^/]+)\/?$/)
  const intakeMatch = pathname.match(/^\/intake\/([^/]+)\/?$/)

  const requestId =
    requestsMatch?.[1] ?? architectMatch?.[1] ?? intakeMatch?.[1] ?? null

  if (requestId) {
    if (permissions?.canAssessRequests) {
      return `/architect/${requestId}`
    }
    if (permissions?.canCreateDraft || permissions?.canEditOwnDraft) {
      // Draft editing stays on intake only when already on intake; otherwise
      // request detail is the shared business surface.
      if (intakeMatch) return `/intake/${requestId}`
      return `/requests/${requestId}`
    }
    if (
      permissions?.canReadOwnDraft ||
      permissions?.canReadAllDrafts ||
      permissions?.canReadSubmitted
    ) {
      return `/requests/${requestId}`
    }
  }

  if (pathname.startsWith('/admin')) {
    if (permissions?.canAccessAdminWorkspace) {
      // Keep the current admin surface when the new persona is also an admin.
      return pathname === '/admin' || pathname.startsWith('/admin/')
        ? pathname
        : '/admin'
    }
    return getHomePath(permissions)
  }

  if (pathname === '/architect' || pathname.startsWith('/architect/')) {
    if (permissions?.canAssessRequests) return '/architect'
    return getHomePath(permissions)
  }

  if (pathname === '/intake' || pathname.startsWith('/intake/')) {
    if (permissions?.canCreateDraft) return '/intake'
    return getHomePath(permissions)
  }

  if (pathname === '/requests' || pathname.startsWith('/requests/')) {
    if (
      permissions?.canReadOwnDraft ||
      permissions?.canReadAllDrafts ||
      permissions?.canReadSubmitted
    ) {
      return '/requests'
    }
    return getHomePath(permissions)
  }

  if (pathname === '/dashboard') {
    if (permissions?.canAccessAdminWorkspace) return '/admin'
    return '/dashboard'
  }

  return getHomePath(permissions)
}
