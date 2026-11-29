import type {
  FlowRequestType,
  IntegrationPlatform,
} from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  ESTIMATION_CATEGORIES,
  type EstimationBreakdown,
  emptyBreakdown,
  sumBreakdown,
} from './categories.js'

export interface HistoricalJiraRecord {
  id: string
  issueKey: string
  summary: string
  platform: IntegrationPlatform
  requestType: FlowRequestType
  requirementDescription: string
  acceptanceCriteria: string
  estimatedEffortHours: number
  estimationBreakdown: EstimationBreakdown
  relevanceScore: number
  finalizedAt: Date | null
}

export interface HistoricalStatistics {
  count: number
  averageTotal: number
  medianTotal: number
  averageByCategory: EstimationBreakdown
  minTotal: number
  maxTotal: number
}

function asBreakdown(value: unknown): EstimationBreakdown | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const result = emptyBreakdown()
  for (const category of ESTIMATION_CATEGORIES) {
    const raw = record[category.key]
    const num = typeof raw === 'number' ? raw : Number(raw)
    if (!Number.isFinite(num) || num < 0) return null
    result[category.key] = num
  }
  return result
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/g)
      .filter((token) => token.length >= 3),
  )
}

function relevanceScore(
  candidate: {
    summary: string
    requirementDescription: string
    acceptanceCriteria: string
  },
  query: {
    summary: string
    requirementDescription: string
    acceptanceCriteria: string
  },
): number {
  const candidateTokens = tokenize(
    `${candidate.summary} ${candidate.requirementDescription} ${candidate.acceptanceCriteria}`,
  )
  const queryTokens = tokenize(
    `${query.summary} ${query.requirementDescription} ${query.acceptanceCriteria}`,
  )
  if (queryTokens.size === 0) return 0
  let overlap = 0
  for (const token of queryTokens) {
    if (candidateTokens.has(token)) overlap += 1
  }
  return overlap / queryTokens.size
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1]! + sorted[mid]!) / 2
  }
  return sorted[mid]!
}

export function calculateHistoricalStatistics(
  records: HistoricalJiraRecord[],
): HistoricalStatistics {
  if (records.length === 0) {
    return {
      count: 0,
      averageTotal: 0,
      medianTotal: 0,
      averageByCategory: emptyBreakdown(),
      minTotal: 0,
      maxTotal: 0,
    }
  }

  const totals = records.map((r) => r.estimatedEffortHours)
  const sums = emptyBreakdown()
  for (const record of records) {
    for (const category of ESTIMATION_CATEGORIES) {
      sums[category.key] += record.estimationBreakdown[category.key]
    }
  }
  const averageByCategory = emptyBreakdown()
  for (const category of ESTIMATION_CATEGORIES) {
    averageByCategory[category.key] = Number(
      (sums[category.key] / records.length).toFixed(2),
    )
  }

  return {
    count: records.length,
    averageTotal: Number(
      (totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(2),
    ),
    medianTotal: Number(median(totals).toFixed(2)),
    averageByCategory,
    minTotal: Math.min(...totals),
    maxTotal: Math.max(...totals),
  }
}

/**
 * Deterministic comparable historical Jira selection.
 * Same platform + request type, finalized estimates only, keyword relevance ranking.
 */
export async function retrieveComparableHistoricalJira(
  prisma: PrismaClient,
  input: {
    excludeIssueId?: string
    platform: IntegrationPlatform
    requestType: FlowRequestType
    summary: string
    requirementDescription: string
    acceptanceCriteria: string
    limit?: number
  },
): Promise<HistoricalJiraRecord[]> {
  const limit = input.limit ?? 10

  const candidates = await prisma.jiraStg.findMany({
    where: {
      platform: input.platform,
      requestType: input.requestType,
      estimatedEffortHours: { not: null },
      assessment: { is: { status: 'FINALIZED' } },
      request: { isEvaluation: false },
      ...(input.excludeIssueId
        ? { id: { not: input.excludeIssueId } }
        : {}),
    },
    include: {
      assessment: {
        select: { status: true, finalizedAt: true },
      },
    },
    orderBy: { updatedAt: 'desc' },
    take: 100,
  })

  const scored: HistoricalJiraRecord[] = []
  const seenKeys = new Set<string>()

  for (const candidate of candidates) {
    if (seenKeys.has(candidate.issueKey)) continue
    const breakdown = asBreakdown(candidate.estimationBreakdown)
    if (!breakdown) continue
    if (
      candidate.estimatedEffortHours == null ||
      candidate.estimatedEffortHours < 0
    ) {
      continue
    }
    // Reject totals that don't match breakdown (invalid estimates).
    const expected = sumBreakdown(breakdown)
    if (
      Math.abs(expected - candidate.estimatedEffortHours) > 0.01
    ) {
      continue
    }

    seenKeys.add(candidate.issueKey)
    scored.push({
      id: candidate.id,
      issueKey: candidate.issueKey,
      summary: candidate.summary,
      platform: candidate.platform,
      requestType: candidate.requestType,
      requirementDescription: candidate.requirementDescription,
      acceptanceCriteria: candidate.acceptanceCriteria,
      estimatedEffortHours: candidate.estimatedEffortHours,
      estimationBreakdown: breakdown,
      relevanceScore: relevanceScore(
        {
          summary: candidate.summary,
          requirementDescription: candidate.requirementDescription,
          acceptanceCriteria: candidate.acceptanceCriteria,
        },
        {
          summary: input.summary,
          requirementDescription: input.requirementDescription,
          acceptanceCriteria: input.acceptanceCriteria,
        },
      ),
      finalizedAt: candidate.assessment?.finalizedAt ?? null,
    })
  }

  scored.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) {
      return b.relevanceScore - a.relevanceScore
    }
    const aTime = a.finalizedAt?.getTime() ?? 0
    const bTime = b.finalizedAt?.getTime() ?? 0
    return bTime - aTime
  })

  return scored.slice(0, limit)
}
