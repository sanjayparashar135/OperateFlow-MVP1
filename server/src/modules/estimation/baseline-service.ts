import { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  calculateHistoricalEstimation,
  parseHistoricalSnapshot,
  type HistoricalEstimationSnapshot,
} from './historical.js'

export type BaselineSource =
  | 'submission'
  | 'calculated'
  | 'refreshed'
  | 'reclassified'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value !== 'object') return {}
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

export function snapshotsMatchClassification(
  snapshot: HistoricalEstimationSnapshot | null,
  platform: string,
  requestType: string,
): boolean {
  if (!snapshot) return false
  return snapshot.platform === platform && snapshot.requestType === requestType
}

export function hoursDifferFromBaseline(
  architect: {
    discoveryHours: number | null
    developmentHours: number | null
    sitHours: number | null
    uatHours: number | null
    productionHours: number | null
  },
  baseline: HistoricalEstimationSnapshot | null,
): boolean {
  if (!baseline) return false
  const pairs: Array<[number | null, number]> = [
    [architect.discoveryHours, baseline.averageByCategory.discovery],
    [architect.developmentHours, baseline.averageByCategory.development],
    [architect.sitHours, baseline.averageByCategory.sit],
    [architect.uatHours, baseline.averageByCategory.uat],
    [architect.productionHours, baseline.averageByCategory.production],
  ]
  return pairs.some(([actual, suggested]) => {
    if (actual == null) return false
    return Math.abs(actual - suggested) > 0.05
  })
}

export async function calculateIndicativeForFlow(
  prisma: PrismaClient,
  flow: {
    id: string
    requestId: string
    platform: 'OIC' | 'OMFT' | 'UNKNOWN'
    requestType: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
    jiraRecordId?: string | null
  },
) {
  return calculateHistoricalEstimation(prisma, {
    platform: flow.platform,
    requestType: flow.requestType,
    excludeRequestIds: [flow.requestId],
    excludeFlowIds: [flow.id],
    excludeIssueId: flow.jiraRecordId ?? undefined,
  })
}

/**
 * Persist indicative historical estimate on a flow after submission.
 * Never throws for "no history" — only logs-level callers should swallow DB errors.
 */
export async function persistIndicativeEstimation(
  prisma: PrismaClient,
  flowId: string,
): Promise<HistoricalEstimationSnapshot | null> {
  const flow = await prisma.intakeFlow.findUnique({
    where: { id: flowId },
    include: { jiraRecord: { select: { id: true } } },
  })
  if (!flow) return null

  const result = await calculateIndicativeForFlow(prisma, {
    id: flow.id,
    requestId: flow.requestId,
    platform: flow.platform,
    requestType: flow.requestType,
    jiraRecordId: flow.jiraRecord?.id,
  })

  const snapshot = result.snapshot
  await prisma.intakeFlow.update({
    where: { id: flowId },
    data: {
      indicativeEstimationSnapshot: snapshot
        ? (snapshot as unknown as Prisma.InputJsonValue)
        : Prisma.DbNull,
      indicativeEstimationAt: new Date(),
    },
  })
  return snapshot
}

export async function persistIndicativeEstimationsForRequest(
  prisma: PrismaClient,
  requestId: string,
): Promise<void> {
  const flows = await prisma.intakeFlow.findMany({
    where: { requestId },
    select: { id: true },
  })
  for (const flow of flows) {
    try {
      await persistIndicativeEstimation(prisma, flow.id)
    } catch {
      // Submission must not fail because historical estimation is unavailable.
    }
  }
}

/**
 * Ensure the assessment has a historical baseline for the current classification.
 * Reuses submission snapshot when classification matches; otherwise recalculates.
 */
export async function ensureAssessmentBaseline(
  prisma: PrismaClient,
  input: {
    flowId: string
    forceRefresh?: boolean
    sourceOverride?: BaselineSource
  },
) {
  const flow = await prisma.intakeFlow.findUnique({
    where: { id: input.flowId },
    include: {
      jiraRecord: true,
      assessment: true,
    },
  })
  if (!flow || !flow.assessment) {
    throw Object.assign(new Error('Assessment not found'), { statusCode: 404 })
  }

  const assessment = flow.assessment
  const existingBaseline = parseHistoricalSnapshot(
    assessment.historicalBaselineSnapshot,
  )
  const submissionSnapshot =
    parseHistoricalSnapshot(assessment.submissionIndicativeSnapshot) ??
    parseHistoricalSnapshot(flow.indicativeEstimationSnapshot)

  const classificationOk = snapshotsMatchClassification(
    existingBaseline,
    flow.platform,
    flow.requestType,
  )

  if (
    !input.forceRefresh &&
    existingBaseline &&
    classificationOk &&
    existingBaseline.referenceCount > 0
  ) {
    return {
      baseline: existingBaseline,
      source: (assessment.historicalBaselineSource as BaselineSource) || 'calculated',
      reused: true as const,
      submissionIndicative: submissionSnapshot,
      changedFromSubmission: Boolean(
        submissionSnapshot &&
          (submissionSnapshot.averageTotal !== existingBaseline.averageTotal ||
            submissionSnapshot.referenceCount !==
              existingBaseline.referenceCount),
      ),
    }
  }

  // Prefer submission snapshot when first attaching and classification matches.
  if (
    !input.forceRefresh &&
    !existingBaseline &&
    submissionSnapshot &&
    snapshotsMatchClassification(
      submissionSnapshot,
      flow.platform,
      flow.requestType,
    )
  ) {
    await applyBaselineToAssessment(prisma, assessment.id, {
      snapshot: submissionSnapshot,
      source: 'submission',
      submissionIndicative: submissionSnapshot,
      prepopulateHours: areHoursEmpty(assessment),
    })
    return {
      baseline: submissionSnapshot,
      source: 'submission' as const,
      reused: false as const,
      submissionIndicative: submissionSnapshot,
      changedFromSubmission: false,
    }
  }

  const calculated = await calculateHistoricalEstimation(prisma, {
    platform: flow.platform,
    requestType: flow.requestType,
    excludeRequestIds: [flow.requestId],
    excludeFlowIds: [flow.id],
    excludeIssueId: flow.jiraRecord?.id,
  })

  const source: BaselineSource =
    input.sourceOverride ??
    (input.forceRefresh
      ? 'refreshed'
      : existingBaseline && !classificationOk
        ? 'reclassified'
        : 'calculated')

  await applyBaselineToAssessment(prisma, assessment.id, {
    snapshot: calculated.snapshot,
    source,
    submissionIndicative: submissionSnapshot,
    prepopulateHours: areHoursEmpty(assessment),
    clearHoursOnUnavailable: false,
  })

  return {
    baseline: calculated.snapshot,
    source,
    reused: false as const,
    submissionIndicative: submissionSnapshot,
    changedFromSubmission: Boolean(
      submissionSnapshot &&
        calculated.snapshot &&
        (submissionSnapshot.averageTotal !== calculated.snapshot.averageTotal ||
          submissionSnapshot.referenceCount !==
            calculated.snapshot.referenceCount),
    ),
    message: calculated.message,
    available: calculated.available,
    records: calculated.records,
    statistics: calculated.statistics,
  }
}

function areHoursEmpty(assessment: {
  discoveryHours: number | null
  developmentHours: number | null
  sitHours: number | null
  uatHours: number | null
  productionHours: number | null
}): boolean {
  return (
    assessment.discoveryHours == null &&
    assessment.developmentHours == null &&
    assessment.sitHours == null &&
    assessment.uatHours == null &&
    assessment.productionHours == null
  )
}

async function applyBaselineToAssessment(
  prisma: PrismaClient,
  assessmentId: string,
  input: {
    snapshot: HistoricalEstimationSnapshot | null
    source: BaselineSource
    submissionIndicative: HistoricalEstimationSnapshot | null
    prepopulateHours: boolean
    clearHoursOnUnavailable?: boolean
  },
) {
  const data: Prisma.FlowAssessmentUpdateInput = {
    historicalBaselineSnapshot: input.snapshot
      ? (input.snapshot as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull,
    historicalBaselineAt: new Date(),
    historicalBaselineSource: input.source,
    submissionIndicativeSnapshot: input.submissionIndicative
      ? (input.submissionIndicative as unknown as Prisma.InputJsonValue)
      : undefined,
    aiSuggestedDiscovery: input.snapshot?.averageByCategory.discovery ?? null,
    aiSuggestedDevelopment:
      input.snapshot?.averageByCategory.development ?? null,
    aiSuggestedSit: input.snapshot?.averageByCategory.sit ?? null,
    aiSuggestedUat: input.snapshot?.averageByCategory.uat ?? null,
    aiSuggestedProduction:
      input.snapshot?.averageByCategory.production ?? null,
    aiSuggestedTotal: input.snapshot?.averageTotal ?? null,
    aiHistoricalRefs: input.snapshot
      ? (input.snapshot.referenceIssueKeys as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull,
  }

  if (input.prepopulateHours && input.snapshot) {
    data.discoveryHours = input.snapshot.averageByCategory.discovery
    data.developmentHours = input.snapshot.averageByCategory.development
    data.sitHours = input.snapshot.averageByCategory.sit
    data.uatHours = input.snapshot.averageByCategory.uat
    data.productionHours = input.snapshot.averageByCategory.production
    data.totalHours = input.snapshot.averageTotal
  }

  await prisma.flowAssessment.update({
    where: { id: assessmentId },
    data,
  })
}

export async function applyHistoricalAveragesToDraft(
  prisma: PrismaClient,
  input: { flowId: string; architectId: string; confirmOverwrite?: boolean },
) {
  const assessment = await prisma.flowAssessment.findUnique({
    where: { flowId: input.flowId },
  })
  if (!assessment) {
    throw Object.assign(new Error('Assessment not found'), { statusCode: 404 })
  }
  if (assessment.status === 'FINALIZED') {
    throw Object.assign(new Error('Assessment is already finalized'), {
      statusCode: 409,
    })
  }

  const baseline = parseHistoricalSnapshot(assessment.historicalBaselineSnapshot)
  if (!baseline) {
    throw Object.assign(new Error('No historical baseline available'), {
      statusCode: 400,
      code: 'NO_HISTORICAL_BASELINE',
    })
  }

  const hasExistingHours = !areHoursEmpty(assessment)
  if (hasExistingHours && !input.confirmOverwrite) {
    throw Object.assign(
      new Error(
        'Architect hours already exist. Confirm overwrite to apply historical averages.',
      ),
      { statusCode: 409, code: 'CONFIRM_OVERWRITE_REQUIRED' },
    )
  }

  return prisma.flowAssessment.update({
    where: { id: assessment.id },
    data: {
      discoveryHours: baseline.averageByCategory.discovery,
      developmentHours: baseline.averageByCategory.development,
      sitHours: baseline.averageByCategory.sit,
      uatHours: baseline.averageByCategory.uat,
      productionHours: baseline.averageByCategory.production,
      totalHours: baseline.averageTotal,
      estimationAdjustmentReason: null,
    },
  })
}

/**
 * Business request titles for snapshot reference issue keys.
 * Read-only lookup; evaluation requests are never surfaced.
 */
export async function resolveReferenceTitles(
  prisma: PrismaClient,
  issueKeys: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(issueKeys.filter(Boolean))]
  if (unique.length === 0) return new Map()
  const rows = await prisma.jiraStg.findMany({
    where: { issueKey: { in: unique }, request: { isEvaluation: false } },
    select: {
      issueKey: true,
      summary: true,
      request: { select: { projectValues: true } },
    },
  })
  const titles = new Map<string, string>()
  for (const row of rows) {
    const projectName = asRecord(row.request.projectValues).projectName
    const title =
      typeof projectName === 'string' && projectName.trim()
        ? projectName.trim()
        : row.summary
    titles.set(row.issueKey, title)
  }
  return titles
}

export function snapshotReferenceIssueKeys(snapshot: unknown): string[] {
  return parseHistoricalSnapshot(snapshot)?.references.map((r) => r.issueKey) ?? []
}

/** Requester projection: issue key, business title and approved hours only. */
export function requesterVisibleIndicative(
  snapshot: unknown,
  titles: Map<string, string> = new Map(),
) {
  const parsed = parseHistoricalSnapshot(snapshot)
  if (!parsed) return null
  return {
    available: parsed.referenceCount > 0,
    categoryLabel: parsed.categoryLabel,
    platform: parsed.platform,
    requestType: parsed.requestType,
    referenceCount: parsed.referenceCount,
    averageTotal: parsed.averageTotal,
    minTotal: parsed.minTotal,
    maxTotal: parsed.maxTotal,
    referenceIssueKeys: parsed.referenceIssueKeys,
    references: parsed.references.map((r) => ({
      issueKey: r.issueKey,
      title: titles.get(r.issueKey) ?? null,
      totalHours: r.totalHours,
    })),
    calculatedAt: parsed.calculatedAt,
  }
}

export function asProjectValues(value: unknown) {
  return asRecord(value)
}
