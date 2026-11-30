import { describe, expect, it } from 'vitest'
import {
  describeSuggestedEffort,
  describeSuggestionBasis,
} from './estimation-copy'

describe('estimation copy', () => {
  it('explains a suggestion from multiple references', () => {
    expect(
      describeSuggestedEffort({
        platform: 'OIC',
        requestType: 'NEW',
        referenceCount: 3,
        suggestedHours: 119,
      }),
    ).toBe(
      'Based on 3 comparable Oracle Integration Cloud new development requests assessed and approved in the past, the suggested effort for your request is approximately 119 hours.',
    )
  })

  it('uses singular wording for a single reference', () => {
    expect(
      describeSuggestedEffort({
        platform: 'OMFT',
        requestType: 'ENHANCEMENT',
        referenceCount: 1,
        suggestedHours: 24,
      }),
    ).toContain('Based on a comparable Oracle Managed File Transfer enhancement request')
    expect(
      describeSuggestionBasis({
        platform: 'OMFT',
        requestType: 'ENHANCEMENT',
        referenceCount: 1,
      }),
    ).toBe(
      'Suggested from 1 previously approved Oracle Managed File Transfer enhancement request.',
    )
  })

  it('never claims AI or similarity scoring', () => {
    const text = describeSuggestedEffort({
      platform: 'OIC',
      requestType: 'ENHANCEMENT',
      referenceCount: 2,
      suggestedHours: 40,
    })
    expect(text).not.toMatch(/\bAI\b|similar|semantic|average/i)
  })
})
