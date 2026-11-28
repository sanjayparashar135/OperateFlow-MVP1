export interface ResponseOption {
  id: string
  label: string
  value: string
}

export interface ResponseOptionGroup {
  questionId: string
  fieldKey: string | null
  flowKey: string | null
  prompt: string
  selectionMode: 'single' | 'multiple'
  options: ResponseOption[]
}

export type IntakeSseEvent =
  | { type: 'status'; phase: string }
  | {
      type: 'user_message'
      message: {
        id: string
        role: 'USER'
        content: string
        createdAt: string
      }
    }
  | {
      type: 'draft_update'
      request: unknown
      missingRequired: unknown
      applySummary: {
        appliedProjectKeys: string[]
        appliedFlowKeys: string[]
      }
      highlightedKeys: string[]
    }
  | { type: 'assistant_delta'; delta: string }
  | { type: 'response_options'; groups: ResponseOptionGroup[] }
  | {
      type: 'assistant_done'
      message: {
        id: string
        role: 'ASSISTANT'
        content: string
        createdAt: string
      }
      request: unknown
      missingRequired: unknown
      applySummary?: unknown
      responseOptions?: ResponseOptionGroup[]
      intakeReady?: boolean
      timeToFirstTokenMs: number | null
      totalDurationMs: number
      traceId: string
    }
  | { type: 'error'; message: string; code?: string; traceId?: string }

function apiBase(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined
  if (configured && configured.trim().length > 0) {
    return configured.replace(/\/$/, '')
  }
  return ''
}

/**
 * POST + SSE reader for Intelligent Intake streaming turns.
 */
export async function streamIntakeMessage(
  requestId: string,
  content: string,
  onEvent: (event: IntakeSseEvent) => void,
): Promise<void> {
  const response = await fetch(
    `${apiBase()}/api/v1/requests/${requestId}/conversation/messages/stream`,
    {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({ content }),
    },
  )

  if (!response.ok || !response.body) {
    let message = `Request failed (${response.status})`
    try {
      const body = (await response.json()) as { message?: string }
      if (body.message) message = body.message
    } catch {
      // ignore
    }
    throw new Error(message)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const chunks = buffer.split('\n\n')
    buffer = chunks.pop() ?? ''
    for (const chunk of chunks) {
      const lines = chunk.split('\n')
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (!payload) continue
        try {
          onEvent(JSON.parse(payload) as IntakeSseEvent)
        } catch (error) {
          console.error('Failed to parse intake SSE payload', error, payload)
        }
      }
    }
  }
}
