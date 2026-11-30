import { describe, expect, it } from 'vitest'
import { formatDraftProgress, formatRequestType } from './intake-display'

describe('formatDraftProgress', () => {
  it('shows Not started for empty drafts', () => {
    expect(
      formatDraftProgress({
        projectValues: {},
        flows: [{ platform: 'UNKNOWN', requestType: 'UNKNOWN', values: {
          _unresolvedPlatform: true,
          _unresolvedRequestType: true,
        } }],
      }),
    ).toBe('Not started')
  })

  it('counts addressed five-field areas', () => {
    expect(
      formatDraftProgress({
        projectValues: {
          projectCode: 'PRJ-1',
          expectedGoLiveDate: '2026-06-01',
          expectedBusinessLogic: 'Sync orders nightly',
        },
        flows: [{ platform: 'OIC', requestType: 'NEW', values: {} }],
      }),
    ).toBe('5 of 5 addressed')
  })
})

describe('formatRequestType', () => {
  it('uses business-friendly labels', () => {
    expect(formatRequestType('NEW')).toBe('New development')
    expect(formatRequestType('ENHANCEMENT')).toBe('Enhancement')
  })
})
