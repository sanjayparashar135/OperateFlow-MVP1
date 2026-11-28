import type { ApplyResult } from './apply-updates.js'
import type { ResponseOptionGroup } from './response-options.js'
import type { IntentClassification } from './schemas.js'

export type IntakeStreamEvent =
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
      applySummary: ApplyResult
      highlightedKeys: string[]
    }
  | { type: 'assistant_delta'; delta: string }
  | {
      type: 'response_options'
      groups: ResponseOptionGroup[]
    }
  | {
      type: 'assistant_done'
      message: {
        id: string
        role: 'ASSISTANT'
        content: string
        createdAt: string
      }
      intent: IntentClassification
      route: string
      ambiguities: string[]
      applySummary: ApplyResult
      traceId: string
      request: unknown
      missingRequired: unknown
      responseOptions: ResponseOptionGroup[]
      intakeReady?: boolean
      timeToFirstTokenMs: number | null
      totalDurationMs: number
    }
  | {
      type: 'error'
      message: string
      code?: string
      traceId?: string
    }
