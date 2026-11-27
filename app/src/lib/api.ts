export interface HealthResponse {
  status: 'ok'
  service: string
  version: string
  requestId: string
  timestamp: string
}

export interface ReadyResponse {
  status: 'ready' | 'not_ready'
  database: 'up' | 'down'
  requestId: string
  timestamp: string
}

export class ApiError extends Error {
  readonly status: number
  readonly requestId?: string

  constructor(message: string, status: number, requestId?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.requestId = requestId
  }
}

function apiBase(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined
  if (configured && configured.trim().length > 0) {
    return configured.replace(/\/$/, '')
  }
  return ''
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${apiBase()}${path}`, {
    headers: {
      Accept: 'application/json',
    },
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
    throw new ApiError(message, response.status, requestId)
  }

  return body as T
}

export function fetchHealth(): Promise<HealthResponse> {
  return getJson<HealthResponse>('/api/v1/health')
}

export function fetchReady(): Promise<ReadyResponse> {
  return getJson<ReadyResponse>('/api/v1/ready')
}
