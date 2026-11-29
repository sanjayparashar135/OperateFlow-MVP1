import { describe, expect, it } from 'vitest'
import {
  buildIntakeCompleteOptionGroup,
  buildResponseOptionGroupsFromIntake,
} from './response-options.js'
import type { IntelligentIntakeResult } from './schemas.js'

function baseResult(
  overrides: Partial<IntelligentIntakeResult> = {},
): Pick<IntelligentIntakeResult, 'followUpQuestions' | 'intakeReady'> {
  return {
    followUpQuestions: [],
    intakeReady: false,
    ...overrides,
  }
}

describe('response options from IntelligentIntakeAgent', () => {
  it('keeps clickable options only for questions that provide them', () => {
    const groups = buildResponseOptionGroupsFromIntake(
      baseResult({
        followUpQuestions: [
          {
            questionId: 'technology',
            fieldKey: 'platform',
            flowKey: null,
            prompt: 'Will this use OIC or OMFT?',
            selectionMode: 'single',
            options: [
              { id: 'tech-0', label: 'OIC', value: 'OIC' },
              { id: 'tech-1', label: 'OMFT', value: 'OMFT' },
              { id: 'tech-2', label: 'Not sure', value: 'UNKNOWN' },
            ],
          },
          {
            questionId: 'projectCode',
            fieldKey: 'projectCode',
            flowKey: null,
            prompt: 'Do you have a project code?',
            selectionMode: 'single',
            options: null,
          },
        ],
      }),
    )

    expect(groups).toHaveLength(1)
    expect(groups[0]?.questionId).toBe('technology')
    expect(groups[0]?.options.map((option) => option.label)).toEqual([
      'OIC',
      'OMFT',
      'Not sure',
    ])
  })

  it('adds Review & Submit when intake is ready', () => {
    const groups = buildResponseOptionGroupsFromIntake(
      baseResult({
        intakeReady: true,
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
    expect(groups).toHaveLength(0)
  })
})
