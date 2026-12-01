import type { AuthUser } from './api'

export function formatRoleLabel(role: AuthUser['role'] | string): string {
  switch (role) {
    case 'REQUESTER':
      return 'Requester'
    case 'SOLUTION_ARCHITECT':
      return 'Solution Architect'
    case 'PROJECT_MANAGER':
      return 'Project Manager'
    case 'ADMINISTRATOR':
      return 'OperateFlow Administrator'
    case 'DEVELOPMENT_LEAD':
      return 'Development Lead'
    case 'DEVELOPER':
      return 'Developer'
    case 'OPERATIONS_LEAD':
      return 'Operations Lead'
    default:
      return role
  }
}
