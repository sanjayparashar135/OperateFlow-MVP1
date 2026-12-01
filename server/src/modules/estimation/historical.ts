import type {
  FlowRequestType,
  IntegrationPlatform,
} from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import { isBrowserValidationFixture } from '../demo-data/test-artifacts.js'
import {
  ESTIMATION_CATEGORIES,
  type EstimationBreakdown,
  emptyBreakdown,
  sumBreakdown,
} from './categories.js'

/** Maximum historical references used for estimation averages. */
export const HISTORICAL_REFERENCE_LIMIT = 3

export interface HistoricalJiraRecord {
  id: string
  issueKey: string
  summary: string
  platform: IntegrationPlatform
  requestType: FlowRequestType
  /** Business / requirement text for RequestAssessmentAgent context. */
  requirementDescription: string
  /** Legacy field retained for backward-compatible callers; may be empty. */
  acceptanceCriteria: string
  /** Optional assessment narrative for internal AI context only. */
  solutionApproach?: string
  assumptions?: string
  dependencies?: string
  risksConstraints?: string
  estimatedEffortHours: number
  estimationBreakdown: EstimationBreakdown
  /** @deprecated Keyword relevance removed; always 0 for compatibility. */
  relevanceScore: number
  finalizedAt: Date | null
  assessmentId: string
  flowId: string
  requestId: string
}

export interface HistoricalStatistics {
  count: number
  averageTotal: number
  medianTotal: number
  averageByCategory: EstimationBreakdown
  minTotal: number
  maxTotal: number
}

export interface HistoricalEstimationResult {
  available: boolean
  classificationResolved: boolean
  platform: IntegrationPlatform | null
  requestType: FlowRequestType | null
  categoryLabel: string | null
  message: string | null
  records: HistoricalJiraRecord[]
  statistics: HistoricalStatistics
  /** Snapshot-ready payload for persistence / provenance. */
  snapshot: HistoricalEstimationSnapshot | null
}

export interface HistoricalEstimationSnapshot {
  calculatedAt: string
  platform: IntegrationPlatform
  requestType: FlowRequestType
  categoryLabel: string
  referenceCount: number
  referenceIds: string[]
  referenceIssueKeys: string[]
  references: Array<{
    issueKey: string
    summary: string
    platform: IntegrationPlatform
    requestType: FlowRequestType
    finalizedAt: string | null
    totalHours: number
    phaseHours: EstimationBreakdown
  }>
  averageByCategory: EstimationBreakdown
  averageTotal: number
  minTotal: number
  maxTotal: number
}

export function categoryLabelFor(
  platform: IntegrationPlatform,
  requestType: FlowRequestType,
): string | null {
  if (platform === 'UNKNOWN' || requestType === 'UNKNOWN') return null
  const tech = platform
  const type =
    requestType === 'NEW' ? 'New Development' : 'Enhancement'
  return `${tech} + ${type}`
}

export function isClassificationResolved(
  platform: IntegrationPlatform,
  requestType: FlowRequestType,
): boolean {
  return platform !== 'UNKNOWN' && requestType !== 'UNKNOWN'
}

export function asBreakdown(value: unknown): EstimationBreakdown | null {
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

/** Round to one decimal place for consistent display/totals reconciliation. */
export function roundHours(value: number): number {
  return Number(value.toFixed(1))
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
    averageByCategory[category.key] = roundHours(
      sums[category.key] / records.length,
    )
  }

  const averageTotal = roundHours(
    ESTIMATION_CATEGORIES.reduce(
      (sum, category) => sum + averageByCategory[category.key],
      0,
    ),
  )

  return {
    count: records.length,
    averageTotal,
    medianTotal: roundHours(median(totals)),
    averageByCategory,
    minTotal: roundHours(Math.min(...totals)),
    maxTotal: roundHours(Math.max(...totals)),
  }
}

function buildSnapshot(
  platform: IntegrationPlatform,
  requestType: FlowRequestType,
  records: HistoricalJiraRecord[],
  statistics: HistoricalStatistics,
): HistoricalEstimationSnapshot {
  return {
    calculatedAt: new Date().toISOString(),
    platform,
    requestType,
    categoryLabel: categoryLabelFor(platform, requestType)!,
    referenceCount: records.length,
    referenceIds: records.map((r) => r.id),
    referenceIssueKeys: records.map((r) => r.issueKey),
    references: records.map((r) => ({
      issueKey: r.issueKey,
      summary: r.summary,
      platform: r.platform,
      requestType: r.requestType,
      finalizedAt: r.finalizedAt?.toISOString() ?? null,
      totalHours: r.estimatedEffortHours,
      phaseHours: r.estimationBreakdown,
    })),
    averageByCategory: statistics.averageByCategory,
    averageTotal: statistics.averageTotal,
    minTotal: statistics.minTotal,
    maxTotal: statistics.maxTotal,
  }
}

/**
 * Deterministic historical estimation matching.
 * Exact technology + request type; finalized flow assessments only;
 * latest up to three by finalization timestamp (issueKey tie-breaker).
 */
export async function retrieveHistoricalEstimates(
  prisma: PrismaClient,
  input: {
    platform: IntegrationPlatform
    requestType: FlowRequestType
    /** Exclude a single Jira staging row id. */
    excludeIssueId?: string
    /** Exclude all flows belonging to these request ids (current request). */
    excludeRequestIds?: string[]
    /** Exclude specific flow ids (current flow). */
    excludeFlowIds?: string[]
    limit?: number
  },
): Promise<HistoricalJiraRecord[]> {
  const limit = input.limit ?? HISTORICAL_REFERENCE_LIMIT

  if (!isClassificationResolved(input.platform, input.requestType)) {
    return []
  }

  const candidates = await prisma.jiraStg.findMany({
    where: {
      platform: input.platform,
      requestType: input.requestType,
      estimatedEffortHours: { not: null },
      assessment: { is: { status: 'FINALIZED' } },
      request: {
        isEvaluation: false,
        // Exclude withdrawn and in-revision packages from future suggestions.
        status: {
          notIn: [
            'WITHDRAWN',
            'REVISION_REQUESTED',
            'REASSESSMENT_IN_PROGRESS',
            'DRAFT',
          ],
        },
      },
      ...(input.excludeIssueId ? { id: { not: input.excludeIssueId } } : {}),
      ...(input.excludeRequestIds?.length
        ? { requestId: { notIn: input.excludeRequestIds } }
        : {}),
      ...(input.excludeFlowIds?.length
        ? { flowId: { notIn: input.excludeFlowIds } }
        : {}),
    },
    include: {
      request: { select: { id: true, projectValues: true } },
      assessment: {
        select: {
          id: true,
          status: true,
          estimationVersion: true,
          finalizedAt: true,
          discoveryHours: true,
          developmentHours: true,
          sitHours: true,
          uatHours: true,
          productionHours: true,
          totalHours: true,
          solutionApproach: true,
          assumptions: true,
          dependencies: true,
          risksConstraints: true,
        },
      },
    },
    take: 100,
  })

  const eligible: HistoricalJiraRecord[] = []
  const seenKeys = new Set<string>()
  // At most one latest finalized estimate per historical flow.
  const seenFlowIds = new Set<string>()

  for (const candidate of candidates) {
    if (isBrowserValidationFixture(candidate.request.projectValues)) continue
    if (seenKeys.has(candidate.issueKey)) continue
    if (seenFlowIds.has(candidate.flowId)) continue
    const assessment = candidate.assessment
    if (!assessment || assessment.status !== 'FINALIZED') continue
    if (!assessment.finalizedAt) continue

    // Prefer assessment phase hours (authoritative); fall back to Jira breakdown.
    let breakdown: EstimationBreakdown | null = null
    if (
      assessment.discoveryHours != null &&
      assessment.developmentHours != null &&
      assessment.sitHours != null &&
      assessment.uatHours != null &&
      assessment.productionHours != null
    ) {
      breakdown = {
        discovery: assessment.discoveryHours,
        development: assessment.developmentHours,
        sit: assessment.sitHours,
        uat: assessment.uatHours,
        production: assessment.productionHours,
      }
    } else {
      breakdown = asBreakdown(candidate.estimationBreakdown)
    }
    if (!breakdown) continue

    const totalFromPhases = sumBreakdown(breakdown)
    const persistedTotal =
      assessment.totalHours ?? candidate.estimatedEffortHours
    if (persistedTotal == null || persistedTotal < 0) continue
    if (Math.abs(totalFromPhases - persistedTotal) > 0.01) continue

    seenKeys.add(candidate.issueKey)
    seenFlowIds.add(candidate.flowId)
    eligible.push({
      id: candidate.id,
      issueKey: candidate.issueKey,
      summary: candidate.summary,
      platform: candidate.platform,
      requestType: candidate.requestType,
      requirementDescription: candidate.requirementDescription,
      acceptanceCriteria: candidate.acceptanceCriteria,
      solutionApproach: assessment.solutionApproach,
      assumptions: assessment.assumptions,
      dependencies: assessment.dependencies,
      risksConstraints: assessment.risksConstraints,
      estimatedEffortHours: totalFromPhases,
      estimationBreakdown: breakdown,
      relevanceScore: 0,
      finalizedAt: assessment.finalizedAt,
      assessmentId: assessment.id,
      flowId: candidate.flowId,
      requestId: candidate.requestId,
    })
  }

  // Latest finalization first; deterministic tie-breaker by issueKey desc.
  eligible.sort((a, b) => {
    const aTime = a.finalizedAt?.getTime() ?? 0
    const bTime = b.finalizedAt?.getTime() ?? 0
    if (bTime !== aTime) return bTime - aTime
    return b.issueKey.localeCompare(a.issueKey)
  })

  return eligible.slice(0, limit)
}

/**
 * @deprecated Use retrieveHistoricalEstimates. Kept for transitional callers.
 */
export async function retrieveComparableHistoricalJira(
  prisma: PrismaClient,
  input: {
    excludeIssueId?: string
    excludeRequestIds?: string[]
    excludeFlowIds?: string[]
    platform: IntegrationPlatform
    requestType: FlowRequestType
    summary?: string
    requirementDescription?: string
    acceptanceCriteria?: string
    limit?: number
  },
): Promise<HistoricalJiraRecord[]> {
  return retrieveHistoricalEstimates(prisma, {
    platform: input.platform,
    requestType: input.requestType,
    excludeIssueId: input.excludeIssueId,
    excludeRequestIds: input.excludeRequestIds,
    excludeFlowIds: input.excludeFlowIds,
    limit: input.limit ?? HISTORICAL_REFERENCE_LIMIT,
  })
}

/**
 * Full historical estimation calculation for a classified flow.
 * Server-owned and independently testable.
 */
export async function calculateHistoricalEstimation(
  prisma: PrismaClient,
  input: {
    platform: IntegrationPlatform
    requestType: FlowRequestType
    excludeIssueId?: string
    excludeRequestIds?: string[]
    excludeFlowIds?: string[]
  },
): Promise<HistoricalEstimationResult> {
  if (!isClassificationResolved(input.platform, input.requestType)) {
    return {
      available: false,
      classificationResolved: false,
      platform: input.platform,
      requestType: input.requestType,
      categoryLabel: null,
      message:
        'Historical estimation requires confirmed technology and request type.',
      records: [],
      statistics: calculateHistoricalStatistics([]),
      snapshot: null,
    }
  }

  const records = await retrieveHistoricalEstimates(prisma, {
    ...input,
    limit: HISTORICAL_REFERENCE_LIMIT,
  })
  const statistics = calculateHistoricalStatistics(records)
  const label = categoryLabelFor(input.platform, input.requestType)

  if (records.length === 0) {
    return {
      available: false,
      classificationResolved: true,
      platform: input.platform,
      requestType: input.requestType,
      categoryLabel: label,
      message:
        'No matching finalized historical estimates for this category. Enter hours manually.',
      records: [],
      statistics,
      snapshot: null,
    }
  }

  return {
    available: true,
    classificationResolved: true,
    platform: input.platform,
    requestType: input.requestType,
    categoryLabel: label,
    message:
      records.length === 1
        ? 'Based on 1 historical finalized estimate.'
        : `Based on ${records.length} previous finalized estimates.`,
    records,
    statistics,
    snapshot: buildSnapshot(
      input.platform,
      input.requestType,
      records,
      statistics,
    ),
  }
}

/** Parse a persisted snapshot JSON value. */
export function parseHistoricalSnapshot(
  value: unknown,
): HistoricalEstimationSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (
    typeof record.calculatedAt !== 'string' ||
    typeof record.platform !== 'string' ||
    typeof record.requestType !== 'string' ||
    typeof record.referenceCount !== 'number' ||
    !record.averageByCategory
  ) {
    return null
  }
  const averageByCategory = asBreakdown(record.averageByCategory)
  if (!averageByCategory) return null
  return {
    calculatedAt: record.calculatedAt,
    platform: record.platform as IntegrationPlatform,
    requestType: record.requestType as FlowRequestType,
    categoryLabel: String(record.categoryLabel ?? ''),
    referenceCount: record.referenceCount,
    referenceIds: Array.isArray(record.referenceIds)
      ? record.referenceIds.map(String)
      : [],
    referenceIssueKeys: Array.isArray(record.referenceIssueKeys)
      ? record.referenceIssueKeys.map(String)
      : [],
    references: Array.isArray(record.references)
      ? (record.references as HistoricalEstimationSnapshot['references'])
      : [],
    averageByCategory,
    averageTotal:
      typeof record.averageTotal === 'number'
        ? record.averageTotal
        : sumBreakdown(averageByCategory),
    minTotal: typeof record.minTotal === 'number' ? record.minTotal : 0,
    maxTotal: typeof record.maxTotal === 'number' ? record.maxTotal : 0,
  }
}
