import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import type { AuthUser } from '../auth/permissions.js'
import { recordRequestHistory } from './history.js'
import {
  APPROVAL_ELIGIBLE_STATUSES,
  WITHDRAWABLE_STATUSES,
  jiraStatusForRequest,
  serviceNowStatusForRequest,
} from './status.js'
import {
  appendStagingComment,
  closeStagingRecordsForWithdrawal,
  formatDecisionComment,
} from './staging-sync.js'

function meaningfulText(value: string | undefined | null, field: string) {
  const trimmed = (value ?? '').trim()
  if (trimmed.length < 8) {
    throw Object.assign(
      new Error(`${field} must contain a meaningful description`),
      { statusCode: 400, code: 'REASON_REQUIRED' },
    )
  }
  return trimmed
}

async function loadOwnedRequest(
  prisma: PrismaClient,
  requestId: string,
  user: AuthUser,
) {
  const request = await prisma.intakeRequest.findUnique({
    where: { id: requestId },
    include: {
      serviceNowRecord: true,
      flows: {
        include: { assessment: true, jiraRecord: true },
        orderBy: { sortOrder: 'asc' },
      },
      estimationPackages: {
        orderBy: { version: 'desc' },
        take: 5,
      },
    },
  })
  if (!request || request.isEvaluation) {
    throw Object.assign(new Error('Request not found'), { statusCode: 404 })
  }
  if (request.requesterId !== user.id) {
    throw Object.assign(
      new Error('You can only act on your own requests'),
      { statusCode: 403, code: 'FORBIDDEN' },
    )
  }
  return request
}

export async function approveEstimate(
  prisma: PrismaClient,
  input: {
    requestId: string
    user: AuthUser
    estimationVersion: number
    confirm: boolean
  },
) {
  if (!input.confirm) {
    throw Object.assign(new Error('Explicit confirmation is required'), {
      statusCode: 400,
      code: 'CONFIRMATION_REQUIRED',
    })
  }

  const request = await loadOwnedRequest(prisma, input.requestId, input.user)

  if (!APPROVAL_ELIGIBLE_STATUSES.includes(request.status)) {
    throw Object.assign(
      new Error('This request is not awaiting your approval'),
      { statusCode: 409, code: 'INVALID_STATE' },
    )
  }

  if (request.currentEstimationVersion !== input.estimationVersion) {
    throw Object.assign(
      new Error(
        'The estimate version is no longer current. Refresh and review the latest estimate.',
      ),
      { statusCode: 409, code: 'STALE_ESTIMATE_VERSION' },
    )
  }

  const pkg = await prisma.estimationPackage.findUnique({
    where: {
      requestId_version: {
        requestId: request.id,
        version: input.estimationVersion,
      },
    },
  })
  if (!pkg || pkg.status !== 'AWAITING_APPROVAL') {
    throw Object.assign(
      new Error('The estimate is not available for approval'),
      { statusCode: 409, code: 'STALE_ESTIMATE_VERSION' },
    )
  }

  const decidedAt = new Date()

  return prisma.$transaction(async (tx) => {
    const lockedRequest = await tx.intakeRequest.updateMany({
      where: {
        id: request.id,
        status: 'AWAITING_REQUESTER_APPROVAL',
        currentEstimationVersion: input.estimationVersion,
      },
      data: {
        status: 'READY_FOR_DELIVERY_PLANNING',
        approvedEstimationVersion: input.estimationVersion,
        approvedTotalHours: pkg.totalHours,
        approvedAt: decidedAt,
      },
    })
    if (lockedRequest.count !== 1) {
      throw Object.assign(
        new Error(
          'This estimate was already decided or is no longer awaiting approval',
        ),
        { statusCode: 409, code: 'CONFLICT' },
      )
    }

    const lockedPackage = await tx.estimationPackage.updateMany({
      where: {
        id: pkg.id,
        status: 'AWAITING_APPROVAL',
      },
      data: {
        status: 'APPROVED',
        approvedById: input.user.id,
        approvedAt: decidedAt,
      },
    })
    if (lockedPackage.count !== 1) {
      throw Object.assign(
        new Error('This estimate was already decided'),
        { statusCode: 409, code: 'CONFLICT' },
      )
    }

    await tx.estimationDecision.create({
      data: {
        requestId: request.id,
        packageId: pkg.id,
        decision: 'APPROVE',
        estimationVersion: input.estimationVersion,
        totalHours: pkg.totalHours,
        previousStatus: 'AWAITING_REQUESTER_APPROVAL',
        newStatus: 'READY_FOR_DELIVERY_PLANNING',
        actorId: input.user.id,
        decidedAt,
      },
    })

    const comment = formatDecisionComment({
      headline: 'Estimate approved by the requester for delivery planning.',
      publicId: request.publicId,
      actorName: input.user.name,
      at: decidedAt,
    })

    if (request.serviceNowRecord) {
      await tx.serviceNowStg.update({
        where: { id: request.serviceNowRecord.id },
        data: {
          status: serviceNowStatusForRequest('READY_FOR_DELIVERY_PLANNING'),
        },
      })
      await appendStagingComment(tx, {
        requestId: request.id,
        serviceNowId: request.serviceNowRecord.id,
        body: comment,
        authorId: input.user.id,
      })
    }
    for (const flow of request.flows) {
      if (!flow.jiraRecord) continue
      await tx.jiraStg.update({
        where: { id: flow.jiraRecord.id },
        data: {
          status: jiraStatusForRequest(
            'READY_FOR_DELIVERY_PLANNING',
            flow.assessmentStatus,
          ),
        },
      })
      await appendStagingComment(tx, {
        requestId: request.id,
        jiraId: flow.jiraRecord.id,
        body: comment,
        authorId: input.user.id,
      })
    }

    await recordRequestHistory(tx, {
      requestId: request.id,
      eventType: 'REQUESTER_APPROVED_ESTIMATE',
      actorId: input.user.id,
      actorRole: input.user.role,
      previousStatus: 'AWAITING_REQUESTER_APPROVAL',
      newStatus: 'READY_FOR_DELIVERY_PLANNING',
      estimationVersion: input.estimationVersion,
      effortHours: pkg.totalHours,
      detail: `Approved estimate of ${pkg.totalHours} hours for delivery planning`,
      createdAt: decidedAt,
    })

    return tx.intakeRequest.findUniqueOrThrow({
      where: { id: request.id },
      include: {
        estimationPackages: {
          where: { version: input.estimationVersion },
          include: { snapshots: true, approvedBy: true },
        },
      },
    })
  })
}

export async function requestEstimateRevision(
  prisma: PrismaClient,
  input: {
    requestId: string
    user: AuthUser
    estimationVersion: number
    reason: string
    confirm: boolean
  },
) {
  if (!input.confirm) {
    throw Object.assign(new Error('Explicit confirmation is required'), {
      statusCode: 400,
      code: 'CONFIRMATION_REQUIRED',
    })
  }

  const reason = meaningfulText(input.reason, 'Reason for revision')
  const request = await loadOwnedRequest(prisma, input.requestId, input.user)

  if (!APPROVAL_ELIGIBLE_STATUSES.includes(request.status)) {
    throw Object.assign(
      new Error('This request is not awaiting your approval'),
      { statusCode: 409, code: 'INVALID_STATE' },
    )
  }

  if (request.currentEstimationVersion !== input.estimationVersion) {
    throw Object.assign(
      new Error(
        'The estimate version is no longer current. Refresh and review the latest estimate.',
      ),
      { statusCode: 409, code: 'STALE_ESTIMATE_VERSION' },
    )
  }

  const pkg = await prisma.estimationPackage.findUnique({
    where: {
      requestId_version: {
        requestId: request.id,
        version: input.estimationVersion,
      },
    },
  })
  if (!pkg || pkg.status !== 'AWAITING_APPROVAL') {
    throw Object.assign(
      new Error('The estimate is not available for revision'),
      { statusCode: 409, code: 'STALE_ESTIMATE_VERSION' },
    )
  }

  const decidedAt = new Date()

  return prisma.$transaction(async (tx) => {
    const lockedRequest = await tx.intakeRequest.updateMany({
      where: {
        id: request.id,
        status: 'AWAITING_REQUESTER_APPROVAL',
        currentEstimationVersion: input.estimationVersion,
      },
      data: {
        status: 'REVISION_REQUESTED',
        latestRevisionReason: reason,
        latestRevisionAt: decidedAt,
      },
    })
    if (lockedRequest.count !== 1) {
      throw Object.assign(
        new Error(
          'This estimate was already decided or is no longer awaiting approval',
        ),
        { statusCode: 409, code: 'CONFLICT' },
      )
    }

    const lockedPackage = await tx.estimationPackage.updateMany({
      where: { id: pkg.id, status: 'AWAITING_APPROVAL' },
      data: {
        status: 'REVISION_REQUESTED',
        revisionReason: reason,
      },
    })
    if (lockedPackage.count !== 1) {
      throw Object.assign(new Error('This estimate was already decided'), {
        statusCode: 409,
        code: 'CONFLICT',
      })
    }

    await tx.estimationDecision.create({
      data: {
        requestId: request.id,
        packageId: pkg.id,
        decision: 'REQUEST_REVISION',
        reason,
        estimationVersion: input.estimationVersion,
        totalHours: pkg.totalHours,
        previousStatus: 'AWAITING_REQUESTER_APPROVAL',
        newStatus: 'REVISION_REQUESTED',
        actorId: input.user.id,
        decidedAt,
      },
    })

    const comment = formatDecisionComment({
      headline: 'Requester requested an estimate revision.',
      reason,
      publicId: request.publicId,
      actorName: input.user.name,
      at: decidedAt,
    })

    if (request.serviceNowRecord) {
      await tx.serviceNowStg.update({
        where: { id: request.serviceNowRecord.id },
        data: { status: serviceNowStatusForRequest('REVISION_REQUESTED') },
      })
      await appendStagingComment(tx, {
        requestId: request.id,
        serviceNowId: request.serviceNowRecord.id,
        body: comment,
        authorId: input.user.id,
      })
    }
    for (const flow of request.flows) {
      if (!flow.jiraRecord) continue
      await tx.jiraStg.update({
        where: { id: flow.jiraRecord.id },
        data: {
          status: jiraStatusForRequest(
            'REVISION_REQUESTED',
            flow.assessmentStatus,
          ),
        },
      })
      await appendStagingComment(tx, {
        requestId: request.id,
        jiraId: flow.jiraRecord.id,
        body: comment,
        authorId: input.user.id,
      })
    }

    await recordRequestHistory(tx, {
      requestId: request.id,
      eventType: 'REQUESTER_REQUESTED_REVISION',
      actorId: input.user.id,
      actorRole: input.user.role,
      previousStatus: 'AWAITING_REQUESTER_APPROVAL',
      newStatus: 'REVISION_REQUESTED',
      estimationVersion: input.estimationVersion,
      effortHours: pkg.totalHours,
      detail: reason,
      createdAt: decidedAt,
    })

    return tx.intakeRequest.findUniqueOrThrow({
      where: { id: request.id },
    })
  })
}

export async function withdrawRequest(
  prisma: PrismaClient,
  input: {
    requestId: string
    user: AuthUser
    reason: string
    confirm: boolean
  },
) {
  if (!input.confirm) {
    throw Object.assign(new Error('Explicit confirmation is required'), {
      statusCode: 400,
      code: 'CONFIRMATION_REQUIRED',
    })
  }

  const reason = meaningfulText(input.reason, 'Reason for withdrawal')
  const request = await loadOwnedRequest(prisma, input.requestId, input.user)

  if (request.status === 'READY_FOR_DELIVERY_PLANNING') {
    throw Object.assign(
      new Error(
        'Approved requests cannot be withdrawn here. Use delivery management once available.',
      ),
      { statusCode: 409, code: 'ALREADY_APPROVED' },
    )
  }

  if (!WITHDRAWABLE_STATUSES.includes(request.status)) {
    throw Object.assign(
      new Error('This request cannot be withdrawn in its current status'),
      { statusCode: 409, code: 'INVALID_STATE' },
    )
  }

  const decidedAt = new Date()
  const previousStatus = request.status

  return prisma.$transaction(async (tx) => {
    const lockedRequest = await tx.intakeRequest.updateMany({
      where: {
        id: request.id,
        status: { in: WITHDRAWABLE_STATUSES },
      },
      data: {
        status: 'WITHDRAWN',
        withdrawnAt: decidedAt,
        withdrawalReason: reason,
      },
    })
    if (lockedRequest.count !== 1) {
      throw Object.assign(
        new Error('This request can no longer be withdrawn'),
        { statusCode: 409, code: 'CONFLICT' },
      )
    }

    const awaitingPkg = request.estimationPackages.find(
      (item) =>
        item.status === 'AWAITING_APPROVAL' ||
        item.status === 'REVISION_REQUESTED',
    )
    if (awaitingPkg) {
      await tx.estimationPackage.update({
        where: { id: awaitingPkg.id },
        data: { status: 'SUPERSEDED' },
      })
    }

    await tx.estimationDecision.create({
      data: {
        requestId: request.id,
        packageId: awaitingPkg?.id,
        decision: 'WITHDRAW',
        reason,
        estimationVersion: request.currentEstimationVersion,
        totalHours: request.totalEstimatedHours,
        previousStatus,
        newStatus: 'WITHDRAWN',
        actorId: input.user.id,
        decidedAt,
      },
    })

    await closeStagingRecordsForWithdrawal(tx, {
      requestId: request.id,
      publicId: request.publicId,
      reason,
      actorId: input.user.id,
      actorName: input.user.name,
      at: decidedAt,
    })

    await recordRequestHistory(tx, {
      requestId: request.id,
      eventType: 'REQUESTER_WITHDREW_REQUEST',
      actorId: input.user.id,
      actorRole: input.user.role,
      previousStatus,
      newStatus: 'WITHDRAWN',
      estimationVersion: request.currentEstimationVersion,
      effortHours: request.totalEstimatedHours,
      detail: reason,
      createdAt: decidedAt,
    })

    await recordRequestHistory(tx, {
      requestId: request.id,
      eventType: 'STAGING_RECORDS_CLOSED',
      actorId: input.user.id,
      actorRole: input.user.role,
      previousStatus,
      newStatus: 'WITHDRAWN',
      detail: 'Associated ServiceNow and Jira staging records closed',
      createdAt: decidedAt,
    })

    return tx.intakeRequest.findUniqueOrThrow({
      where: { id: request.id },
      include: {
        serviceNowRecord: {
          include: { comments: { orderBy: { createdAt: 'asc' } } },
        },
        jiraRecords: {
          include: { comments: { orderBy: { createdAt: 'asc' } } },
        },
      },
    })
  })
}

export async function beginArchitectReassessment(
  prisma: PrismaClient,
  input: {
    flowId: string
    architectId: string
  },
) {
  const flow = await prisma.intakeFlow.findUnique({
    where: { id: input.flowId },
    include: {
      assessment: true,
      request: true,
      jiraRecord: true,
    },
  })
  if (!flow || flow.request.status === 'DRAFT' || flow.request.isEvaluation) {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }
  if (flow.request.status === 'WITHDRAWN') {
    throw Object.assign(new Error('Withdrawn requests cannot be reassessed'), {
      statusCode: 409,
      code: 'WITHDRAWN',
    })
  }
  if (
    flow.request.status !== 'REVISION_REQUESTED' &&
    flow.request.status !== 'REASSESSMENT_IN_PROGRESS'
  ) {
    throw Object.assign(
      new Error('Reassessment is only available after a revision request'),
      { statusCode: 409, code: 'INVALID_STATE' },
    )
  }
  if (!flow.assessment || flow.assessment.status !== 'FINALIZED') {
    // Already in draft reassessment
    if (flow.assessment?.status === 'DRAFT') {
      return flow.assessment
    }
    throw Object.assign(new Error('No finalized assessment to reopen'), {
      statusCode: 409,
    })
  }

  const startedAt = new Date()

  return prisma.$transaction(async (tx) => {
    const updated = await tx.flowAssessment.updateMany({
      where: {
        id: flow.assessment!.id,
        status: 'FINALIZED',
      },
      data: {
        status: 'DRAFT',
        finalizedAt: null,
        architectRevisionResponse: null,
        architectId: input.architectId,
      },
    })
    if (updated.count !== 1) {
      throw Object.assign(new Error('Assessment was already reopened'), {
        statusCode: 409,
        code: 'CONFLICT',
      })
    }

    await tx.intakeFlow.update({
      where: { id: flow.id },
      data: { assessmentStatus: 'ASSESSMENT_IN_PROGRESS' },
    })

    await tx.intakeRequest.updateMany({
      where: {
        id: flow.requestId,
        status: { in: ['REVISION_REQUESTED', 'REASSESSMENT_IN_PROGRESS'] },
      },
      data: { status: 'REASSESSMENT_IN_PROGRESS' },
    })

    if (flow.jiraRecord) {
      await tx.jiraStg.update({
        where: { id: flow.jiraRecord.id },
        data: {
          status: jiraStatusForRequest(
            'REASSESSMENT_IN_PROGRESS',
            'ASSESSMENT_IN_PROGRESS',
          ),
        },
      })
    }
    if (flow.request.status === 'REVISION_REQUESTED') {
      const sn = await tx.serviceNowStg.findUnique({
        where: { requestId: flow.requestId },
      })
      if (sn) {
        await tx.serviceNowStg.update({
          where: { id: sn.id },
          data: {
            status: serviceNowStatusForRequest('REASSESSMENT_IN_PROGRESS'),
          },
        })
      }
    }

    await recordRequestHistory(tx, {
      requestId: flow.requestId,
      flowId: flow.id,
      eventType: 'ARCHITECT_REASSESSMENT_STARTED',
      actorId: input.architectId,
      actorRole: 'SOLUTION_ARCHITECT',
      previousStatus: flow.request.status,
      newStatus: 'REASSESSMENT_IN_PROGRESS',
      estimationVersion: flow.assessment!.estimationVersion,
      effortHours: flow.assessment!.totalHours,
      detail: 'Architect started reassessment from previous finalized estimate',
      createdAt: startedAt,
    })

    return tx.flowAssessment.findUniqueOrThrow({
      where: { id: flow.assessment!.id },
      include: {
        flow: { include: { jiraRecord: true } },
        request: true,
      },
    })
  })
}
