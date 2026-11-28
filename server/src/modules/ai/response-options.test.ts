import { describe, expect, it } from 'vitest'
import {
  buildIntakeCompleteOptionGroup,
  buildResponseOptionGroupsFromIntake,
} from './response-options.js'
import type { IntelligentIntakeResult } from './schemas.js'

function baseResult(
  overrides: Partial<IntelligentIntakeResult> = {},
): Pick<
  IntelligentIntakeResult,
  'followUpQuestions' | 'intakeReady' | 'confirmationOperations'
> {
  return {
    followUpQuestions: [],
    intakeReady: false,
    confirmationOperations: [],
    ...overrides,
  }
}

describe('response options from IntelligentIntakeAgent', () => {
  it('keeps clickable options only for questions that provide them', () => {
    const groups = buildResponseOptionGroupsFromIntake(
      baseResult({
        followUpQuestions: [
          {
            questionId: 'priority',
            fieldKey: 'priority',
            flowKey: null,
            prompt: 'How urgent is this for the business?',
            selectionMode: 'single',
            options: [
              { id: 'priority-0', label: 'High', value: 'High' },
              { id: 'priority-1', label: 'Medium', value: 'Medium' },
            ],
          },
          {
            questionId: 'functionalContact',
            fieldKey: 'functionalContact',
            flowKey: null,
            prompt: 'Who is the main business contact?',
            selectionMode: 'single',
            options: null,
          },
        ],
      }),
    )

    expect(groups).toHaveLength(1)
    expect(groups[0]?.questionId).toBe('priority')
    expect(groups[0]?.options.map((option) => option.label)).toEqual([
      'High',
      'Medium',
    ])
  })

  it('adds Review & Submit when intake is ready', () => {
    const groups = buildResponseOptionGroupsFromIntake(
      baseResult({
        intakeReady: true,
        confirmationOperations: [
          { type: 'guide_to_submit', flowKey: null, notes: null },
        ],
      }),
    )
    expect(groups).toEqual([buildIntakeCompleteOptionGroup()])
  })

  it('rejects empty option arrays', () => {
    const groups = buildResponseOptionGroupsFromIntake(
      baseResult({
        followUpQuestions: [
          {
            questionId: 'empty',
            fieldKey: null,
            flowKey: null,
            prompt: 'Anything else?',
            selectionMode: 'single',
            options: [],
          },
        ],
      }),
    )
    expect(groups).toEqual([])
  })
})
