import type { UserRole } from '../../generated/prisma/client.js'

export interface AuthUser {
  id: string
  email: string
  name: string
  role: UserRole
  isActive: boolean
  canAccessObservability: boolean
}

export interface Permissions {
  canCreateDraft: boolean
  canEditOwnDraft: boolean
  canReadOwnDraft: boolean
  canReadAllDrafts: boolean
  canManageUsers: boolean
  canConfigureTemplates: boolean
  canAccessObservability: boolean
}

export function permissionsFor(user: AuthUser): Permissions {
  const isAdmin = user.role === 'ADMINISTRATOR'
  const isDevelopmentLead = user.role === 'DEVELOPMENT_LEAD'
  const isRequester = user.role === 'REQUESTER'
  const isElevatedReader =
    user.role === 'SOLUTION_ARCHITECT' ||
    user.role === 'PROJECT_MANAGER'

  const canAdminister = isAdmin || isDevelopmentLead

  return {
    // Architects/PMs/Developers do not access private drafts in Build 2.
    // Development Lead demonstrates Administration + Observability in Demo Mode.
    // Existing ADMINISTRATOR role retains the same admin capabilities.
    canCreateDraft: isRequester,
    canEditOwnDraft: isRequester,
    canReadOwnDraft: isRequester,
    canReadAllDrafts: false,
    canManageUsers: canAdminister,
    canConfigureTemplates: canAdminister,
    canAccessObservability:
      user.canAccessObservability || isDevelopmentLead,
    // elevated reader reserved for submitted requests in later builds
    ...(isElevatedReader ? {} : {}),
  }
}

export function canWriteDraft(user: AuthUser, requesterId: string): boolean {
  return (
    permissionsFor(user).canEditOwnDraft && user.id === requesterId
  )
}

export function canReadDraft(user: AuthUser, requesterId: string): boolean {
  const perms = permissionsFor(user)
  if (perms.canReadAllDrafts) return true
  return perms.canReadOwnDraft && user.id === requesterId
}
