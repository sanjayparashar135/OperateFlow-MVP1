import { describe, expect, it } from 'vitest'
import { matchDeliveryResources } from './matching.js'
import {
  calculateSchedule,
  DEFAULT_DAILY_CAPACITY_HOURS,
  scheduleOverlapsBlocked,
} from './scheduling.js'
import {
  addWorkingDays,
  formatDateOnly,
  isWorkingDay,
  nextWorkingDay,
  toDateOnly,
} from './working-calendar.js'
import { validateDeliveryPlanningOutput } from './delivery-planning-schema.js'

describe('working calendar', () => {
  it('excludes weekends', () => {
    const saturday = toDateOnly('2026-11-28')
    expect(isWorkingDay(saturday)).toBe(false)
    expect(formatDateOnly(nextWorkingDay(saturday))).toBe('2026-11-30')
  })

  it('adds working days across weekends', () => {
    const start = toDateOnly('2026-11-30') // Monday
    // addWorkingDays advances N working days after the start day.
    expect(formatDateOnly(addWorkingDays(start, 4))).toBe('2026-12-04')
    expect(formatDateOnly(addWorkingDays(start, 5))).toBe('2026-12-07')
  })
})

describe('scheduling', () => {
  it('computes 20 working days for 120 hours at 6/day', () => {
    const schedule = calculateSchedule({
      effortHours: 120,
      dailyCapacityHours: DEFAULT_DAILY_CAPACITY_HOURS,
      earliestStart: '2026-11-30',
      blockedRanges: [],
    })
    expect(schedule?.workingDays).toBe(20)
  })

  it('handles partial final day effort', () => {
    const schedule = calculateSchedule({
      effortHours: 121,
      dailyCapacityHours: 6,
      earliestStart: '2026-11-30',
      blockedRanges: [],
    })
    expect(schedule?.workingDays).toBe(21)
  })

  it('skips blocked ranges and weekends', () => {
    const schedule = calculateSchedule({
      effortHours: 12,
      dailyCapacityHours: 6,
      earliestStart: '2026-11-30',
      blockedRanges: [{ startDate: '2026-11-30', endDate: '2026-12-01' }],
    })
    expect(schedule).not.toBeNull()
    expect(formatDateOnly(schedule!.startDate)).toBe('2026-12-02')
    expect(formatDateOnly(schedule!.endDate)).toBe('2026-12-03')
    expect(schedule!.workingDays).toBe(2)
  })
})

describe('resource matching', () => {
  const baseResources = [
    {
      id: 'r-available',
      displayName: 'Alpha Available',
      isActive: true,
      dailyCapacityHours: 6,
      skills: [
        { technology: 'OIC' as const, proficiency: 'ADVANCED' as const },
        { technology: 'OMFT' as const, proficiency: 'ADVANCED' as const },
      ],
      blockedRanges: [],
    },
    {
      id: 'r-busy',
      displayName: 'Beta Busy',
      isActive: true,
      dailyCapacityHours: 6,
      skills: [{ technology: 'OIC' as const, proficiency: 'ADVANCED' as const }],
      blockedRanges: [{ startDate: '2026-11-30', endDate: '2026-12-24' }],
    },
    {
      id: 'r-inactive',
      displayName: 'Inactive',
      isActive: false,
      dailyCapacityHours: 6,
      skills: [{ technology: 'OIC' as const, proficiency: 'ADVANCED' as const }],
      blockedRanges: [],
    },
    {
      id: 'r-omft',
      displayName: 'Gamma OMFT',
      isActive: true,
      dailyCapacityHours: 6,
      skills: [{ technology: 'OMFT' as const, proficiency: 'ADVANCED' as const }],
      blockedRanges: [],
    },
  ]

  it('matches OIC skill and excludes inactive/omft-only', () => {
    const candidates = matchDeliveryResources({
      technology: 'OIC',
      effortHours: 12,
      earliestStart: '2026-11-30',
      targetGoLiveDate: '2027-06-01',
      resources: baseResources,
    })
    expect(candidates.map((c) => c.resourceId)).toEqual([
      'r-available',
      'r-busy',
    ])
  })

  it('matches OMFT including dual-skilled', () => {
    const candidates = matchDeliveryResources({
      technology: 'OMFT',
      effortHours: 12,
      earliestStart: '2026-11-30',
      resources: baseResources,
    })
    expect(candidates.map((c) => c.resourceId)).toEqual([
      'r-available',
      'r-omft',
    ])
  })

  it('ranks earlier completion and go-live feasibility first', () => {
    const candidates = matchDeliveryResources({
      technology: 'OIC',
      effortHours: 12,
      earliestStart: '2026-11-30',
      targetGoLiveDate: '2026-12-05',
      resources: baseResources,
    })
    expect(candidates[0]?.resourceId).toBe('r-available')
    expect(candidates[0]?.goLiveFeasible).toBe(true)
    expect(candidates[1]?.goLiveFeasible).toBe(false)
  })

  it('changes recommendation when availability changes', () => {
    const first = matchDeliveryResources({
      technology: 'OIC',
      effortHours: 12,
      earliestStart: '2026-11-30',
      targetGoLiveDate: '2026-12-05',
      resources: baseResources,
    })
    expect(first[0]?.resourceId).toBe('r-available')

    const blockedAvailable = baseResources.map((r) =>
      r.id === 'r-available'
        ? {
            ...r,
            blockedRanges: [
              { startDate: '2026-11-30', endDate: '2027-01-15' },
            ],
          }
        : r,
    )
    const second = matchDeliveryResources({
      technology: 'OIC',
      effortHours: 12,
      earliestStart: '2026-11-30',
      targetGoLiveDate: '2026-12-05',
      resources: blockedAvailable,
    })
    expect(second[0]?.resourceId).toBe('r-busy')
  })

  it('supports TBD go-live without inventing a target', () => {
    const candidates = matchDeliveryResources({
      technology: 'OIC',
      effortHours: 6,
      earliestStart: '2026-11-30',
      targetGoLiveDate: null,
      resources: baseResources,
    })
    expect(candidates[0]?.goLiveFeasible).toBe(true)
  })

  it('returns empty when no suitable resource', () => {
    const candidates = matchDeliveryResources({
      technology: 'OIC',
      effortHours: 6,
      earliestStart: '2026-11-30',
      resources: [baseResources[2]!],
    })
    expect(candidates).toHaveLength(0)
  })
})

describe('delivery planning output validation', () => {
  it('rejects invented resource ids', () => {
    const result = validateDeliveryPlanningOutput(
      {
        recommendedResourceId: 'not-real',
        recommendationExplanation: 'Use this person',
        considerations: ['Skill match'],
        risksOrDependencies: [],
      },
      ['r-available'],
    )
    expect(result.ok).toBe(false)
  })

  it('accepts eligible resource ids', () => {
    const result = validateDeliveryPlanningOutput(
      {
        recommendedResourceId: 'r-available',
        recommendationExplanation: 'Available with matching advanced OIC skill.',
        considerations: ['Can start immediately'],
        risksOrDependencies: ['Confirm environment access'],
      },
      ['r-available'],
    )
    expect(result.ok).toBe(true)
  })
})

describe('assignment conflict detection helpers', () => {
  it('detects overlapping blocked ranges for concurrent reservation prevention', () => {
    expect(
      scheduleOverlapsBlocked('2026-11-30', '2026-12-10', [
        { startDate: '2026-12-05', endDate: '2026-12-08' },
      ]),
    ).toBe(true)
    expect(
      scheduleOverlapsBlocked('2026-11-30', '2026-12-03', [
        { startDate: '2026-12-05', endDate: '2026-12-08' },
      ]),
    ).toBe(false)
  })
})
