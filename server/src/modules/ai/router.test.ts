import { describe, expect, it } from 'vitest'
import { routeIntent } from './orchestrator.js'
import type { IntentClassification } from './schemas.js'

function intent(
  value: IntentClassification['intent'],
): IntentClassification {
  return {
    intent: value,
    confidence: 0.9,
    rationale: 'test',
    targetsExistingFlowKey: null,
    mentionsNewFlow: false,
  }
}

describe('intelligent router', () => {
  it('routes requirement intents to intake turn processing', () => {
    expect(routeIntent(intent('new_requirement'))).toBe('intake_turn')
    expect(routeIntent(intent('additional_information'))).toBe('intake_turn')
    expect(routeIntent(intent('correction'))).toBe('intake_turn')
  })

  it('routes review and assistance without extraction', () => {
    expect(routeIntent(intent('review_request'))).toBe('review')
    expect(routeIntent(intent('process_question'))).toBe('assistance')
    expect(routeIntent(intent('clarification_question'))).toBe('assistance')
    expect(routeIntent(intent('unrelated'))).toBe('unrelated')
  })
})
