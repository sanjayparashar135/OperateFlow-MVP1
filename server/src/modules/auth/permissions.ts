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
  canSubmitOwnRequest: boolean
  canReadSubmitted: boolean
  canAssessRequests: boolean
  /** Requester decisions on own submitted estimates */
  canDecideOwnEstimate: boolean
  /** View delivery-planning eligible requests */
  canPlanDelivery: boolean
  /** Developer execution transitions on own assignments */
  canExecuteDelivery: boolean
  /** Development Lead escalation handling */
  canHandleEscalations: boolean
  /** Operations Lead SIT/UAT/production coordination */
  canExecuteOperations: boolean
  canManageUsers: boolean
  canConfigureTemplates: boolean
  canAccessObservability: boolean
  /** AI debugger, evaluations, prompts, configs, feedback workspace */
  canManageAiAdministration: boolean
  /** System health AI connectivity test and admin dashboard */
  canAccessAdminWorkspace: boolean
}

export function permissionsFor(user: AuthUser): Permissions {
  const isAdmin = user.role === 'ADMINISTRATOR'
  const isDevelopmentLead = user.role === 'DEVELOPMENT_LEAD'
  const isRequester = user.role === 'REQUESTER'
  const isArchitect = user.role === 'SOLUTION_ARCHITECT'
  const isProjectManager = user.role === 'PROJECT_MANAGER'
  const isDeveloper = user.role === 'DEVELOPER'
  const isOperationsLead = user.role === 'OPERATIONS_LEAD'

  const canReadSubmitted =
    isArchitect ||
    isProjectManager ||
    isDevelopmentLead ||
    isDeveloper ||
    isOperationsLead ||
    isAdmin

  return {
    canCreateDraft: isRequester,
    canEditOwnDraft: isRequester,
    canReadOwnDraft: isRequester,
    // Private drafts remain requester-owned; elevated readers see submitted only.
    canReadAllDrafts: false,
    canSubmitOwnRequest: isRequester,
    canReadSubmitted,
    canAssessRequests: isArchitect,
    canDecideOwnEstimate: isRequester,
    canPlanDelivery: isProjectManager || isAdmin,
    canExecuteDelivery: isDeveloper || isAdmin,
    canHandleEscalations: isDevelopmentLead || isAdmin,
    canExecuteOperations: isOperationsLead || isAdmin,
    canManageUsers: isAdmin,
    canConfigureTemplates: isAdmin,
    // Observability and AI admin surfaces are administrator-only (Build 7).
    canAccessObservability: isAdmin,
    canManageAiAdministration: isAdmin,
    canAccessAdminWorkspace: isAdmin,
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

/** Drafts are private; submitted (and later) requests are visible to authorized roles. */
export function canReadRequest(
  user: AuthUser,
  request: { requesterId: string; status: string; isEvaluation?: boolean },
): boolean {
  if (request.isEvaluation) return false
  if (request.status === 'DRAFT') {
    return canReadDraft(user, request.requesterId)
  }
  const perms = permissionsFor(user)
  if (perms.canReadSubmitted) return true
  return perms.canReadOwnDraft && user.id === request.requesterId
}

export function canSubmitRequest(
  user: AuthUser,
  request: { requesterId: string; status: string; isEvaluation?: boolean },
): boolean {
  if (request.isEvaluation) return false
  return (
    permissionsFor(user).canSubmitOwnRequest &&
    user.id === request.requesterId &&
    request.status === 'DRAFT'
  )
}

export function canDecideOwnEstimate(
  user: AuthUser,
  request: { requesterId: string; isEvaluation?: boolean },
): boolean {
  if (request.isEvaluation) return false
  return (
    permissionsFor(user).canDecideOwnEstimate &&
    user.id === request.requesterId
  )
}
