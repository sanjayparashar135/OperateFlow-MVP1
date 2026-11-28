import { describe, expect, it } from 'vitest'
import { GREETING_RESPONSE, isStandaloneGreeting } from './greetings.js'

describe('standalone greeting detection', () => {
  it('matches obvious standalone greetings', () => {
    for (const message of [
      'Hi',
      'Hello',
      'Hey',
      'Good morning',
      'good afternoon!',
      'Hey.',
    ]) {
      expect(isStandaloneGreeting(message)).toBe(true)
    }
  })

  it('does not classify substantive requirements as greetings', () => {
    for (const message of [
      'Hi, I need an Asset Management Modernization integration',
      'Hello team — source is Maximo and target is Oracle ERP',
      'Hey can you set priority to High',
      'Project name is Hello World modernization',
      'hi@example.com needs access',
      'Good morning kickoff for OIC flow',
    ]) {
      expect(isStandaloneGreeting(message)).toBe(false)
    }
  })

  it('exposes a natural greeting response', () => {
    expect(GREETING_RESPONSE.toLowerCase()).toContain('hi')
    expect(GREETING_RESPONSE.toLowerCase()).toContain('work on')
  })
})
