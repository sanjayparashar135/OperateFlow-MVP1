import { describe, expect, it } from 'vitest'
import { routeIntent } from './orchestrator.js'
import type { IntentClassification } from './schemas.js'

function intent(
  value: IntentClassification['intent'],
  generalResponse: string | null = null,
): IntentClassification {
  return {
    intent: value,
    confidence: 0.9,
    rationale: 'test',
    targetsExistingFlowKey: null,
    mentionsNewFlow: false,
    generalResponse,
  }
}

describe('intelligent router', () => {
  it('routes requirement and review intents to IntelligentIntakeAgent', () => {
    expect(routeIntent(intent('new_requirement'))).toBe('intake_turn')
    expect(routeIntent(intent('additional_information'))).toBe('intake_turn')
    expect(routeIntent(intent('correction'))).toBe('intake_turn')
    expect(routeIntent(intent('review_request'))).toBe('intake_turn')
    expect(routeIntent(intent('clarification_question'))).toBe('intake_turn')
  })

  it('routes process questions with generalResponse without intake template work', () => {
    expect(
      routeIntent(intent('process_question', 'Intake gathers business requirements.')),
    ).toBe('general')
    expect(routeIntent(intent('process_question', null))).toBe('intake_turn')
    expect(routeIntent(intent('unrelated', 'Please share a requirement.'))).toBe(
      'unrelated',
    )
  })

  it('keeps routing deterministic for requirement intents', () => {
    const decision = routeIntent(intent('new_requirement'))
    expect(decision).toBe('intake_turn')
    expect(routeIntent(intent('new_requirement'))).toBe(decision)
  })
})
