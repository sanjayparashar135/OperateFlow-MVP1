import { describe, expect, it } from 'vitest'
import { calculateCompleteness, type CompletenessField } from './completeness.js'

const fields: CompletenessField[] = [
  {
    fieldKey: 'projectName',
    scope: 'PROJECT',
    platform: null,
    requestType: null,
    requiredMode: 'MANDATORY',
    condition: null,
    systemManaged: false,
    dataType: 'STRING',
  },
  {
    fieldKey: 'expectedGoLiveDate',
    scope: 'PROJECT',
    platform: null,
    requestType: null,
    requiredMode: 'CONDITIONAL',
    condition: { fieldKey: 'deadlineType', equals: 'Hard' },
    systemManaged: false,
    dataType: 'DATE',
  },
  {
    fieldKey: 'acceptanceCriteria',
    scope: 'FLOW',
    platform: null,
    requestType: null,
    requiredMode: 'MANDATORY',
    condition: null,
    systemManaged: false,
    dataType: 'TEXT',
  },
]

describe('calculateCompleteness', () => {
  it('excludes system-managed fields so empty intake is 0%', () => {
    const withSystem: CompletenessField[] = [
      ...fields,
      {
        fieldKey: 'requestorName',
        scope: 'PROJECT',
        platform: null,
        requestType: null,
        requiredMode: 'MANDATORY',
        condition: null,
        systemManaged: true,
        dataType: 'STRING',
      },
      {
        fieldKey: 'requestDate',
        scope: 'PROJECT',
        platform: null,
        requestType: null,
        requiredMode: 'MANDATORY',
        condition: null,
        systemManaged: true,
        dataType: 'DATE',
      },
    ]
    const result = calculateCompleteness({
      fields: withSystem,
      projectValues: {
        requestorName: 'Demo User',
        requestDate: '2026-11-27',
      },
      flows: [],
    })
    expect(result.percent).toBe(0)
    expect(
      result.missing.some((item) => item.fieldKey === 'requestorName'),
    ).toBe(false)
    expect(result.missing.some((item) => item.fieldKey === 'projectName')).toBe(
      true,
    )
  })

  it('never returns 100% when there are zero flows', () => {
    const result = calculateCompleteness({
      fields,
      projectValues: { projectName: 'Demo' },
      flows: [],
    })
    expect(result.percent).toBeLessThan(100)
    expect(result.missing.some((item) => item.fieldKey === '_flows')).toBe(true)
  })

  it('treats whitespace as empty and applies conditional fields', () => {
    const result = calculateCompleteness({
      fields,
      projectValues: {
        projectName: '   ',
        deadlineType: 'Hard',
      },
      flows: [
        {
          platform: 'OIC',
          requestType: 'NEW',
          values: { acceptanceCriteria: 'Done' },
        },
      ],
    })
    expect(result.missing.some((item) => item.fieldKey === 'projectName')).toBe(
      true,
    )
    expect(
      result.missing.some((item) => item.fieldKey === 'expectedGoLiveDate'),
    ).toBe(true)
  })

  it('does not require conditional fields when their condition is unmet', () => {
    const result = calculateCompleteness({
      fields,
      projectValues: {
        projectName: 'Demo',
        deadlineType: 'Soft',
      },
      flows: [
        {
          platform: 'OIC',
          requestType: 'NEW',
          values: { acceptanceCriteria: 'Done' },
        },
      ],
    })
    expect(
      result.missing.some((item) => item.fieldKey === 'expectedGoLiveDate'),
    ).toBe(false)
    expect(result.requiredCount).toBe(2)
    expect(result.percent).toBe(100)
  })

  it('requires conditional fields only after the controlling value matches', () => {
    const incomplete = calculateCompleteness({
      fields,
      projectValues: {
        projectName: 'Demo',
        deadlineType: 'Hard',
      },
      flows: [
        {
          platform: 'OIC',
          requestType: 'NEW',
          values: { acceptanceCriteria: 'Done' },
        },
      ],
    })
    expect(incomplete.percent).toBeLessThan(100)
    expect(
      incomplete.missing.some(
        (item) => item.fieldKey === 'expectedGoLiveDate',
      ),
    ).toBe(true)

    const complete = calculateCompleteness({
      fields,
      projectValues: {
        projectName: 'Demo',
        deadlineType: 'Hard',
        expectedGoLiveDate: '2026-12-01',
      },
      flows: [
        {
          platform: 'OIC',
          requestType: 'NEW',
          values: { acceptanceCriteria: 'Done' },
        },
      ],
    })
    expect(complete.percent).toBe(100)
    expect(complete.missing).toHaveLength(0)
  })
})
