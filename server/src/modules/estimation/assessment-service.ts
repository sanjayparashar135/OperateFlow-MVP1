import { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import { DatabaseJiraIntegration } from '../integrations/jira-db.js'
import { recordRequestHistory } from '../lifecycle/history.js'
import { beginArchitectReassessment } from '../lifecycle/approval-service.js'
import {
  deriveProjectStatus,
  jiraStatusForFlow,
} from '../lifecycle/status.js'
import {
  ESTIMATION_CATEGORIES,
  breakdownFromAssessment,
  emptyBreakdown,
  sumBreakdown,
  validateBreakdownHours,
} from './categories.js'
import { ensureEstimationPackageAfterFinalization } from './package-service.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

async function recalculateProjectTotals(
  prisma: PrismaClient | Prisma.TransactionClient,
  requestId: string,
) {
  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: requestId },
    select: { status: true },
  })
  const flows = await prisma.intakeFlow.findMany({
    where: { requestId },
    include: { assessment: true },
    orderBy: { sortOrder: 'asc' },
  })

  const projectStatus = deriveProjectStatus(
    flows.map((flow) => flow.assessmentStatus),
    request.status,
  )

  const categoryTotals = emptyBreakdown()
  let totalHours = 0
  let estimatedCount = 0

  for (const flow of flows) {
    if (flow.assessmentStatus !== 'ESTIMATED' || !flow.assessment) continue
    const breakdown = breakdownFromAssessment(flow.assessment)
    if (!breakdown) continue
    estimatedCount += 1
    totalHours += sumBreakdown(breakdown)
    for (const category of ESTIMATION_CATEGORIES) {
      categoryTotals[category.key] += breakdown[category.key]
    }
  }

  await prisma.intakeRequest.update({
    where: { id: requestId },
    data: {
      status: projectStatus,
      totalEstimatedHours: estimatedCount > 0 ? totalHours : null,
      estimationCategoryTotals:
        estimatedCount > 0
          ? (categoryTotals as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull,
    },
  })

  return { projectStatus, totalHours, categoryTotals, estimatedCount }
}

export async function listAssessmentQueue(
  prisma: PrismaClient,
  query: {
    q?: string
    platform?: 'OIC' | 'OMFT' | 'UNKNOWN'
    requestType?: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
    status?: string
  },
) {
  const requests = await prisma.intakeRequest.findMany({
    where: {
      status: { notIn: ['DRAFT', 'WITHDRAWN', 'READY_FOR_DELIVERY_PLANNING'] },
      isEvaluation: false,
    },
    include: {
      requester: { select: { id: true, name: true, email: true } },
      serviceNowRecord: true,
      jiraRecords: { orderBy: { createdAt: 'asc' } },
      flows: {
        orderBy: { sortOrder: 'asc' },
        include: { assessment: true, jiraRecord: true },
      },
    },
    orderBy: [{ submittedAt: 'desc' }, { updatedAt: 'desc' }],
  })

  return requests.filter((request) => {
    if (query.status && request.status !== query.status) return false
    if (query.platform) {
      if (!request.flows.some((f) => f.platform === query.platform)) {
        return false
      }
    }
    if (query.requestType) {
      if (!request.flows.some((f) => f.requestType === query.requestType)) {
        return false
      }
    }
    if (query.q) {
      const needle = query.q.toLowerCase()
      const projectName = String(
        asRecord(request.projectValues).projectName ?? '',
      ).toLowerCase()
      const snow = request.serviceNowRecord?.snowNumber.toLowerCase() ?? ''
      const jiraKeys = request.jiraRecords
        .map((j) => j.issueKey.toLowerCase())
        .join(' ')
      return (
        request.publicId.toLowerCase().includes(needle) ||
        projectName.includes(needle) ||
        snow.includes(needle) ||
        jiraKeys.includes(needle) ||
        request.flows.some((f) => f.name.toLowerCase().includes(needle))
      )
    }
    return true
  })
}

export async function getOrCreateAssessmentDraft(
  prisma: PrismaClient,
  input: {
    flowId: string
    architectId: string
  },
) {
  const flow = await prisma.intakeFlow.findUnique({
    where: { id: input.flowId },
    include: {
      request: true,
      jiraRecord: true,
      assessment: true,
    },
  })

  if (!flow || flow.request.status === 'DRAFT') {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }
  if (flow.request.status === 'WITHDRAWN') {
    throw Object.assign(new Error('Withdrawn requests cannot be assessed'), {
      statusCode: 409,
      code: 'WITHDRAWN',
    })
  }
  if (flow.request.status === 'READY_FOR_DELIVERY_PLANNING') {
    throw Object.assign(
      new Error('Requester-approved requests cannot be reassessed here'),
      { statusCode: 409, code: 'ALREADY_APPROVED' },
    )
  }
  if (!flow.jiraRecord) {
    throw Object.assign(new Error('Jira record missing for flow'), {
      statusCode: 409,
    })
  }

  if (
    flow.assessment?.status === 'FINALIZED' &&
    (flow.request.status === 'REVISION_REQUESTED' ||
      flow.request.status === 'REASSESSMENT_IN_PROGRESS')
  ) {
    return beginArchitectReassessment(prisma, {
      flowId: input.flowId,
      architectId: input.architectId,
    })
  }

  if (flow.assessment) {
    return flow.assessment
  }

  const created = await prisma.$transaction(async (tx) => {
    const assessment = await tx.flowAssessment.create({
      data: {
        requestId: flow.requestId,
        flowId: flow.id,
        architectId: input.architectId,
        status: 'DRAFT',
      },
    })

    await tx.intakeFlow.update({
      where: { id: flow.id },
      data: { assessmentStatus: 'ASSESSMENT_IN_PROGRESS' },
    })

    await tx.jiraStg.update({
      where: { id: flow.jiraRecord!.id },
      data: {
        status: jiraStatusForFlow('ASSESSMENT_IN_PROGRESS'),
        assessmentId: assessment.id,
      },
    })

    await recalculateProjectTotals(tx, flow.requestId)
    await recordRequestHistory(tx, {
      requestId: flow.requestId,
      flowId: flow.id,
      eventType: 'ASSESSMENT_STARTED',
      actorId: input.architectId,
      actorRole: 'SOLUTION_ARCHITECT',
      previousStatus: flow.request.status,
      newStatus: 'ASSESSMENT_IN_PROGRESS',
      detail: 'Architect started assessment',
    })
    return assessment
  })

  return created
}

export async function saveAssessmentDraft(
  prisma: PrismaClient,
  input: {
    flowId: string
    architectId: string
    solutionApproach?: string
    assessmentNotes?: string
    assumptions?: string
    dependencies?: string
    risksConstraints?: string
    discoveryHours?: number | null
    developmentHours?: number | null
    sitHours?: number | null
    uatHours?: number | null
    productionHours?: number | null
    estimationAdjustmentReason?: string | null
    architectRevisionResponse?: string | null
  },
) {
  const assessment = await getOrCreateAssessmentDraft(prisma, {
    flowId: input.flowId,
    architectId: input.architectId,
  })

  if (assessment.status === 'FINALIZED') {
    throw Object.assign(new Error('Assessment is already finalized'), {
      statusCode: 409,
      code: 'ALREADY_FINALIZED',
    })
  }

  const incomingHours: Record<string, unknown> = {}
  if (input.discoveryHours !== undefined) {
    incomingHours.discovery = input.discoveryHours
  }
  if (input.developmentHours !== undefined) {
    incomingHours.development = input.developmentHours
  }
  if (input.sitHours !== undefined) incomingHours.sit = input.sitHours
  if (input.uatHours !== undefined) incomingHours.uat = input.uatHours
  if (input.productionHours !== undefined) {
    incomingHours.production = input.productionHours
  }

  if (Object.keys(incomingHours).length > 0) {
    const validated = validateBreakdownHours(incomingHours, {
      requireAll: false,
    })
    if (!validated.ok) {
      throw Object.assign(new Error(validated.errors.join('; ')), {
        statusCode: 400,
      })
    }
  }

  const nextDiscovery =
    input.discoveryHours !== undefined
      ? input.discoveryHours
      : assessment.discoveryHours
  const nextDevelopment =
    input.developmentHours !== undefined
      ? input.developmentHours
      : assessment.developmentHours
  const nextSit =
    input.sitHours !== undefined ? input.sitHours : assessment.sitHours
  const nextUat =
    input.uatHours !== undefined ? input.uatHours : assessment.uatHours
  const nextProduction =
    input.productionHours !== undefined
      ? input.productionHours
      : assessment.productionHours

  let totalHours: number | null = null
  if (
    nextDiscovery != null &&
    nextDevelopment != null &&
    nextSit != null &&
    nextUat != null &&
    nextProduction != null
  ) {
    totalHours =
      nextDiscovery + nextDevelopment + nextSit + nextUat + nextProduction
  }

  const updated = await prisma.flowAssessment.update({
    where: { id: assessment.id },
    data: {
      solutionApproach:
        input.solutionApproach ?? assessment.solutionApproach,
      assessmentNotes: input.assessmentNotes ?? assessment.assessmentNotes,
      assumptions: input.assumptions ?? assessment.assumptions,
      dependencies: input.dependencies ?? assessment.dependencies,
      risksConstraints: input.risksConstraints ?? assessment.risksConstraints,
      discoveryHours: nextDiscovery,
      developmentHours: nextDevelopment,
      sitHours: nextSit,
      uatHours: nextUat,
      productionHours: nextProduction,
      totalHours,
      estimationAdjustmentReason:
        input.estimationAdjustmentReason !== undefined
          ? input.estimationAdjustmentReason
          : assessment.estimationAdjustmentReason,
      architectRevisionResponse:
        input.architectRevisionResponse !== undefined
          ? input.architectRevisionResponse
          : assessment.architectRevisionResponse,
    },
  })

  await recalculateProjectTotals(prisma, assessment.requestId)
  return updated
}

/** Apply historical average hours onto architect draft hours. */
export async function applyAiSuggestionToDraft(
  prisma: PrismaClient,
  input: {
    flowId: string
    architectId: string
    confirmOverwrite?: boolean
  },
) {
  const { applyHistoricalAveragesToDraft } = await import('./baseline-service.js')
  return applyHistoricalAveragesToDraft(prisma, input)
}

export async function finalizeAssessment(
  prisma: PrismaClient,
  input: {
    flowId: string
    architectId: string
    confirm: boolean
    solutionApproach?: string
    assessmentNotes?: string
    assumptions?: string
    dependencies?: string
    risksConstraints?: string
    discoveryHours?: number
    developmentHours?: number
    sitHours?: number
    uatHours?: number
    productionHours?: number
    estimationAdjustmentReason?: string | null
    architectRevisionResponse?: string | null
  },
) {
  if (!input.confirm) {
    throw Object.assign(
      new Error('Explicit confirmation is required to finalize'),
      { statusCode: 400, code: 'CONFIRMATION_REQUIRED' },
    )
  }

  await saveAssessmentDraft(prisma, {
    flowId: input.flowId,
    architectId: input.architectId,
    solutionApproach: input.solutionApproach,
    assessmentNotes: input.assessmentNotes,
    assumptions: input.assumptions,
    dependencies: input.dependencies,
    risksConstraints: input.risksConstraints,
    discoveryHours: input.discoveryHours,
    developmentHours: input.developmentHours,
    sitHours: input.sitHours,
    uatHours: input.uatHours,
    productionHours: input.productionHours,
    estimationAdjustmentReason: input.estimationAdjustmentReason,
  })

  const flow = await prisma.intakeFlow.findUniqueOrThrow({
    where: { id: input.flowId },
    include: {
      assessment: true,
      jiraRecord: true,
      request: true,
    },
  })

  if (!flow.assessment || !flow.jiraRecord) {
    throw Object.assign(new Error('Assessment or Jira record missing'), {
      statusCode: 409,
    })
  }

  if (flow.request.status === 'WITHDRAWN') {
    throw Object.assign(new Error('Withdrawn requests cannot be finalized'), {
      statusCode: 409,
      code: 'WITHDRAWN',
    })
  }

  if (flow.assessment.status === 'FINALIZED') {
    throw Object.assign(new Error('Assessment is already finalized'), {
      statusCode: 409,
      code: 'ALREADY_FINALIZED',
    })
  }

  const isRevisionCycle =
    flow.assessment.estimationVersion > 0 ||
    flow.request.status === 'REVISION_REQUESTED' ||
    flow.request.status === 'REASSESSMENT_IN_PROGRESS'

  const revisionResponse = (
    input.architectRevisionResponse ??
    flow.assessment.architectRevisionResponse ??
    ''
  ).trim()
  if (isRevisionCycle && revisionResponse.length < 8) {
    throw Object.assign(
      new Error(
        'An architect response explaining how requester feedback was addressed is required',
      ),
      { statusCode: 400, code: 'REVISION_RESPONSE_REQUIRED' },
    )
  }

  const validated = validateBreakdownHours(
    {
      discovery: flow.assessment.discoveryHours,
      development: flow.assessment.developmentHours,
      sit: flow.assessment.sitHours,
      uat: flow.assessment.uatHours,
      production: flow.assessment.productionHours,
    },
    { requireAll: true },
  )
  if (!validated.ok) {
    throw Object.assign(new Error(validated.errors.join('; ')), {
      statusCode: 400,
      code: 'INCOMPLETE_ESTIMATE',
    })
  }

  const { hoursDifferFromBaseline } = await import('./baseline-service.js')
  const { parseHistoricalSnapshot } = await import('./historical.js')
  const baseline = parseHistoricalSnapshot(
    flow.assessment.historicalBaselineSnapshot,
  )
  const differs = hoursDifferFromBaseline(
    {
      discoveryHours: validated.breakdown.discovery,
      developmentHours: validated.breakdown.development,
      sitHours: validated.breakdown.sit,
      uatHours: validated.breakdown.uat,
      productionHours: validated.breakdown.production,
    },
    baseline,
  )
  const reason = (
    input.estimationAdjustmentReason ??
    flow.assessment.estimationAdjustmentReason ??
    ''
  ).trim()
  if (differs && reason.length < 8) {
    throw Object.assign(
      new Error(
        'Estimation adjustment reason is required when architect hours differ from the historical baseline',
      ),
      { statusCode: 400, code: 'ADJUSTMENT_REASON_REQUIRED' },
    )
  }

  const totalHours = sumBreakdown(validated.breakdown)
  const finalizedAt = new Date()
  const nextVersion = flow.assessment.estimationVersion + 1

  return prisma.$transaction(async (tx) => {
    const locked = await tx.flowAssessment.updateMany({
      where: {
        id: flow.assessment!.id,
        status: 'DRAFT',
      },
      data: {
        status: 'FINALIZED',
        finalizedAt,
        estimationVersion: nextVersion,
        discoveryHours: validated.breakdown.discovery,
        developmentHours: validated.breakdown.development,
        sitHours: validated.breakdown.sit,
        uatHours: validated.breakdown.uat,
        productionHours: validated.breakdown.production,
        totalHours,
        solutionApproach:
          input.solutionApproach ?? flow.assessment!.solutionApproach,
        assessmentNotes:
          input.assessmentNotes ?? flow.assessment!.assessmentNotes,
        assumptions: input.assumptions ?? flow.assessment!.assumptions,
        dependencies: input.dependencies ?? flow.assessment!.dependencies,
        risksConstraints:
          input.risksConstraints ?? flow.assessment!.risksConstraints,
        estimationAdjustmentReason: differs ? reason : reason || null,
        architectRevisionResponse: isRevisionCycle ? revisionResponse : null,
        architectId: input.architectId,
      },
    })

    if (locked.count !== 1) {
      throw Object.assign(new Error('Assessment is already finalized'), {
        statusCode: 409,
        code: 'ALREADY_FINALIZED',
      })
    }

    await tx.intakeFlow.update({
      where: { id: flow.id },
      data: { assessmentStatus: 'ESTIMATED' },
    })

    const jira = new DatabaseJiraIntegration(tx)
    await jira.updateEstimation(flow.jiraRecord!.id, {
      status: jiraStatusForFlow('ESTIMATED'),
      estimatedEffortHours: totalHours,
      estimationBreakdown: validated.breakdown,
      assessmentId: flow.assessment!.id,
    })

    await recalculateProjectTotals(tx, flow.requestId)

    await recordRequestHistory(tx, {
      requestId: flow.requestId,
      flowId: flow.id,
      eventType: 'ASSESSMENT_FINALIZED',
      actorId: input.architectId,
      actorRole: 'SOLUTION_ARCHITECT',
      previousStatus: flow.request.status,
      newStatus: 'ESTIMATED',
      estimationVersion: nextVersion,
      effortHours: totalHours,
      detail: isRevisionCycle
        ? 'Architect reassessment finalized'
        : 'Architect estimate finalized',
      createdAt: finalizedAt,
    })

    await ensureEstimationPackageAfterFinalization(tx, {
      requestId: flow.requestId,
      architectId: input.architectId,
      isRevisionCycle,
    })

    return tx.flowAssessment.findUniqueOrThrow({
      where: { id: flow.assessment!.id },
      include: {
        flow: { include: { jiraRecord: true } },
        request: {
          select: {
            id: true,
            publicId: true,
            status: true,
            totalEstimatedHours: true,
            estimationCategoryTotals: true,
            currentEstimationVersion: true,
          },
        },
      },
    })
  })
}

/**
 * Architect confirms or corrects technology / request type for estimation matching.
 * Preserves original submitted values inside flow.values for auditability.
 */
export async function confirmFlowClassification(
  prisma: PrismaClient,
  input: {
    flowId: string
    architectId: string
    platform: 'OIC' | 'OMFT'
    requestType: 'NEW' | 'ENHANCEMENT'
  },
) {
  const flow = await prisma.intakeFlow.findUnique({
    where: { id: input.flowId },
    include: {
      request: true,
      jiraRecord: true,
      assessment: true,
    },
  })
  if (!flow || flow.request.status === 'DRAFT') {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }
  if (flow.assessment?.status === 'FINALIZED') {
    throw Object.assign(
      new Error('Cannot change classification on a finalized assessment'),
      { statusCode: 409, code: 'ALREADY_FINALIZED' },
    )
  }

  const previousValues = asRecord(flow.values)
  const nextValues = {
    ...previousValues,
    platform: input.platform,
    flowRequestType: input.requestType,
    _submittedPlatform: previousValues._submittedPlatform ?? flow.platform,
    _submittedRequestType:
      previousValues._submittedRequestType ?? flow.requestType,
    _classificationConfirmedBy: input.architectId,
    _classificationConfirmedAt: new Date().toISOString(),
  }

  const updated = await prisma.$transaction(async (tx) => {
    const nextFlow = await tx.intakeFlow.update({
      where: { id: flow.id },
      data: {
        platform: input.platform,
        requestType: input.requestType,
        values: nextValues as Prisma.InputJsonValue,
      },
      include: { jiraRecord: true, assessment: true },
    })

    if (flow.jiraRecord) {
      await tx.jiraStg.update({
        where: { id: flow.jiraRecord.id },
        data: {
          platform: input.platform,
          requestType: input.requestType,
        },
      })
    }

    return nextFlow
  })

  if (updated.assessment) {
    const { ensureAssessmentBaseline } = await import('./baseline-service.js')
    await ensureAssessmentBaseline(prisma, {
      flowId: flow.id,
      forceRefresh: true,
      sourceOverride: 'reclassified',
    })
  }

  return updated
}
