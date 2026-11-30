import { describe, expect, it } from 'vitest'
import {
  isEphemeralTestUser,
  isEvaluationRequestArtifact,
  isNonBusinessExecutionType,
} from './test-artifacts'

describe('test artifact markers', () => {
  it('recognizes evaluation intake drafts', () => {
    expect(isEvaluationRequestArtifact({ isEvaluation: true })).toBe(true)
    expect(isEvaluationRequestArtifact({ publicId: 'OF-EVAL-1' })).toBe(true)
    expect(isEvaluationRequestArtifact({ publicId: 'OF-1001' })).toBe(false)
  })

  it('recognizes non-business execution types', () => {
    expect(isNonBusinessExecutionType('EVALUATION')).toBe(true)
    expect(isNonBusinessExecutionType('BUSINESS')).toBe(false)
  })

  it('does not hide users based solely on email domain', () => {
    expect(isEphemeralTestUser({ email: 'req-a@example.com' })).toBe(false)
    expect(
      isEphemeralTestUser({ email: 'requester@demo.operateflow.local' }),
    ).toBe(false)
  })
})
