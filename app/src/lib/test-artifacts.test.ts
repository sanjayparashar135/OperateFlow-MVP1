import { describe, expect, it } from 'vitest'
import {
  isBrowserValidationFixture,
  isDisposableTestRequestArtifact,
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

  it('recognizes browser validation fixtures by project code provenance', () => {
    expect(
      isBrowserValidationFixture({ projectCode: 'PRJ-B10-A' }),
    ).toBe(true)
    expect(
      isBrowserValidationFixture({
        projectValues: { projectCode: 'PRJ-B10R1-FOCUS' },
      }),
    ).toBe(true)
    expect(
      isBrowserValidationFixture({ projectCode: 'PRJ-2040' }),
    ).toBe(false)
    expect(
      isBrowserValidationFixture({ projectCode: 'PRJ-B10-ApproveA' }),
    ).toBe(false)
    expect(
      isDisposableTestRequestArtifact({
        projectCode: 'PRJ-B11-DEMO',
      }),
    ).toBe(true)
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
