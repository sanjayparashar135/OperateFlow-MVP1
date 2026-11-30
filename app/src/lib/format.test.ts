import { describe, expect, it } from 'vitest'
import { formatHours, formatHoursLabel } from './format'

describe('formatHours', () => {
  it('rounds floating-point artifacts to one decimal', () => {
    expect(formatHours(21.299999999999997)).toBe('21.3')
    expect(formatHours(118.7)).toBe('118.7')
    expect(formatHours(140)).toBe('140')
  })

  it('formats hour labels consistently', () => {
    expect(formatHoursLabel(21.299999999999997)).toBe('21.3h')
    expect(formatHoursLabel(null)).toBe('—')
  })
})
