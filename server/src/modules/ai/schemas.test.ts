import { describe, expect, it } from 'vitest'
import {
  intelligentIntakeResultSchema,
  toExtractionResult,
} from './schemas.js'
import { resolveReasoningEffort } from '../../config/env.js'

describe('intelligent intake schema (Build 8)', () => {
  it('maps requestTitle and unknownFields into extraction updates', () => {
    const parsed = intelligentIntakeResultSchema.parse({
      assistantMessage: 'Your request is ready for review.',
      requestTitle: 'Nightly Workday to HCM sync',
      projectUpdates: [
        {
          fieldKey: 'expectedBusinessLogic',
          value: 'Sync employees from Workday to Oracle HCM nightly.',
          confidence: 'high',
          explicitCorrection: false,
        },
      ],
      flowOperations: [],
      pendingFlowDiscoveries: [],
      unknownFields: [
        {
          fieldKey: 'projectCode',
          scope: 'PROJECT',
          flowKey: null,
          reason: 'unknown',
        },
        {
          fieldKey: 'expectedGoLiveDate',
          scope: 'PROJECT',
          flowKey: null,
          reason: 'deferred',
        },
      ],
      followUpQuestions: [],
      ambiguities: [],
      businessLogicResolution: 'PROVIDED',
      intakeReady: true,
    })

    const extraction = toExtractionResult(parsed)
    expect(extraction.businessLogicResolution).toBe('PROVIDED')
    expect(extraction.projectUpdates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fieldKey: 'projectName',
          value: 'Nightly Workday to HCM sync',
        }),
        expect.objectContaining({
          fieldKey: 'projectCode',
          value: '__UNKNOWN__',
        }),
        expect.objectContaining({
          fieldKey: 'expectedGoLiveDate',
          value: '__UNKNOWN__',
        }),
      ]),
    )
  })

  it('rejects obsolete acceptance-criteria operations', () => {
    const parsed = intelligentIntakeResultSchema.safeParse({
      assistantMessage: 'Confirm?',
      requestTitle: null,
      projectUpdates: [],
      flowOperations: [],
      pendingFlowDiscoveries: [],
      followUpQuestions: [],
      proposedAcceptanceCriteria: [{ flowKey: 'INT-001', criteria: 'x' }],
      confirmationOperations: [
        { type: 'confirm_acceptance_criteria', flowKey: 'INT-001', notes: null },
      ],
      ambiguities: [],
      intakeReady: false,
    })
    // Extra keys are stripped by Zod object parsing — schema remains valid
    // without acceptance-criteria responsibilities.
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(
        (parsed.data as { proposedAcceptanceCriteria?: unknown })
          .proposedAcceptanceCriteria,
      ).toBeUndefined()
    }
  })
})

describe('resolveReasoningEffort', () => {
  it('coerces none to low for gpt-6.2-sol without changing the model', () => {
    expect(resolveReasoningEffort('gpt-6.2-sol', 'none')).toBe('low')
    expect(resolveReasoningEffort('gpt-6-luna', 'none')).toBe('none')
    expect(resolveReasoningEffort('gpt-6.2-sol', 'low')).toBe('low')
  })
})
