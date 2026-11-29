import { describe, expect, it } from 'vitest'
import { calculateCompleteness, type CompletenessField } from './completeness.js'

const optionalFields: CompletenessField[] = [
  {
    fieldKey: 'projectName',
    scope: 'PROJECT',
    platform: null,
    requestType: null,
    requiredMode: 'OPTIONAL',
    condition: null,
    systemManaged: false,
    dataType: 'STRING',
  },
  {
    fieldKey: 'expectedBusinessLogic',
    scope: 'PROJECT',
    platform: null,
    requestType: null,
    requiredMode: 'OPTIONAL',
    condition: null,
    systemManaged: false,
    dataType: 'TEXT',
  },
  {
    fieldKey: 'requestorName',
    scope: 'PROJECT',
    platform: null,
    requestType: null,
    requiredMode: 'OPTIONAL',
    condition: null,
    systemManaged: true,
    dataType: 'STRING',
  },
]

describe('calculateCompleteness (Build 8)', () => {
  it('returns 100% when all fields are optional and empty', () => {
    const result = calculateCompleteness({
      fields: optionalFields,
      projectValues: {},
      flows: [],
    })
    expect(result.percent).toBe(100)
    expect(result.requiredCount).toBe(0)
    expect(result.missing).toEqual([])
  })

  it('excludes system-managed fields from required counts', () => {
    const result = calculateCompleteness({
      fields: optionalFields,
      projectValues: { requestorName: 'Demo User' },
      flows: [],
    })
    expect(
      result.missing.some((item) => item.fieldKey === 'requestorName'),
    ).toBe(false)
  })

  it('still tracks mandatory gaps when present', () => {
    const result = calculateCompleteness({
      fields: [
        {
          fieldKey: 'legacyMandatory',
          scope: 'PROJECT',
          platform: null,
          requestType: null,
          requiredMode: 'MANDATORY',
          condition: null,
          systemManaged: false,
          dataType: 'STRING',
        },
      ],
      projectValues: {},
      flows: [],
    })
    expect(result.percent).toBe(0)
    expect(result.missing).toEqual([
      { scope: 'PROJECT', fieldKey: 'legacyMandatory' },
    ])
  })
})
