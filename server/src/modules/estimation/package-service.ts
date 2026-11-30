import { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  ESTIMATION_CATEGORIES,
  breakdownFromAssessment,
  emptyBreakdown,
  sumBreakdown,
} from './categories.js'
import { recordRequestHistory } from '../lifecycle/history.js'
import {
  jiraStatusForRequest,
  serviceNowStatusForRequest,
} from '../lifecycle/status.js'
import { appendStagingComment, formatDecisionComment } from '../lifecycle/staging-sync.js'

type Db = PrismaClient | Prisma.TransactionClient

function asJson(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (value === undefined) return undefined
  if (value === null) return Prisma.JsonNull
  return value as Prisma.InputJsonValue
}

/**
 * When all flows are ESTIMATED, create (or refresh) a project estimation package
 * from the latest finalized assessment snapshots and move to awaiting approval.
 */
export async function ensureEstimationPackageAfterFinalization(
  prisma: Db,
  input: {
    requestId: string
    architectId: string
    isRevisionCycle: boolean
  },
) {
  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: input.requestId },
    include: {
      requester: { select: { id: true, name: true } },
      serviceNowRecord: true,
      flows: {
        include: { assessment: true, jiraRecord: true },
        orderBy: { sortOrder: 'asc' },
      },
    },
  })

  const allEstimated = request.flows.every(
    (flow) =>
      flow.assessmentStatus === 'ESTIMATED' &&
      flow.assessment?.status === 'FINALIZED',
  )
  if (!allEstimated) {
    return null
  }

  const categoryTotals = emptyBreakdown()
  let totalHours = 0
  for (const flow of request.flows) {
    const breakdown = breakdownFromAssessment(flow.assessment!)
    if (!breakdown) continue
    totalHours += sumBreakdown(breakdown)
    for (const category of ESTIMATION_CATEGORIES) {
      categoryTotals[category.key] += breakdown[category.key]
    }
  }

  const latest = await prisma.estimationPackage.findFirst({
    where: { requestId: request.id },
    orderBy: { version: 'desc' },
  })

  // If current awaiting package already mirrors latest flow versions, reuse it.
  if (latest?.status === 'AWAITING_APPROVAL') {
    const snapshots = await prisma.flowEstimationSnapshot.findMany({
      where: { packageId: latest.id },
    })
    const matches = request.flows.every((flow) => {
      const snap = snapshots.find((s) => s.flowId === flow.id)
      return snap && snap.flowVersion === flow.assessment!.estimationVersion
    })
    if (matches && snapshots.length === request.flows.length) {
      await prisma.intakeRequest.update({
        where: { id: request.id },
        data: {
          status: 'AWAITING_REQUESTER_APPROVAL',
          currentEstimationVersion: latest.version,
          totalEstimatedHours: totalHours,
          estimationCategoryTotals:
            categoryTotals as unknown as Prisma.InputJsonValue,
        },
      })
      return latest
    }
  }

  if (latest && latest.status === 'AWAITING_APPROVAL') {
    await prisma.estimationPackage.update({
      where: { id: latest.id },
      data: { status: 'SUPERSEDED' },
    })
  }

  const nextVersion = (latest?.version ?? 0) + 1
  const finalizedAt = new Date()

  const pkg = await prisma.estimationPackage.create({
    data: {
      requestId: request.id,
      version: nextVersion,
      status: 'AWAITING_APPROVAL',
      totalHours,
      categoryTotals: categoryTotals as unknown as Prisma.InputJsonValue,
      revisionReason: request.latestRevisionReason,
      finalizedById: input.architectId,
      finalizedAt,
      updatedAt: finalizedAt,
    },
  })

  for (const flow of request.flows) {
    const assessment = flow.assessment!
    await prisma.flowEstimationSnapshot.create({
      data: {
        packageId: pkg.id,
        requestId: request.id,
        flowId: flow.id,
        assessmentId: assessment.id,
        flowVersion: assessment.estimationVersion,
        solutionApproach: assessment.solutionApproach,
        assessmentNotes: assessment.assessmentNotes,
        assumptions: assessment.assumptions,
        dependencies: assessment.dependencies,
        risksConstraints: assessment.risksConstraints,
        discoveryHours: assessment.discoveryHours ?? 0,
        developmentHours: assessment.developmentHours ?? 0,
        sitHours: assessment.sitHours ?? 0,
        uatHours: assessment.uatHours ?? 0,
        productionHours: assessment.productionHours ?? 0,
        totalHours: assessment.totalHours ?? 0,
        historicalBaselineSnapshot: asJson(
          assessment.historicalBaselineSnapshot,
        ),
        submissionIndicativeSnapshot: asJson(
          assessment.submissionIndicativeSnapshot,
        ),
        estimationAdjustmentReason: assessment.estimationAdjustmentReason,
        architectRevisionResponse: assessment.architectRevisionResponse,
        finalizedById: assessment.architectId,
        finalizedAt: assessment.finalizedAt ?? finalizedAt,
      },
    })
  }

  const previousStatus = request.status
  await prisma.intakeRequest.update({
    where: { id: request.id },
    data: {
      status: 'AWAITING_REQUESTER_APPROVAL',
      currentEstimationVersion: nextVersion,
      totalEstimatedHours: totalHours,
      estimationCategoryTotals:
        categoryTotals as unknown as Prisma.InputJsonValue,
    },
  })

  if (request.serviceNowRecord) {
    await prisma.serviceNowStg.update({
      where: { id: request.serviceNowRecord.id },
      data: {
        status: serviceNowStatusForRequest('AWAITING_REQUESTER_APPROVAL'),
      },
    })
  }
  for (const flow of request.flows) {
    if (!flow.jiraRecord) continue
    await prisma.jiraStg.update({
      where: { id: flow.jiraRecord.id },
      data: {
        status: jiraStatusForRequest(
          'AWAITING_REQUESTER_APPROVAL',
          flow.assessmentStatus,
        ),
      },
    })
  }

  const comment = formatDecisionComment({
    headline: input.isRevisionCycle
      ? 'Revised estimate submitted for requester approval.'
      : 'Estimate submitted for requester approval.',
    publicId: request.publicId,
    actorName: 'Solution Architect',
    at: finalizedAt,
  })
  if (request.serviceNowRecord) {
    await appendStagingComment(prisma, {
      requestId: request.id,
      serviceNowId: request.serviceNowRecord.id,
      body: comment,
      authorId: input.architectId,
    })
  }
  for (const flow of request.flows) {
    if (!flow.jiraRecord) continue
    await appendStagingComment(prisma, {
      requestId: request.id,
      jiraId: flow.jiraRecord.id,
      body: comment,
      authorId: input.architectId,
    })
  }

  await recordRequestHistory(prisma, {
    requestId: request.id,
    eventType: input.isRevisionCycle
      ? 'REVISED_ESTIMATE_FINALIZED'
      : 'ESTIMATE_SUBMITTED_FOR_APPROVAL',
    actorId: input.architectId,
    actorRole: 'SOLUTION_ARCHITECT',
    previousStatus,
    newStatus: 'AWAITING_REQUESTER_APPROVAL',
    estimationVersion: nextVersion,
    effortHours: totalHours,
    detail: input.isRevisionCycle
      ? 'Revised estimate finalized and submitted for requester approval'
      : 'Estimate submitted for requester approval',
  })

  return pkg
}

export async function getCurrentEstimationPackage(
  prisma: PrismaClient,
  requestId: string,
) {
  const request = await prisma.intakeRequest.findUnique({
    where: { id: requestId },
    select: { currentEstimationVersion: true },
  })
  if (!request?.currentEstimationVersion) return null
  return prisma.estimationPackage.findUnique({
    where: {
      requestId_version: {
        requestId,
        version: request.currentEstimationVersion,
      },
    },
    include: {
      snapshots: { orderBy: { flowVersion: 'asc' } },
      finalizedBy: { select: { id: true, name: true, email: true } },
      approvedBy: { select: { id: true, name: true, email: true } },
      decisions: {
        include: {
          actor: { select: { id: true, name: true, email: true, role: true } },
        },
        orderBy: { decidedAt: 'asc' },
      },
    },
  })
}

export async function listEstimationPackages(
  prisma: PrismaClient,
  requestId: string,
) {
  return prisma.estimationPackage.findMany({
    where: { requestId },
    include: {
      snapshots: { orderBy: { createdAt: 'asc' } },
      finalizedBy: { select: { id: true, name: true, email: true } },
      approvedBy: { select: { id: true, name: true, email: true } },
      decisions: {
        include: {
          actor: { select: { id: true, name: true, email: true, role: true } },
        },
        orderBy: { decidedAt: 'asc' },
      },
    },
    orderBy: { version: 'desc' },
  })
}
