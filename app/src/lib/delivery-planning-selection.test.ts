import { describe, expect, it } from 'vitest'
import type { PlanningContext, ResourceCandidate } from './delivery-api'
import {
  nextSelectedResourceId,
  resolveProposedCompletion,
  resolveRecommendedResourceId,
} from './delivery-planning-selection'

function candidate(
  overrides: Partial<ResourceCandidate> &
    Pick<ResourceCandidate, 'resourceId' | 'name'>,
): ResourceCandidate {
  return {
    skill: 'OIC',
    proficiency: 'ADVANCED',
    dailyCapacity: 6,
    availableStartDate: '2026-11-30',
    proposedCompletionDate: '2026-12-28',
    workingDays: 20,
    allocatedHours: 120,
    workloadSummary: 'Available',
    goLiveFeasible: true,
    recommendationBasis: ['Earliest completion'],
    ...overrides,
  }
}

describe('resolveRecommendedResourceId', () => {
  const candidates = [
    candidate({ resourceId: 'riley', name: 'David Developer' }),
    candidate({
      resourceId: 'parker',
      name: 'Parker Singh',
      availableStartDate: '2026-12-15',
      proposedCompletionDate: '2027-01-12',
    }),
  ]

  it('uses deterministic top when AI guidance is missing', () => {
    const planning = {
      candidates,
      recommendation: null,
      selection: {
        selectedResourceId: null,
        recommendedResourceId: 'riley',
        requiresJustification: false,
        isAssigned: false,
      },
    } as Pick<PlanningContext, 'candidates' | 'recommendation' | 'selection'>

    expect(resolveRecommendedResourceId(planning)).toBe('riley')
  })

  it('ignores stale AI recommendation ids', () => {
    const planning = {
      candidates,
      recommendation: {
        id: 'rec-1',
        aiGenerationStatus: 'STALE',
        aiGenerationError: null,
        recommendedResourceId: 'parker',
        recommendationExplanation: 'Stale text',
        considerations: [],
        risksOrDependencies: [],
        promptVersion: 'delivery-planning-v1',
        model: 'test',
        generatedAt: null,
        candidateContextHash: 'hash',
      },
      selection: {
        selectedResourceId: null,
        recommendedResourceId: 'riley',
        requiresJustification: false,
        isAssigned: false,
      },
    } as Pick<PlanningContext, 'candidates' | 'recommendation' | 'selection'>

    expect(resolveRecommendedResourceId(planning)).toBe('riley')
  })

  it('uses fresh generated AI recommendation when still eligible', () => {
    const planning = {
      candidates,
      recommendation: {
        id: 'rec-1',
        aiGenerationStatus: 'GENERATED',
        aiGenerationError: null,
        recommendedResourceId: 'riley',
        recommendationExplanation: 'Fresh',
        considerations: [],
        risksOrDependencies: [],
        promptVersion: 'delivery-planning-v2',
        model: 'test',
        generatedAt: null,
        candidateContextHash: 'hash',
      },
      selection: {
        selectedResourceId: null,
        recommendedResourceId: 'riley',
        requiresJustification: false,
        isAssigned: false,
      },
    } as Pick<PlanningContext, 'candidates' | 'recommendation' | 'selection'>

    expect(resolveRecommendedResourceId(planning)).toBe('riley')
  })
})

describe('nextSelectedResourceId', () => {
  const candidates = [
    candidate({ resourceId: 'riley', name: 'David Developer' }),
    candidate({ resourceId: 'avery', name: 'Avery Chen' }),
  ]

  it('defaults to recommended when the PM has not picked', () => {
    expect(
      nextSelectedResourceId({
        previousSelectedId: null,
        recommendedId: 'riley',
        candidates,
        userPickedResource: false,
      }),
    ).toBe('riley')
  })

  it('preserves a deliberate alternative selection', () => {
    expect(
      nextSelectedResourceId({
        previousSelectedId: 'avery',
        recommendedId: 'riley',
        candidates,
        userPickedResource: true,
      }),
    ).toBe('avery')
  })

  it('falls back to recommended when deliberate pick is no longer eligible', () => {
    expect(
      nextSelectedResourceId({
        previousSelectedId: 'gone',
        recommendedId: 'riley',
        candidates,
        userPickedResource: true,
      }),
    ).toBe('riley')
  })

  it('force-selects recommended when requested', () => {
    expect(
      nextSelectedResourceId({
        previousSelectedId: 'avery',
        recommendedId: 'riley',
        candidates,
        userPickedResource: true,
        forceSelectRecommended: true,
      }),
    ).toBe('riley')
  })
})

describe('resolveProposedCompletion', () => {
  it('never falls back to a non-selected recommendation', () => {
    expect(
      resolveProposedCompletion({
        previewCompletion: null,
        selectedCandidate: candidate({
          resourceId: 'avery',
          name: 'Avery Chen',
          proposedCompletionDate: '2027-01-20',
        }),
      }),
    ).toBe('2027-01-20')

    expect(
      resolveProposedCompletion({
        previewCompletion: '2026-12-28',
        selectedCandidate: candidate({
          resourceId: 'riley',
          name: 'David Developer',
          proposedCompletionDate: '2026-12-28',
        }),
      }),
    ).toBe('2026-12-28')
  })
})
