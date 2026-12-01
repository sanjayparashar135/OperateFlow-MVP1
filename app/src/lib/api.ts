export class ApiError extends Error {
  readonly status: number
  readonly requestId?: string
  readonly payload?: unknown

  constructor(
    message: string,
    status: number,
    requestId?: string,
    payload?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.requestId = requestId
    this.payload = payload
  }
}

function apiBase(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined
  if (configured && configured.trim().length > 0) {
    return configured.replace(/\/$/, '')
  }
  return ''
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  headers.set('Accept', 'application/json')

  const response = await fetch(`${apiBase()}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  })

  const requestId = response.headers.get('x-request-id') ?? undefined
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    body = null
  }

  if (!response.ok) {
    const message =
      body &&
      typeof body === 'object' &&
      'message' in body &&
      typeof (body as { message: unknown }).message === 'string'
        ? (body as { message: string }).message
        : `Request failed (${response.status})`
    throw new ApiError(message, response.status, requestId, body)
  }

  return body as T
}

export type AuthMode = 'local' | 'demo'

export interface AuthUser {
  id: string
  email: string
  name: string
  role:
    | 'REQUESTER'
    | 'SOLUTION_ARCHITECT'
    | 'PROJECT_MANAGER'
    | 'ADMINISTRATOR'
    | 'DEVELOPMENT_LEAD'
    | 'DEVELOPER'
    | 'OPERATIONS_LEAD'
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
  canDecideOwnEstimate: boolean
  canPlanDelivery: boolean
  canExecuteDelivery: boolean
  canHandleEscalations: boolean
  canExecuteOperations: boolean
  canManageUsers: boolean
  canConfigureTemplates: boolean
  canAccessObservability: boolean
  canManageAiAdministration: boolean
  canAccessAdminWorkspace: boolean
}

export interface DemoPersona {
  key: string
  title: string
  name: string
  email: string
  role: AuthUser['role']
  description: string
}
