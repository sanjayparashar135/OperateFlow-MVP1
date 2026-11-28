import { describe, expect, it } from 'vitest'
import {
  explicitlyRequestsReview,
  isSimpleAcknowledgement,
} from './acknowledgements.js'

describe('acknowledgements', () => {
  it('detects contextual confirmations', () => {
    expect(isSimpleAcknowledgement('looks good.')).toBe(true)
    expect(isSimpleAcknowledgement("That's correct")).toBe(true)
    expect(isSimpleAcknowledgement('Perfect')).toBe(true)
    expect(isSimpleAcknowledgement('All good')).toBe(true)
    expect(isSimpleAcknowledgement('Confirm')).toBe(true)
    expect(isSimpleAcknowledgement("Yes, that's right")).toBe(true)
  })

  it('requires explicit wording for review requests', () => {
    expect(explicitlyRequestsReview('looks good')).toBe(false)
    expect(explicitlyRequestsReview('please review the requirement')).toBe(
      true,
    )
    expect(explicitlyRequestsReview('can you review for gaps')).toBe(true)
  })
})
