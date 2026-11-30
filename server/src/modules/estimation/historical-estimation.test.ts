import { describe, expect, it } from 'vitest'
import {
  calculateHistoricalStatistics,
  categoryLabelFor,
  isClassificationResolved,
  parseHistoricalSnapshot,
  roundHours,
  type HistoricalJiraRecord,
} from './historical.js'
import {
  hoursDifferFromBaseline,
  requesterVisibleIndicative,
  snapshotReferenceIssueKeys,
  snapshotsMatchClassification,
} from './baseline-service.js'
import {
  joinBulletLines,
  validateRequestAssessmentOutput,
} from './assessment-agent.js'
import { sumBreakdown, type EstimationBreakdown } from './categories.js'

function sampleBreakdown(
  overrides: Partial<EstimationBreakdown> = {},
): EstimationBreakdown {
  return {
    discovery: 2,
    development: 8,
    sit: 3,
    uat: 2,
    production: 1,
    ...overrides,
  }
}

function sampleHistorical(
  overrides: Partial<HistoricalJiraRecord> = {},
): HistoricalJiraRecord {
  const breakdown = overrides.estimationBreakdown ?? sampleBreakdown()
  return {
    id: overrides.id ?? 'hist-1',
    issueKey: overrides.issueKey ?? 'JIRA-1001',
    summary: overrides.summary ?? 'Maximo work order sync',
    platform: overrides.platform ?? 'OIC',
    requestType: overrides.requestType ?? 'NEW',
    requirementDescription:
      overrides.requirementDescription ?? 'Sync work orders to SAP',
    acceptanceCriteria: overrides.acceptanceCriteria ?? '',
    estimatedEffortHours:
      overrides.estimatedEffortHours ?? sumBreakdown(breakdown),
    estimationBreakdown: breakdown,
    relevanceScore: 0,
    finalizedAt: overrides.finalizedAt ?? new Date('2026-01-15T00:00:00Z'),
    assessmentId: overrides.assessmentId ?? 'assess-1',
    flowId: overrides.flowId ?? 'flow-1',
    requestId: overrides.requestId ?? 'req-1',
  }
}

describe('historical estimation matching helpers', () => {
  it('resolves only the four supported categories', () => {
    expect(isClassificationResolved('OIC', 'NEW')).toBe(true)
    expect(isClassificationResolved('OIC', 'ENHANCEMENT')).toBe(true)
    expect(isClassificationResolved('OMFT', 'NEW')).toBe(true)
    expect(isClassificationResolved('OMFT', 'ENHANCEMENT')).toBe(true)
    expect(isClassificationResolved('UNKNOWN', 'NEW')).toBe(false)
    expect(isClassificationResolved('OIC', 'UNKNOWN')).toBe(false)
    expect(categoryLabelFor('OIC', 'NEW')).toBe('OIC + New Development')
    expect(categoryLabelFor('OMFT', 'ENHANCEMENT')).toBe('OMFT + Enhancement')
    expect(categoryLabelFor('UNKNOWN', 'NEW')).toBeNull()
  })

  it('handles zero through three-plus references with consistent rounding', () => {
    expect(calculateHistoricalStatistics([]).count).toBe(0)
    expect(calculateHistoricalStatistics([]).averageTotal).toBe(0)

    const one = [sampleHistorical()]
    expect(calculateHistoricalStatistics(one).count).toBe(1)
    expect(calculateHistoricalStatistics(one).averageTotal).toBe(16)
    expect(calculateHistoricalStatistics(one).minTotal).toBe(16)
    expect(calculateHistoricalStatistics(one).maxTotal).toBe(16)

    const two = [
      sampleHistorical({
        id: 'a',
        issueKey: 'JIRA-1',
        estimationBreakdown: sampleBreakdown({
          discovery: 2,
          development: 4,
          sit: 2,
          uat: 1,
          production: 1,
        }),
      }),
      sampleHistorical({
        id: 'b',
        issueKey: 'JIRA-2',
        estimationBreakdown: sampleBreakdown({
          discovery: 4,
          development: 8,
          sit: 4,
          uat: 2,
          production: 2,
        }),
      }),
    ]
    const twoStats = calculateHistoricalStatistics(two)
    expect(twoStats.count).toBe(2)
    expect(twoStats.averageByCategory.discovery).toBe(3)
    expect(twoStats.averageTotal).toBe(
      roundHours(sumBreakdown(twoStats.averageByCategory)),
    )

    const three = [
      ...two,
      sampleHistorical({
        id: 'c',
        issueKey: 'JIRA-3',
        estimationBreakdown: sampleBreakdown({
          discovery: 6,
          development: 12,
          sit: 6,
          uat: 3,
          production: 3,
        }),
      }),
    ]
    const threeStats = calculateHistoricalStatistics(three)
    expect(threeStats.count).toBe(3)
    expect(threeStats.averageTotal).toBe(20)
    expect(threeStats.minTotal).toBe(10)
    expect(threeStats.maxTotal).toBe(30)
  })

  it('preserves valid zero-hour phases in averages', () => {
    const records = [
      sampleHistorical({
        estimationBreakdown: sampleBreakdown({ discovery: 0, development: 10 }),
      }),
      sampleHistorical({
        id: '2',
        issueKey: 'JIRA-2',
        estimationBreakdown: sampleBreakdown({ discovery: 0, development: 20 }),
      }),
    ]
    const stats = calculateHistoricalStatistics(records)
    expect(stats.averageByCategory.discovery).toBe(0)
    expect(stats.averageByCategory.development).toBe(15)
  })

  it('detects phase-level differences even when totals match', () => {
    const baseline = parseHistoricalSnapshot({
      calculatedAt: new Date().toISOString(),
      platform: 'OIC',
      requestType: 'NEW',
      categoryLabel: 'OIC + New Development',
      referenceCount: 1,
      referenceIds: [],
      referenceIssueKeys: ['JIRA-1'],
      references: [],
      averageByCategory: sampleBreakdown({
        discovery: 10,
        development: 10,
        sit: 10,
        uat: 10,
        production: 10,
      }),
      averageTotal: 50,
      minTotal: 50,
      maxTotal: 50,
    })
    expect(
      hoursDifferFromBaseline(
        {
          discoveryHours: 5,
          developmentHours: 15,
          sitHours: 10,
          uatHours: 10,
          productionHours: 10,
        },
        baseline,
      ),
    ).toBe(true)
    expect(
      hoursDifferFromBaseline(
        {
          discoveryHours: 10,
          developmentHours: 10,
          sitHours: 10,
          uatHours: 10,
          productionHours: 10,
        },
        baseline,
      ),
    ).toBe(false)
    expect(
      hoursDifferFromBaseline(
        {
          discoveryHours: 10,
          developmentHours: 10,
          sitHours: 10,
          uatHours: 10,
          productionHours: 10,
        },
        null,
      ),
    ).toBe(false)
  })

  it('matches classification snapshots for reuse', () => {
    const snap = parseHistoricalSnapshot({
      calculatedAt: '2026-01-01T00:00:00.000Z',
      platform: 'OMFT',
      requestType: 'ENHANCEMENT',
      categoryLabel: 'OMFT + Enhancement',
      referenceCount: 1,
      referenceIds: ['x'],
      referenceIssueKeys: ['JIRA-1'],
      references: [],
      averageByCategory: sampleBreakdown(),
      averageTotal: 16,
      minTotal: 16,
      maxTotal: 16,
    })
    expect(snapshotsMatchClassification(snap, 'OMFT', 'ENHANCEMENT')).toBe(true)
    expect(snapshotsMatchClassification(snap, 'OIC', 'ENHANCEMENT')).toBe(false)
  })
})

describe('RequestAssessmentAgent output validation', () => {
  it('accepts qualitative structured output', () => {
    const result = validateRequestAssessmentOutput({
      solutionApproach: 'Use OIC to sync Maximo assets nightly into ERP.',
      assumptions: ['Source system exposes a stable REST API'],
      dependencies: ['Business confirmation of attribute set'],
      risks: ['Mapping gaps may require follow-up'],
    })
    expect(result.ok).toBe(true)
  })

  it('rejects effort-hour recommendations', () => {
    const result = validateRequestAssessmentOutput({
      solutionApproach: 'Estimate about 40 hours for development.',
      assumptions: [],
      dependencies: [],
      risks: [],
    })
    expect(result.ok).toBe(false)
  })

  it('formats bullet lines consistently', () => {
    expect(joinBulletLines(['One', '- Two', ''])).toBe('- One\n- Two')
  })
})

describe('requester indicative projection', () => {
  const snapshot = {
    calculatedAt: '2026-03-01T00:00:00.000Z',
    platform: 'OIC',
    requestType: 'NEW',
    categoryLabel: 'OIC + New Development',
    referenceCount: 2,
    referenceIds: ['a', 'b'],
    referenceIssueKeys: ['JIRA-1', 'JIRA-2'],
    references: [
      {
        issueKey: 'JIRA-1',
        summary: 'INT-001: Flow A',
        platform: 'OIC',
        requestType: 'NEW',
        finalizedAt: null,
        totalHours: 20,
        phaseHours: sampleBreakdown(),
      },
      {
        issueKey: 'JIRA-2',
        summary: 'INT-001: Flow B',
        platform: 'OIC',
        requestType: 'NEW',
        finalizedAt: null,
        totalHours: 30,
        phaseHours: sampleBreakdown(),
      },
    ],
    averageByCategory: sampleBreakdown(),
    averageTotal: 25,
    minTotal: 20,
    maxTotal: 30,
  }

  it('exposes only issue key, business title and approved hours per reference', () => {
    const projected = requesterVisibleIndicative(
      snapshot,
      new Map([['JIRA-1', 'Maximo Asset Sync']]),
    )
    expect(projected?.references).toEqual([
      { issueKey: 'JIRA-1', title: 'Maximo Asset Sync', totalHours: 20 },
      { issueKey: 'JIRA-2', title: null, totalHours: 30 },
    ])
    expect(projected?.averageTotal).toBe(25)
  })

  it('collects reference issue keys from persisted snapshots', () => {
    expect(snapshotReferenceIssueKeys(snapshot)).toEqual(['JIRA-1', 'JIRA-2'])
    expect(snapshotReferenceIssueKeys(null)).toEqual([])
  })
})
