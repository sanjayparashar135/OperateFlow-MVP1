import { afterAll, describe, expect, it } from 'vitest'
import type { Env } from '../../config/env.js'
import { createPrismaClient } from '../../db/prisma.js'
import { deriveProjectStatus } from '../lifecycle/status.js'
import {
  calculateHistoricalStatistics,
  retrieveComparableHistoricalJira,
  type HistoricalJiraRecord,
} from './historical.js'
import { validateEstimationAgentOutput } from './estimation-agent.js'
import {
  sumBreakdown,
  validateBreakdownHours,
  type EstimationBreakdown,
} from './categories.js'

const testEnv: Env = {
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: 3001,
  DATABASE_URL:
    process.env.DATABASE_URL ??
    'postgresql://operateflow:operateflow_dev_password@127.0.0.1:5432/operateflow?schema=public',
  LOG_LEVEL: 'silent',
  CORS_ORIGIN: 'http://127.0.0.1:5173',
  SESSION_SECRET: 'test-session-secret-operateflow-32chars!!',
  SESSION_TTL_HOURS: 12,
  COOKIE_SECURE: false,
  AUTH_MODE: 'local',
  OPENAI_API_KEY: '',
  OPENAI_PRIMARY_MODEL: 'gpt-6.2-sol',
  OPENAI_CLASSIFIER_MODEL: 'gpt-6-luna',
  OPENAI_REASONING_EFFORT: 'low',
  OPENAI_CLASSIFIER_REASONING_EFFORT: 'none',
  OPENAI_MAX_OUTPUT_TOKENS: 1800,
  OPENAI_TIMEOUT_MS: 60000,
  OPENAI_MAX_RETRIES: 1,
  OPENAI_USD_TO_CAD: 1.39,
}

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
    acceptanceCriteria:
      overrides.acceptanceCriteria ?? 'Orders appear in SAP within 5 minutes',
    estimatedEffortHours:
      overrides.estimatedEffortHours ?? sumBreakdown(breakdown),
    estimationBreakdown: breakdown,
    relevanceScore: overrides.relevanceScore ?? 0.5,
    finalizedAt: overrides.finalizedAt ?? new Date('2026-01-15T00:00:00Z'),
    assessmentId: overrides.assessmentId ?? 'assess-1',
    flowId: overrides.flowId ?? 'flow-1',
    requestId: overrides.requestId ?? 'req-1',
  }
}

describe('estimation unit helpers', () => {
  it('validateBreakdownHours requireAll rejects missing categories', () => {
    const incomplete = validateBreakdownHours(
      { discovery: 1, development: 2 },
      { requireAll: true },
    )
    expect(incomplete.ok).toBe(false)
    if (!incomplete.ok) {
      expect(incomplete.errors.length).toBeGreaterThanOrEqual(3)
    }

    const complete = validateBreakdownHours(sampleBreakdown(), {
      requireAll: true,
    })
    expect(complete.ok).toBe(true)
    if (complete.ok) {
      expect(complete.breakdown).toEqual(sampleBreakdown())
    }
  })

  it('validateBreakdownHours rejects negative hours', () => {
    const result = validateBreakdownHours(
      { ...sampleBreakdown(), sit: -1 },
      { requireAll: true },
    )
    expect(result.ok).toBe(false)
  })

  it('sumBreakdown totals all five categories', () => {
    expect(sumBreakdown(sampleBreakdown())).toBe(16)
    expect(
      sumBreakdown({
        discovery: 0,
        development: 0,
        sit: 0,
        uat: 0,
        production: 0,
      }),
    ).toBe(0)
  })

  it('deriveProjectStatus maps flow assessment lifecycle', () => {
    expect(deriveProjectStatus([])).toBe('SUBMITTED')
    expect(
      deriveProjectStatus(['PENDING_ASSESSMENT', 'PENDING_ASSESSMENT']),
    ).toBe('SUBMITTED')
    expect(
      deriveProjectStatus([
        'ASSESSMENT_IN_PROGRESS',
        'PENDING_ASSESSMENT',
      ]),
    ).toBe('ASSESSMENT_IN_PROGRESS')
    expect(
      deriveProjectStatus(['ESTIMATED', 'PENDING_ASSESSMENT']),
    ).toBe('PARTIALLY_ESTIMATED')
    expect(deriveProjectStatus(['ESTIMATED', 'ESTIMATED'])).toBe(
      'AWAITING_REQUESTER_APPROVAL',
    )
    expect(deriveProjectStatus(['ESTIMATED'])).toBe(
      'AWAITING_REQUESTER_APPROVAL',
    )
    expect(
      deriveProjectStatus(['ESTIMATED'], 'READY_FOR_DELIVERY_PLANNING'),
    ).toBe('READY_FOR_DELIVERY_PLANNING')
    expect(deriveProjectStatus(['ESTIMATED'], 'WITHDRAWN')).toBe('WITHDRAWN')
    expect(
      deriveProjectStatus(
        ['ESTIMATED', 'ASSESSMENT_IN_PROGRESS'],
        'REASSESSMENT_IN_PROGRESS',
      ),
    ).toBe('REASSESSMENT_IN_PROGRESS')
  })

  it('validateEstimationAgentOutput rejects invented Jira keys', () => {
    const historical = [
      sampleHistorical({ issueKey: 'JIRA-2001' }),
      sampleHistorical({ issueKey: 'JIRA-2002', id: 'hist-2' }),
    ]

    const rejected = validateEstimationAgentOutput(
      {
        suggestedHours: sampleBreakdown(),
        rationale: 'Based on comparable integrations',
        supportingJiraKeys: ['JIRA-2001', 'JIRA-9999'],
        assumptions: ['Stable APIs'],
        limitations: ['No OMFT comparables'],
        uncertaintyOrRanges: '±20%',
      },
      historical,
    )
    expect(rejected.ok).toBe(false)
    if (!rejected.ok) {
      expect(
        rejected.errors.some((error) =>
          error.includes('Invented or unknown Jira reference'),
        ),
      ).toBe(true)
    }

    const accepted = validateEstimationAgentOutput(
      {
        suggestedHours: sampleBreakdown(),
        rationale: 'Based on JIRA-2001',
        supportingJiraKeys: ['JIRA-2001', 'JIRA-2001'],
        assumptions: [],
        limitations: [],
        uncertaintyOrRanges: 'Low',
      },
      historical,
    )
    expect(accepted.ok).toBe(true)
    if (accepted.ok) {
      expect(accepted.result.supportingJiraKeys).toEqual(['JIRA-2001'])
      expect(accepted.total).toBe(16)
    }
  })

  it('calculateHistoricalStatistics aggregates totals and categories', () => {
    const empty = calculateHistoricalStatistics([])
    expect(empty.count).toBe(0)
    expect(empty.averageTotal).toBe(0)
    expect(empty.medianTotal).toBe(0)

    const records = [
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
        estimatedEffortHours: 10,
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
        estimatedEffortHours: 20,
      }),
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
        estimatedEffortHours: 30,
      }),
    ]

    const stats = calculateHistoricalStatistics(records)
    expect(stats.count).toBe(3)
    expect(stats.averageTotal).toBe(20)
    expect(stats.medianTotal).toBe(20)
    expect(stats.minTotal).toBe(10)
    expect(stats.maxTotal).toBe(30)
    expect(stats.averageByCategory.discovery).toBe(4)
    expect(stats.averageByCategory.development).toBe(8)
  })
})

describe('retrieveComparableHistoricalJira (brief DB)', () => {
  const prisma = createPrismaClient(testEnv.DATABASE_URL)

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('returns an array for a deterministic query against live Postgres', async () => {
    const results = await retrieveComparableHistoricalJira(prisma, {
      platform: 'OIC',
      requestType: 'NEW',
      summary: 'unlikely-unique-token-xyz-estimation-test',
      requirementDescription: 'no matching historical content expected',
      acceptanceCriteria: 'n/a',
      limit: 5,
    })
    expect(Array.isArray(results)).toBe(true)
    expect(results.length).toBeLessThanOrEqual(5)
    for (const record of results) {
      expect(record.platform).toBe('OIC')
      expect(record.requestType).toBe('NEW')
      expect(record.estimatedEffortHours).toBeGreaterThanOrEqual(0)
      expect(sumBreakdown(record.estimationBreakdown)).toBeCloseTo(
        record.estimatedEffortHours,
        1,
      )
    }
  })
})
