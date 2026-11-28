import { describe, expect, it } from 'vitest'
import {
  intelligentIntakeResultSchema,
  toExtractionResult,
} from './schemas.js'
import { resolveReasoningEffort } from '../../config/env.js'

describe('intelligent intake schema', () => {
  it('maps proposed acceptance criteria and confirmations into extraction updates', () => {
    const parsed = intelligentIntakeResultSchema.parse({
      assistantMessage: 'Please confirm the criteria.',
      projectUpdates: [],
      flowOperations: [
        {
          operation: 'update_flow',
          flowKey: 'INT-001',
          name: null,
          platform: null,
          requestType: null,
          fieldUpdates: [],
        },
      ],
      pendingFlowDiscoveries: [],
      followUpQuestions: [],
      proposedAcceptanceCriteria: [
        {
          flowKey: 'INT-001',
          criteria: 'New and updated assets sync nightly.',
        },
      ],
      confirmationOperations: [
        {
          type: 'confirm_acceptance_criteria',
          flowKey: 'INT-001',
          notes: null,
        },
      ],
      ambiguities: [],
      intakeReady: false,
    })

    const extraction = toExtractionResult(parsed)
    expect(extraction.flowOperations[0]?.fieldUpdates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fieldKey: 'acceptanceCriteria',
          value: 'New and updated assets sync nightly.',
        }),
        expect.objectContaining({
          fieldKey: 'acceptanceCriteriaConfirmation',
          value: true,
        }),
      ]),
    )
  })
})

describe('resolveReasoningEffort', () => {
  it('coerces none to low for gpt-6.2-sol without changing the model', () => {
    expect(resolveReasoningEffort('gpt-6.2-sol', 'none')).toBe('low')
    expect(resolveReasoningEffort('gpt-6-luna', 'none')).toBe('none')
    expect(resolveReasoningEffort('gpt-6.2-sol', 'low')).toBe('low')
  })
})
