import type { AuthUser, Permissions } from './api'
import { getHomePath } from './home-path'

/**
 * Resolve where to send the user after a demo persona switch.
 * Preserves request context using route params when the destination
 * role can access an equivalent surface; otherwise falls back to home.
 */
export function resolvePostPersonaPath(
  pathname: string,
  permissions: Permissions | null | undefined,
  role?: AuthUser['role'] | null,
): string {
  const requestsMatch = pathname.match(/^\/requests\/([^/]+)\/?$/)
  const architectMatch = pathname.match(/^\/architect\/([^/]+)\/?$/)
  const intakeMatch = pathname.match(/^\/intake\/([^/]+)\/?$/)
  const planningMatch = pathname.match(/^\/delivery-planning\/([^/]+)\/?$/)
  const executionMatch = pathname.match(
    /^\/(?:my-assignments|operations-work)\/([^/]+)\/?$/,
  )
  const escalationMatch = pathname.match(/^\/escalations\/([^/]+)\/?$/)

  const requestId =
    requestsMatch?.[1] ?? architectMatch?.[1] ?? intakeMatch?.[1] ?? null

  // Developers and Operations Leads prefer their work queues over arbitrary
  // request detail (avoids landing on unrelated assessment requests).
  if (role === 'DEVELOPER' && permissions?.canExecuteDelivery) {
    if (executionMatch && pathname.startsWith('/my-assignments/')) {
      return pathname
    }
    if (pathname === '/my-assignments' || pathname.startsWith('/my-assignments/')) {
      return '/my-assignments'
    }
    return '/my-assignments'
  }

  if (role === 'OPERATIONS_LEAD' && permissions?.canExecuteOperations) {
    if (executionMatch && pathname.startsWith('/operations-work/')) {
      return pathname
    }
    return '/operations-work'
  }

  if (role === 'DEVELOPMENT_LEAD' && permissions?.canHandleEscalations) {
    if (escalationMatch || pathname.startsWith('/escalations')) {
      return pathname.startsWith('/escalations') ? pathname : '/escalations'
    }
    if (pathname === '/delivery-work' || pathname.startsWith('/delivery-work/')) {
      return '/delivery-work'
    }
  }

  if (requestId) {
    if (permissions?.canAssessRequests) {
      return `/architect/${requestId}`
    }
    if (permissions?.canCreateDraft || permissions?.canEditOwnDraft) {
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

  if (planningMatch) {
    if (permissions?.canPlanDelivery) {
      return `/delivery-planning/${planningMatch[1]}`
    }
    return getHomePath(permissions, role)
  }

  if (pathname.startsWith('/admin')) {
    if (permissions?.canAccessAdminWorkspace) {
      return pathname === '/admin' || pathname.startsWith('/admin/')
        ? pathname
        : '/admin'
    }
    return getHomePath(permissions, role)
  }

  if (pathname === '/architect' || pathname.startsWith('/architect/')) {
    if (permissions?.canAssessRequests) return '/architect'
    return getHomePath(permissions, role)
  }

  if (pathname === '/intake' || pathname.startsWith('/intake/')) {
    if (permissions?.canCreateDraft) return '/intake'
    return getHomePath(permissions, role)
  }

  if (pathname === '/requests' || pathname.startsWith('/requests/')) {
    if (
      permissions?.canReadOwnDraft ||
      permissions?.canReadAllDrafts ||
      permissions?.canReadSubmitted
    ) {
      return '/requests'
    }
    return getHomePath(permissions, role)
  }

  if (
    pathname === '/delivery-planning' ||
    pathname.startsWith('/delivery-planning/')
  ) {
    if (permissions?.canPlanDelivery) return '/delivery-planning'
    return getHomePath(permissions, role)
  }

  if (pathname === '/resources' || pathname.startsWith('/resources/')) {
    if (permissions?.canPlanDelivery) return '/resources'
    return getHomePath(permissions, role)
  }

  if (
    pathname === '/delivery-schedule' ||
    pathname.startsWith('/delivery-schedule/')
  ) {
    if (permissions?.canPlanDelivery) return '/delivery-schedule'
    return getHomePath(permissions, role)
  }

  if (pathname === '/my-assignments' || pathname.startsWith('/my-assignments/')) {
    if (role === 'DEVELOPER' && permissions?.canExecuteDelivery) {
      return pathname.startsWith('/my-assignments/')
        ? pathname
        : '/my-assignments'
    }
    return getHomePath(permissions, role)
  }

  if (pathname === '/delivery-work' || pathname.startsWith('/delivery-work/')) {
    if (role === 'DEVELOPMENT_LEAD' && permissions?.canReadSubmitted) {
      return '/delivery-work'
    }
    return getHomePath(permissions, role)
  }

  if (pathname === '/escalations' || pathname.startsWith('/escalations/')) {
    if (permissions?.canHandleEscalations) {
      return pathname.startsWith('/escalations/') ? pathname : '/escalations'
    }
    return getHomePath(permissions, role)
  }

  if (
    pathname === '/operations-work' ||
    pathname.startsWith('/operations-work/')
  ) {
    if (permissions?.canExecuteOperations) {
      return pathname.startsWith('/operations-work/')
        ? pathname
        : '/operations-work'
    }
    return getHomePath(permissions, role)
  }

  if (pathname === '/dashboard') {
    if (permissions?.canAccessAdminWorkspace) return '/admin'
    return getHomePath(permissions, role)
  }

  return getHomePath(permissions, role)
}
