import { createHash } from 'node:crypto'
import type { Prisma } from '../../generated/prisma/client.js'
import type {
  DeliveryEscalationOrigin,
  EscalationEventKind,
} from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import type { AuthUser } from '../auth/permissions.js'
import { recordRequestHistory } from '../lifecycle/history.js'
import {
  formatDecisionComment,
  syncStagingStatusesForRequest,
} from '../lifecycle/staging-sync.js'
import type { IntakeRequestStatus } from '../../generated/prisma/client.js'
import {
  canReportDeveloperBlocker,
  canRequestOpsAssistance,
} from './execution-stages.js'
import { triggerEscalationAiAfterCommit } from './escalation-generation.js'
import {
  ESCALATION_BUSINESS_FALLBACK_BLOCKER,
  ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED,
  ESCALATION_BUSINESS_FALLBACK_GUIDANCE,
  ESCALATION_BUSINESS_FALLBACK_RESOLUTION,
} from './delivery-escalation-schema.js'

function httpError(
  message: string,
  statusCode: number,
  code: string,
): Error {
  return Object.assign(new Error(message), { statusCode, code })
}

function idempotencyKey(parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40)
}

async function loadActiveCycle(prisma: PrismaClient, cycleId: string) {
  const cycle = await prisma.deliveryExecutionCycle.findUnique({
    where: { id: cycleId },
    include: {
      deliveryPlan: {
        include: {
          resource: {
            select: {
              id: true,
              userId: true,
              displayName: true,
            },
          },
          flow: { select: { id: true, flowKey: true, name: true } },
          request: {
            select: { id: true, publicId: true, status: true },
          },
        },
      },
    },
  })
  if (!cycle || cycle.status !== 'ACTIVE') {
    throw httpError('Active execution cycle not found', 404, 'NOT_FOUND')
  }
  return cycle
}

async function assertNoOtherActiveEscalation(
  prisma: PrismaClient,
  flowId: string,
) {
  const existing = await prisma.deliveryEscalation.findFirst({
    where: {
      flowId,
      isActive: true,
      status: { not: 'RESOLVED' },
    },
    select: { id: true },
  })
  if (existing) {
    throw httpError(
      'An active escalation already exists for this flow',
      409,
      'ACTIVE_ESCALATION_EXISTS',
    )
  }
}

type Db = PrismaClient | Prisma.TransactionClient

async function syncBlockedOverlay(
  prisma: Db,
  input: {
    requestId: string
    flowId: string
    stage: import('../../generated/prisma/client.js').FlowExecutionStage
    isBlocked: boolean
    requestStatus: IntakeRequestStatus
    actor: AuthUser
    headline: string
    at: Date
    publicId: string
  },
) {
  const comment = formatDecisionComment({
    headline: input.headline,
    publicId: input.publicId,
    actorName: input.actor.name,
    at: input.at,
  })
  await syncStagingStatusesForRequest(prisma, {
    requestId: input.requestId,
    status: input.requestStatus,
    comment,
    authorId: input.actor.id,
    isBlocked: input.isBlocked,
    flowExecution: [
      {
        flowId: input.flowId,
        stage: input.stage,
        isBlocked: input.isBlocked,
      },
    ],
  })
}

export async function reportDeveloperBlocker(
  prisma: PrismaClient,
  env: Env,
  input: {
    cycleId: string
    actor: AuthUser
    technicalDescription: string
    correlationId: string
  },
) {
  const technical = input.technicalDescription.trim()
  if (technical.length < 8) {
    throw httpError(
      'technicalDescription is required',
      400,
      'VALIDATION',
    )
  }

  const cycle = await loadActiveCycle(prisma, input.cycleId)
  if (!canReportDeveloperBlocker(cycle.stage)) {
    throw httpError(
      `Cannot report a blocker from stage ${cycle.stage}`,
      409,
      'INVALID_STAGE',
    )
  }
  if (cycle.isBlocked) {
    throw httpError('Flow is already blocked', 409, 'ALREADY_BLOCKED')
  }
  await assertNoOtherActiveEscalation(prisma, cycle.flowId)

  const at = new Date()
  const fallbackBusiness = ESCALATION_BUSINESS_FALLBACK_BLOCKER
  const previousStatus = cycle.deliveryPlan.request.status as IntakeRequestStatus

  const result = await prisma.$transaction(async (tx) => {
    const locked = await tx.deliveryExecutionCycle.updateMany({
      where: { id: cycle.id, status: 'ACTIVE', isBlocked: false },
      data: {
        isBlocked: true,
        interruptedStage: cycle.stage,
        version: cycle.version + 1,
      },
    })
    if (locked.count !== 1) {
      throw httpError('Could not mark flow as blocked', 409, 'CONFLICT')
    }

    const escalation = await tx.deliveryEscalation.create({
      data: {
        executionCycleId: cycle.id,
        requestId: cycle.requestId,
        flowId: cycle.flowId,
        status: 'AWAITING_LEAD_RESPONSE',
        origin: 'DEVELOPER_BLOCKER',
        interruptedStage: cycle.stage,
        reporterId: input.actor.id,
        assignedDeveloperUserId: input.actor.id,
        isActive: true,
      },
    })

    const event = await tx.deliveryEscalationEvent.create({
      data: {
        escalationId: escalation.id,
        kind: 'BLOCKER_REPORTED',
        actorId: input.actor.id,
        technicalBody: technical,
        businessBody: fallbackBusiness,
        isTechnicalRestricted: true,
      },
    })

    const communication = await tx.deliveryEscalationAiCommunication.create({
      data: {
        escalationId: escalation.id,
        executionCycleId: cycle.id,
        kind: 'BLOCKER_ANALYSIS',
        businessUpdate: fallbackBusiness,
        generationStatus: 'PENDING',
        idempotencyKey: idempotencyKey([
          escalation.id,
          'BLOCKER_ANALYSIS',
          event.id,
        ]),
      },
    })

    await recordRequestHistory(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      eventType: 'BLOCKER_REPORTED',
      actorId: input.actor.id,
      actorRole: input.actor.role,
      previousStatus,
      newStatus: previousStatus,
      detail: 'Developer reported a delivery blocker.',
      payload: {
        escalationId: escalation.id,
        interruptedStage: cycle.stage,
      } as Prisma.InputJsonValue,
      createdAt: at,
    })

    await recordRequestHistory(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      eventType: 'ESCALATION_ROUTED',
      actorId: input.actor.id,
      actorRole: input.actor.role,
      previousStatus,
      newStatus: previousStatus,
      detail: 'Escalation routed to Development Lead.',
      payload: { escalationId: escalation.id } as Prisma.InputJsonValue,
      createdAt: at,
    })

    await syncBlockedOverlay(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      stage: cycle.stage,
      isBlocked: true,
      requestStatus: previousStatus,
      actor: input.actor,
      headline:
        'Delivery progress is temporarily blocked. The delivery team is reviewing.',
      at,
      publicId: cycle.deliveryPlan.request.publicId,
    })

    return { escalation, event, communication }
  })

  triggerEscalationAiAfterCommit(prisma, env, {
    communicationId: result.communication.id,
    actorId: input.actor.id,
    correlationId: input.correlationId,
    mode: 'blocker_analysis',
    context: {
      origin: 'DEVELOPER_BLOCKER',
      interruptedStage: cycle.stage,
      flowKey: cycle.deliveryPlan.flow.flowKey,
      publicId: cycle.deliveryPlan.request.publicId,
      technicalDescription: technical,
    },
  })

  return result.escalation
}

export async function requestOpsAssistance(
  prisma: PrismaClient,
  env: Env,
  input: {
    cycleId: string
    actor: AuthUser
    technicalDescription: string
    correlationId: string
  },
) {
  const technical = input.technicalDescription.trim()
  if (technical.length < 16) {
    throw httpError(
      'Provide meaningful issue details for developer assistance',
      400,
      'VALIDATION',
    )
  }

  const cycle = await loadActiveCycle(prisma, input.cycleId)
  if (!canRequestOpsAssistance(cycle.stage)) {
    throw httpError(
      `Cannot request assistance from stage ${cycle.stage}`,
      409,
      'INVALID_STAGE',
    )
  }
  if (cycle.isBlocked) {
    throw httpError('Flow is already blocked', 409, 'ALREADY_BLOCKED')
  }
  await assertNoOtherActiveEscalation(prisma, cycle.flowId)

  const developerUserId = cycle.deliveryPlan.resource?.userId ?? null
  if (!developerUserId) {
    throw httpError(
      'No assigned developer is available for assistance',
      409,
      'NO_ASSIGNED_DEVELOPER',
    )
  }
  const at = new Date()
  const fallbackBusiness = ESCALATION_BUSINESS_FALLBACK_BLOCKER
  const previousStatus = cycle.deliveryPlan.request.status as IntakeRequestStatus

  const result = await prisma.$transaction(async (tx) => {
    const locked = await tx.deliveryExecutionCycle.updateMany({
      where: { id: cycle.id, status: 'ACTIVE', isBlocked: false },
      data: {
        isBlocked: true,
        interruptedStage: cycle.stage,
        version: cycle.version + 1,
      },
    })
    if (locked.count !== 1) {
      throw httpError('Could not mark flow as blocked', 409, 'CONFLICT')
    }

    // Ops assistance routes directly to the assigned Developer — no Lead step.
    const escalation = await tx.deliveryEscalation.create({
      data: {
        executionCycleId: cycle.id,
        requestId: cycle.requestId,
        flowId: cycle.flowId,
        status: 'AWAITING_DEVELOPER_VERIFICATION',
        origin: 'OPERATIONS_ASSISTANCE',
        interruptedStage: cycle.stage,
        reporterId: input.actor.id,
        assignedDeveloperUserId: developerUserId,
        isActive: true,
      },
    })

    const event = await tx.deliveryEscalationEvent.create({
      data: {
        escalationId: escalation.id,
        kind: 'OPS_ASSISTANCE_REQUESTED',
        actorId: input.actor.id,
        technicalBody: technical,
        businessBody: fallbackBusiness,
        isTechnicalRestricted: true,
      },
    })

    const communication = await tx.deliveryEscalationAiCommunication.create({
      data: {
        escalationId: escalation.id,
        executionCycleId: cycle.id,
        kind: 'BLOCKER_ANALYSIS',
        businessUpdate: fallbackBusiness,
        generationStatus: 'PENDING',
        idempotencyKey: idempotencyKey([
          escalation.id,
          'OPS_BLOCKER_ANALYSIS',
          event.id,
        ]),
      },
    })

    await recordRequestHistory(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      eventType: 'DEVELOPER_ASSISTANCE_REQUESTED',
      actorId: input.actor.id,
      actorRole: input.actor.role,
      previousStatus,
      newStatus: previousStatus,
      detail: 'Operations requested developer assistance.',
      payload: {
        escalationId: escalation.id,
        interruptedStage: cycle.stage,
      } as Prisma.InputJsonValue,
      createdAt: at,
    })

    await recordRequestHistory(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      eventType: 'ESCALATION_ROUTED',
      actorId: input.actor.id,
      actorRole: input.actor.role,
      previousStatus,
      newStatus: previousStatus,
      detail: 'Operations assistance routed to the assigned Developer.',
      payload: {
        escalationId: escalation.id,
        assignedDeveloperUserId: developerUserId,
      } as Prisma.InputJsonValue,
      createdAt: at,
    })

    await syncBlockedOverlay(tx, {
      requestId: cycle.requestId,
      flowId: cycle.flowId,
      stage: cycle.stage,
      isBlocked: true,
      requestStatus: previousStatus,
      actor: input.actor,
      headline:
        'Delivery progress is temporarily blocked pending developer assistance.',
      at,
      publicId: cycle.deliveryPlan.request.publicId,
    })

    return { escalation, communication }
  })

  triggerEscalationAiAfterCommit(prisma, env, {
    communicationId: result.communication.id,
    actorId: input.actor.id,
    correlationId: input.correlationId,
    mode: 'blocker_analysis',
    context: {
      origin: 'OPERATIONS_ASSISTANCE',
      interruptedStage: cycle.stage,
      flowKey: cycle.deliveryPlan.flow.flowKey,
      publicId: cycle.deliveryPlan.request.publicId,
      technicalDescription: technical,
    },
  })

  return result.escalation
}

export async function leadProvideGuidance(
  prisma: PrismaClient,
  env: Env,
  input: {
    escalationId: string
    actor: AuthUser
    guidance: string
    correlationId: string
  },
) {
  const guidance = input.guidance.trim()
  if (guidance.length < 8) {
    throw httpError('guidance is required', 400, 'VALIDATION')
  }

  const escalation = await prisma.deliveryEscalation.findUnique({
    where: { id: input.escalationId },
    include: {
      executionCycle: true,
      request: { select: { publicId: true, status: true } },
      flow: { select: { flowKey: true } },
    },
  })
  if (!escalation || !escalation.isActive) {
    throw httpError('Escalation not found', 404, 'NOT_FOUND')
  }
  if (escalation.origin === 'OPERATIONS_ASSISTANCE') {
    throw httpError(
      'Operations assistance does not require Development Lead guidance',
      409,
      'INVALID_ORIGIN',
    )
  }
  if (
    escalation.status !== 'AWAITING_LEAD_RESPONSE' &&
    escalation.status !== 'OPEN'
  ) {
    throw httpError(
      'Escalation is not awaiting lead guidance',
      409,
      'INVALID_STATE',
    )
  }

  const at = new Date()
  const previousStatus = escalation.request.status as IntakeRequestStatus

  const updated = await prisma.$transaction(async (tx) => {
    const next = await tx.deliveryEscalation.update({
      where: { id: escalation.id },
      data: { status: 'AWAITING_DEVELOPER_VERIFICATION' },
    })

    await tx.deliveryEscalationEvent.create({
      data: {
        escalationId: escalation.id,
        kind: 'LEAD_GUIDANCE',
        actorId: input.actor.id,
        technicalBody: guidance,
        businessBody: null,
        isTechnicalRestricted: true,
      },
    })

    const communication = await tx.deliveryEscalationAiCommunication.create({
      data: {
        escalationId: escalation.id,
        executionCycleId: escalation.executionCycleId,
        kind: 'RESOLUTION_UPDATE',
        businessUpdate: ESCALATION_BUSINESS_FALLBACK_GUIDANCE,
        generationStatus: 'PENDING',
        idempotencyKey: idempotencyKey([
          escalation.id,
          'RESOLUTION_UPDATE',
          'guidance_provided',
          String(at.getTime()),
        ]),
      },
    })

    await recordRequestHistory(tx, {
      requestId: escalation.requestId,
      flowId: escalation.flowId,
      eventType: 'TECHNICAL_GUIDANCE_PROVIDED',
      actorId: input.actor.id,
      actorRole: input.actor.role,
      previousStatus,
      newStatus: previousStatus,
      detail: 'Development Lead provided technical guidance.',
      payload: { escalationId: escalation.id } as Prisma.InputJsonValue,
      createdAt: at,
    })

    return { next, communication }
  })

  triggerEscalationAiAfterCommit(prisma, env, {
    communicationId: updated.communication.id,
    actorId: input.actor.id,
    correlationId: input.correlationId,
    mode: 'resolution_update',
    context: {
      origin: escalation.origin,
      phase: 'guidance_provided',
      interruptedStage: escalation.interruptedStage,
      flowKey: escalation.flow.flowKey,
      publicId: escalation.request.publicId,
      guidance,
    },
  })

  return updated.next
}

export async function developerConfirmResolution(
  prisma: PrismaClient,
  env: Env,
  input: {
    escalationId: string
    actor: AuthUser
    notes?: string | null
    correlationId: string
  },
) {
  return resolveEscalationByDeveloper(prisma, env, {
    ...input,
    stillBlocked: false,
  })
}

export async function developerStillBlocked(
  prisma: PrismaClient,
  input: {
    escalationId: string
    actor: AuthUser
    notes?: string | null
  },
) {
  return resolveEscalationByDeveloper(prisma, null, {
    ...input,
    stillBlocked: true,
    correlationId: 'n/a',
  })
}

async function resolveEscalationByDeveloper(
  prisma: PrismaClient,
  env: Env | null,
  input: {
    escalationId: string
    actor: AuthUser
    notes?: string | null
    stillBlocked: boolean
    correlationId: string
  },
) {
  const escalation = await prisma.deliveryEscalation.findUnique({
    where: { id: input.escalationId },
    include: {
      executionCycle: true,
      request: { select: { publicId: true, status: true } },
      flow: { select: { flowKey: true } },
    },
  })
  if (!escalation || !escalation.isActive) {
    throw httpError('Escalation not found', 404, 'NOT_FOUND')
  }
  if (escalation.status !== 'AWAITING_DEVELOPER_VERIFICATION') {
    throw httpError(
      'Escalation is not awaiting developer verification',
      409,
      'INVALID_STATE',
    )
  }
  if (
    escalation.assignedDeveloperUserId &&
    escalation.assignedDeveloperUserId !== input.actor.id &&
    input.actor.role !== 'ADMINISTRATOR'
  ) {
    throw httpError('Not the assigned developer', 403, 'FORBIDDEN')
  }

  const at = new Date()
  const previousStatus = escalation.request.status as IntakeRequestStatus
  const notes = input.notes?.trim() || null

  // Ops-origin submissions require mandatory resolution details.
  if (
    !input.stillBlocked &&
    escalation.origin === 'OPERATIONS_ASSISTANCE' &&
    (!notes || notes.length < 8)
  ) {
    throw httpError(
      'Resolution details are required',
      400,
      'VALIDATION',
    )
  }

  if (input.stillBlocked && (!notes || notes.length < 8)) {
    throw httpError(
      'Additional technical details are required',
      400,
      'VALIDATION',
    )
  }

  const result = await prisma.$transaction(async (tx) => {
    if (input.stillBlocked) {
      // Ops-origin: request more details from Operations.
      // Developer-origin: return to Development Lead for further guidance.
      const nextStatus =
        escalation.origin === 'OPERATIONS_ASSISTANCE'
          ? ('AWAITING_OPS_VERIFICATION' as const)
          : ('AWAITING_LEAD_RESPONSE' as const)

      const next = await tx.deliveryEscalation.update({
        where: { id: escalation.id },
        data: { status: nextStatus },
      })

      await tx.deliveryEscalationEvent.create({
        data: {
          escalationId: escalation.id,
          kind: 'DEVELOPER_STILL_BLOCKED',
          actorId: input.actor.id,
          technicalBody: notes,
          businessBody: null,
          isTechnicalRestricted: true,
        },
      })

      await recordRequestHistory(tx, {
        requestId: escalation.requestId,
        flowId: escalation.flowId,
        eventType: 'DEVELOPER_VERIFICATION',
        actorId: input.actor.id,
        actorRole: input.actor.role,
        previousStatus,
        newStatus: previousStatus,
        detail:
          escalation.origin === 'OPERATIONS_ASSISTANCE'
            ? 'Developer requested additional details from Operations.'
            : 'Developer reported still blocked; returned to Development Lead.',
        payload: {
          escalationId: escalation.id,
          stillBlocked: true,
        } as Prisma.InputJsonValue,
        createdAt: at,
      })

      return { next, communicationId: null as string | null }
    }

    // Ops-origin escalations require ops verification before unblock.
    if (escalation.origin === 'OPERATIONS_ASSISTANCE') {
      const next = await tx.deliveryEscalation.update({
        where: { id: escalation.id },
        data: { status: 'AWAITING_OPS_VERIFICATION' },
      })

      await tx.deliveryEscalationEvent.create({
        data: {
          escalationId: escalation.id,
          kind: 'DEVELOPER_CONFIRMED_RESOLUTION',
          actorId: input.actor.id,
          technicalBody: notes,
          businessBody: ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED,
          isTechnicalRestricted: true,
        },
      })

      const communication = await tx.deliveryEscalationAiCommunication.create({
        data: {
          escalationId: escalation.id,
          executionCycleId: escalation.executionCycleId,
          kind: 'RESOLUTION_UPDATE',
          businessUpdate: ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED,
          generationStatus: 'PENDING',
          idempotencyKey: idempotencyKey([
            escalation.id,
            'RESOLUTION_UPDATE',
            'correction_submitted',
            String(at.getTime()),
          ]),
        },
      })

      await recordRequestHistory(tx, {
        requestId: escalation.requestId,
        flowId: escalation.flowId,
        eventType: 'DEVELOPER_VERIFICATION',
        actorId: input.actor.id,
        actorRole: input.actor.role,
        previousStatus,
        newStatus: previousStatus,
        detail:
          'Developer submitted technical resolution; awaiting Operations verification.',
        payload: { escalationId: escalation.id } as Prisma.InputJsonValue,
        createdAt: at,
      })

      await syncBlockedOverlay(tx, {
        requestId: escalation.requestId,
        flowId: escalation.flowId,
        stage: escalation.executionCycle.stage,
        isBlocked: true,
        requestStatus: previousStatus,
        actor: input.actor,
        headline:
          'A technical correction has been submitted and is awaiting Operations verification.',
        at,
        publicId: escalation.request.publicId,
      })

      return { next, communicationId: communication.id }
    }

    await tx.deliveryEscalationEvent.create({
      data: {
        escalationId: escalation.id,
        kind: 'DEVELOPER_CONFIRMED_RESOLUTION',
        actorId: input.actor.id,
        technicalBody: notes,
        businessBody: ESCALATION_BUSINESS_FALLBACK_RESOLUTION,
        isTechnicalRestricted: Boolean(notes),
      },
    })

    // Developer-blocker escalations resolve when the developer confirms.
    const next = await tx.deliveryEscalation.update({
      where: { id: escalation.id },
      data: {
        status: 'RESOLVED',
        isActive: false,
        resolvedAt: at,
        resolvedById: input.actor.id,
      },
    })

    await tx.deliveryExecutionCycle.update({
      where: { id: escalation.executionCycleId },
      data: {
        isBlocked: false,
        interruptedStage: null,
        version: { increment: 1 },
      },
    })

    await recordRequestHistory(tx, {
      requestId: escalation.requestId,
      flowId: escalation.flowId,
      eventType: 'RESOLUTION_CONFIRMED',
      actorId: input.actor.id,
      actorRole: input.actor.role,
      previousStatus,
      newStatus: previousStatus,
      detail: 'Developer confirmed escalation resolution.',
      payload: { escalationId: escalation.id } as Prisma.InputJsonValue,
      createdAt: at,
    })

    await syncBlockedOverlay(tx, {
      requestId: escalation.requestId,
      flowId: escalation.flowId,
      stage: escalation.executionCycle.stage,
      isBlocked: false,
      requestStatus: previousStatus,
      actor: input.actor,
      headline: 'Delivery blocker resolved. Work continues from the prior stage.',
      at,
      publicId: escalation.request.publicId,
    })

    return { next, communicationId: null as string | null }
  })

  if (result.communicationId && env) {
    triggerEscalationAiAfterCommit(prisma, env, {
      communicationId: result.communicationId,
      actorId: input.actor.id,
      correlationId: input.correlationId,
      mode: 'resolution_update',
      context: {
        origin: escalation.origin,
        phase: 'correction_submitted',
        interruptedStage: escalation.interruptedStage,
        flowKey: escalation.flow.flowKey,
        publicId: escalation.request.publicId,
        resolutionDetails: notes,
      },
    })
  }

  return result.next
}

export async function opsVerifyResolution(
  prisma: PrismaClient,
  env: Env,
  input: {
    escalationId: string
    actor: AuthUser
    notes?: string | null
    correlationId: string
  },
) {
  return resolveEscalationByOps(prisma, env, {
    ...input,
    stillBlocked: false,
  })
}

export async function opsStillBlocked(
  prisma: PrismaClient,
  input: {
    escalationId: string
    actor: AuthUser
    notes?: string | null
  },
) {
  return resolveEscalationByOps(prisma, null, {
    ...input,
    stillBlocked: true,
    correlationId: 'n/a',
  })
}

async function resolveEscalationByOps(
  prisma: PrismaClient,
  env: Env | null,
  input: {
    escalationId: string
    actor: AuthUser
    notes?: string | null
    stillBlocked: boolean
    correlationId: string
  },
) {
  const escalation = await prisma.deliveryEscalation.findUnique({
    where: { id: input.escalationId },
    include: {
      executionCycle: true,
      request: { select: { publicId: true, status: true } },
      flow: { select: { flowKey: true } },
    },
  })
  if (!escalation || !escalation.isActive) {
    throw httpError('Escalation not found', 404, 'NOT_FOUND')
  }
  if (escalation.status !== 'AWAITING_OPS_VERIFICATION') {
    throw httpError(
      'Escalation is not awaiting operations verification',
      409,
      'INVALID_STATE',
    )
  }

  const at = new Date()
  const previousStatus = escalation.request.status as IntakeRequestStatus
  const notes = input.notes?.trim() || null

  if (input.stillBlocked && (!notes || notes.length < 8)) {
    throw httpError(
      'Additional issue details are required',
      400,
      'VALIDATION',
    )
  }

  const result = await prisma.$transaction(async (tx) => {
    if (input.stillBlocked) {
      // Return directly to the assigned Developer for another resolution attempt.
      // Also used when Operations supplies additional details after a Developer request.
      const next = await tx.deliveryEscalation.update({
        where: { id: escalation.id },
        data: { status: 'AWAITING_DEVELOPER_VERIFICATION' },
      })

      await tx.deliveryEscalationEvent.create({
        data: {
          escalationId: escalation.id,
          kind: 'OPS_STILL_BLOCKED',
          actorId: input.actor.id,
          technicalBody: notes,
          isTechnicalRestricted: true,
        },
      })

      await recordRequestHistory(tx, {
        requestId: escalation.requestId,
        flowId: escalation.flowId,
        eventType: 'OPERATIONS_VERIFICATION',
        actorId: input.actor.id,
        actorRole: input.actor.role,
        previousStatus,
        newStatus: previousStatus,
        detail:
          'Operations reported resolution unsuccessful; returned to Developer.',
        payload: {
          escalationId: escalation.id,
          stillBlocked: true,
        } as Prisma.InputJsonValue,
        createdAt: at,
      })

      return { next, communicationId: null as string | null }
    }

    const next = await tx.deliveryEscalation.update({
      where: { id: escalation.id },
      data: {
        status: 'RESOLVED',
        isActive: false,
        resolvedAt: at,
        resolvedById: input.actor.id,
      },
    })

    // Restore the exact interrupted Operations stage and clear the block.
    const resumeStage =
      escalation.interruptedStage ?? escalation.executionCycle.stage

    await tx.deliveryExecutionCycle.update({
      where: { id: escalation.executionCycleId },
      data: {
        stage: resumeStage,
        isBlocked: false,
        interruptedStage: null,
        version: { increment: 1 },
      },
    })

    await tx.deliveryEscalationEvent.create({
      data: {
        escalationId: escalation.id,
        kind: 'OPS_VERIFIED_RESOLUTION',
        actorId: input.actor.id,
        technicalBody: notes,
        businessBody: ESCALATION_BUSINESS_FALLBACK_RESOLUTION,
        isTechnicalRestricted: Boolean(notes),
      },
    })

    const communication = await tx.deliveryEscalationAiCommunication.create({
      data: {
        escalationId: escalation.id,
        executionCycleId: escalation.executionCycleId,
        kind: 'RESOLUTION_UPDATE',
        businessUpdate: ESCALATION_BUSINESS_FALLBACK_RESOLUTION,
        generationStatus: 'PENDING',
        idempotencyKey: idempotencyKey([
          escalation.id,
          'RESOLUTION_UPDATE',
          'resolution_accepted',
          String(at.getTime()),
        ]),
      },
    })

    await recordRequestHistory(tx, {
      requestId: escalation.requestId,
      flowId: escalation.flowId,
      eventType: 'RESOLUTION_CONFIRMED',
      actorId: input.actor.id,
      actorRole: input.actor.role,
      previousStatus,
      newStatus: previousStatus,
      detail: 'Operations accepted escalation resolution.',
      payload: {
        escalationId: escalation.id,
        resumedStage: resumeStage,
      } as Prisma.InputJsonValue,
      createdAt: at,
    })

    await syncBlockedOverlay(tx, {
      requestId: escalation.requestId,
      flowId: escalation.flowId,
      stage: resumeStage,
      isBlocked: false,
      requestStatus: previousStatus,
      actor: input.actor,
      headline: 'Delivery issue resolved. Operations work continues.',
      at,
      publicId: escalation.request.publicId,
    })

    return { next, communicationId: communication.id }
  })

  if (result.communicationId && env) {
    triggerEscalationAiAfterCommit(prisma, env, {
      communicationId: result.communicationId,
      actorId: input.actor.id,
      correlationId: input.correlationId,
      mode: 'resolution_update',
      context: {
        origin: escalation.origin,
        phase: 'resolution_accepted',
        interruptedStage: escalation.interruptedStage,
        flowKey: escalation.flow.flowKey,
        publicId: escalation.request.publicId,
        opsNotes: notes,
      },
    })
  }

  return result.next
}

/**
 * Safe repair for open Operations assistance escalations that still sit on
 * legacy Lead-waiting statuses from earlier refinements. Does not fabricate
 * guidance or resolutions; only moves to the correct direct Developer/Ops state
 * based on persisted events.
 */
export async function repairOpenOpsAssistanceRouting(prisma: PrismaClient) {
  const open = await prisma.deliveryEscalation.findMany({
    where: {
      origin: 'OPERATIONS_ASSISTANCE',
      isActive: true,
      status: { not: 'RESOLVED' },
    },
    include: {
      events: {
        orderBy: { createdAt: 'asc' },
        select: { kind: true },
      },
    },
  })

  const repairs: Array<{
    escalationId: string
    from: string
    to: string
    reason: string
  }> = []

  for (const escalation of open) {
    const kinds = escalation.events.map((e) => e.kind)
    const lastConfirmIdx = kinds.lastIndexOf('DEVELOPER_CONFIRMED_RESOLUTION')
    const lastDevBlockedIdx = kinds.lastIndexOf('DEVELOPER_STILL_BLOCKED')
    const lastOpsBlockedIdx = kinds.lastIndexOf('OPS_STILL_BLOCKED')

    let nextStatus: 'AWAITING_DEVELOPER_VERIFICATION' | 'AWAITING_OPS_VERIFICATION' | null =
      null
    let reason = ''

    if (lastConfirmIdx >= 0 && lastConfirmIdx > lastOpsBlockedIdx) {
      nextStatus = 'AWAITING_OPS_VERIFICATION'
      reason = 'Developer resolution submitted; awaiting Operations verification'
    } else if (
      lastDevBlockedIdx >= 0 &&
      lastDevBlockedIdx > lastConfirmIdx &&
      lastDevBlockedIdx > lastOpsBlockedIdx
    ) {
      nextStatus = 'AWAITING_OPS_VERIFICATION'
      reason = 'Developer requested additional Operations details'
    } else if (escalation.status === 'AWAITING_LEAD_RESPONSE' || escalation.status === 'OPEN') {
      nextStatus = 'AWAITING_DEVELOPER_VERIFICATION'
      reason = 'Ops assistance no longer routes through Development Lead'
    } else if (
      escalation.status === 'AWAITING_OPS_VERIFICATION' ||
      escalation.status === 'AWAITING_DEVELOPER_VERIFICATION'
    ) {
      continue
    } else {
      nextStatus = 'AWAITING_DEVELOPER_VERIFICATION'
      reason = 'Normalize open Ops assistance to Developer action'
    }

    if (!nextStatus || nextStatus === escalation.status) continue

    await prisma.deliveryEscalation.update({
      where: { id: escalation.id },
      data: { status: nextStatus },
    })
    repairs.push({
      escalationId: escalation.id,
      from: escalation.status,
      to: nextStatus,
      reason,
    })
  }

  return repairs
}

export async function listLeadEscalations(prisma: PrismaClient) {
  // Lead queue is Developer-originated blockers only.
  // Operations assistance routes directly to the assigned Developer.
  return prisma.deliveryEscalation.findMany({
    where: {
      isActive: true,
      status: {
        in: [
          'OPEN',
          'AWAITING_LEAD_RESPONSE',
          'AWAITING_DEVELOPER_VERIFICATION',
        ],
      },
      origin: 'DEVELOPER_BLOCKER',
    },
    include: {
      request: {
        select: { id: true, publicId: true, status: true, projectValues: true },
      },
      flow: {
        select: { id: true, flowKey: true, name: true, platform: true },
      },
      reporter: { select: { id: true, name: true, email: true } },
      assignedDeveloper: { select: { id: true, name: true, email: true } },
      executionCycle: {
        select: {
          id: true,
          stage: true,
          isBlocked: true,
          version: true,
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  })
}

type EscalationWithEvents = Prisma.DeliveryEscalationGetPayload<{
  include: {
    events: true
    aiCommunications: true
    reporter: { select: { id: true; name: true; email: true; role: true } }
    assignedDeveloper: {
      select: { id: true; name: true; email: true; role: true }
    }
    executionCycle: {
      select: { id: true; stage: true; isBlocked: true; interruptedStage: true }
    }
    flow: { select: { id: true; flowKey: true; name: true } }
    request: { select: { id: true; publicId: true; status: true } }
  }
}>

function mapEventBusiness(event: {
  id: string
  kind: EscalationEventKind
  actorId: string | null
  businessBody: string | null
  createdAt: Date
  payload: Prisma.JsonValue
}) {
  return {
    id: event.id,
    kind: event.kind,
    actorId: event.actorId,
    businessBody: event.businessBody,
    createdAt: event.createdAt,
    payload: event.payload,
  }
}

function mapEventTechnical(event: {
  id: string
  kind: EscalationEventKind
  actorId: string | null
  technicalBody: string | null
  businessBody: string | null
  isTechnicalRestricted: boolean
  createdAt: Date
  payload: Prisma.JsonValue
}) {
  return {
    id: event.id,
    kind: event.kind,
    actorId: event.actorId,
    technicalBody: event.technicalBody,
    businessBody: event.businessBody,
    isTechnicalRestricted: event.isTechnicalRestricted,
    createdAt: event.createdAt,
    payload: event.payload,
  }
}

/** Full technical view for Development Lead / assigned Developer / Admin. */
export function toTechnicalView(escalation: EscalationWithEvents) {
  return {
    id: escalation.id,
    status: escalation.status,
    origin: escalation.origin as DeliveryEscalationOrigin,
    interruptedStage: escalation.interruptedStage,
    isActive: escalation.isActive,
    resolvedAt: escalation.resolvedAt,
    reporter: escalation.reporter,
    assignedDeveloper: escalation.assignedDeveloper,
    executionCycle: escalation.executionCycle,
    flow: escalation.flow,
    request: escalation.request,
    events: escalation.events.map(mapEventTechnical),
    aiCommunications: escalation.aiCommunications.map((c) => ({
      id: c.id,
      kind: c.kind,
      technicalSummary: c.technicalSummary,
      businessUpdate: c.businessUpdate,
      generationStatus: c.generationStatus,
      generatedAt: c.generatedAt,
    })),
    view: 'technical' as const,
  }
}

/**
 * Operations-side projection for Ops-originated escalations.
 * Includes Ops' own reported technical details and verification history,
 * but never Development Lead guidance or Developer resolution notes.
 */
export function toOperationsView(escalation: EscalationWithEvents) {
  const opsVisibleKinds = new Set<EscalationEventKind>([
    'OPS_ASSISTANCE_REQUESTED',
    'OPS_STILL_BLOCKED',
    'OPS_VERIFIED_RESOLUTION',
    'AI_BLOCKER_ANALYSIS',
    'AI_RESOLUTION_UPDATE',
    'BLOCKER_REPORTED',
  ])

  return {
    id: escalation.id,
    status: escalation.status,
    origin: escalation.origin as DeliveryEscalationOrigin,
    interruptedStage: escalation.interruptedStage,
    isActive: escalation.isActive,
    resolvedAt: escalation.resolvedAt,
    reporter: {
      id: escalation.reporter.id,
      name: escalation.reporter.name,
      email: escalation.reporter.email,
      role: escalation.reporter.role,
    },
    assignedDeveloper: escalation.assignedDeveloper
      ? {
          id: escalation.assignedDeveloper.id,
          name: escalation.assignedDeveloper.name,
        }
      : null,
    executionCycle: escalation.executionCycle,
    flow: escalation.flow,
    request: escalation.request,
    events: escalation.events
      .filter((event) => opsVisibleKinds.has(event.kind))
      .map((event) => {
        if (
          event.kind === 'OPS_ASSISTANCE_REQUESTED' ||
          event.kind === 'OPS_STILL_BLOCKED' ||
          event.kind === 'OPS_VERIFIED_RESOLUTION' ||
          event.kind === 'BLOCKER_REPORTED'
        ) {
          return mapEventTechnical(event)
        }
        return mapEventBusiness(event)
      }),
    aiCommunications: escalation.aiCommunications.map((c) => ({
      id: c.id,
      kind: c.kind,
      businessUpdate: c.businessUpdate,
      generationStatus: c.generationStatus,
      generatedAt: c.generatedAt,
    })),
    view: 'operations' as const,
  }
}

/** Business-safe projection — never includes technicalBody / technicalSummary. */
export function toBusinessView(escalation: EscalationWithEvents) {
  return {
    id: escalation.id,
    status: escalation.status,
    origin: escalation.origin as DeliveryEscalationOrigin,
    interruptedStage: escalation.interruptedStage,
    isActive: escalation.isActive,
    resolvedAt: escalation.resolvedAt,
    reporter: {
      id: escalation.reporter.id,
      name: escalation.reporter.name,
    },
    executionCycle: {
      id: escalation.executionCycle.id,
      stage: escalation.executionCycle.stage,
      isBlocked: escalation.executionCycle.isBlocked,
    },
    flow: escalation.flow,
    request: escalation.request,
    events: escalation.events.map(mapEventBusiness),
    aiCommunications: escalation.aiCommunications.map((c) => ({
      id: c.id,
      kind: c.kind,
      businessUpdate: c.businessUpdate,
      generationStatus: c.generationStatus,
      generatedAt: c.generatedAt,
    })),
    view: 'business' as const,
  }
}

export function canViewFullTechnicalEscalation(
  user: AuthUser,
  escalation: {
    assignedDeveloperUserId?: string | null
  },
): boolean {
  if (user.role === 'ADMINISTRATOR') return true
  if (user.role === 'DEVELOPMENT_LEAD') return true
  if (
    user.role === 'DEVELOPER' &&
    escalation.assignedDeveloperUserId === user.id
  ) {
    return true
  }
  return false
}

export function canViewOperationsEscalation(
  user: AuthUser,
  escalation: {
    reporterId?: string | null
    origin: DeliveryEscalationOrigin
  },
): boolean {
  return (
    user.role === 'OPERATIONS_LEAD' &&
    escalation.origin === 'OPERATIONS_ASSISTANCE' &&
    escalation.reporterId === user.id
  )
}

/** @deprecated Prefer canViewFullTechnicalEscalation / canViewOperationsEscalation. */
export function canViewTechnicalEscalation(
  user: AuthUser,
  escalation: {
    assignedDeveloperUserId?: string | null
    reporterId?: string | null
    origin: DeliveryEscalationOrigin
  },
): boolean {
  return (
    canViewFullTechnicalEscalation(user, escalation) ||
    canViewOperationsEscalation(user, escalation)
  )
}

export async function getEscalationForUser(
  prisma: PrismaClient,
  escalationId: string,
  user: AuthUser,
) {
  const escalation = await prisma.deliveryEscalation.findUnique({
    where: { id: escalationId },
    include: {
      events: { orderBy: { createdAt: 'asc' } },
      aiCommunications: { orderBy: { createdAt: 'asc' } },
      reporter: { select: { id: true, name: true, email: true, role: true } },
      assignedDeveloper: {
        select: { id: true, name: true, email: true, role: true },
      },
      executionCycle: {
        select: {
          id: true,
          stage: true,
          isBlocked: true,
          interruptedStage: true,
        },
      },
      flow: { select: { id: true, flowKey: true, name: true } },
      request: { select: { id: true, publicId: true, status: true } },
    },
  })
  if (!escalation) {
    throw httpError('Escalation not found', 404, 'NOT_FOUND')
  }
  if (canViewFullTechnicalEscalation(user, escalation)) {
    return toTechnicalView(escalation)
  }
  if (canViewOperationsEscalation(user, escalation)) {
    return toOperationsView(escalation)
  }
  return toBusinessView(escalation)
}
