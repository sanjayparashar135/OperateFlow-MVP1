import type { PrismaClient } from '../../db/prisma.js'
import { calculateCompleteness } from '../intake/completeness.js'
import { addFlow } from '../intake/request-service.js'
import {
  UNKNOWN_FIELD_VALUE,
} from '../intake/template-fields.js'
import { DatabaseJiraIntegration } from '../integrations/jira-db.js'
import { DatabaseServiceNowIntegration } from '../integrations/servicenow-db.js'
import { loadPendingFlowDiscoveries } from '../ai/pending-flows.js'
import { recordRequestHistory } from '../lifecycle/history.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

function textValue(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (value == null) return ''
  if (value === UNKNOWN_FIELD_VALUE) return 'TBD'
  if (Array.isArray(value)) return value.map(String).join(', ')
  return String(value)
}

function displayOrUnknown(value: string, fallback = 'TBD'): string {
  const trimmed = value.trim()
  if (!trimmed || trimmed === UNKNOWN_FIELD_VALUE) {
    return 'TBD'
  }
  return trimmed
}

function buildDetailedDescription(input: {
  publicId: string
  projectValues: Record<string, unknown>
  flows: Array<{
    flowKey: string
    name: string
    platform: string
    requestType: string
    values: Record<string, unknown>
  }>
}): string {
  const lines: string[] = [
    `OperateFlow Request: ${input.publicId}`,
    `Title: ${displayOrUnknown(textValue(input.projectValues, 'projectName'), 'Untitled')}`,
    `Project Code: ${displayOrUnknown(textValue(input.projectValues, 'projectCode'))}`,
    `Expected Go-Live: ${displayOrUnknown(textValue(input.projectValues, 'expectedGoLiveDate'))}`,
    `Expected Business Logic: ${displayOrUnknown(textValue(input.projectValues, 'expectedBusinessLogic'))}`,
    '',
    'Integration Requirements:',
  ]

  for (const flow of input.flows) {
    lines.push(
      `- ${flow.flowKey} ${flow.name} (Technology: ${flow.platform} / Request Type: ${flow.requestType})`,
    )
  }

  return lines.join('\n')
}

function buildFlowRequirementDescription(input: {
  projectValues: Record<string, unknown>
  flow: {
    flowKey: string
    name: string
    platform: string
    requestType: string
    values: Record<string, unknown>
  }
}): string {
  const project = input.projectValues
  const parts = [
    `Title: ${displayOrUnknown(textValue(project, 'projectName'), 'Untitled')}`,
    `Flow: ${input.flow.flowKey} — ${input.flow.name}`,
    `Technology: ${input.flow.platform}`,
    `Request Type: ${input.flow.requestType}`,
    `Project Code: ${displayOrUnknown(textValue(project, 'projectCode'))}`,
    `Expected Go-Live: ${displayOrUnknown(textValue(project, 'expectedGoLiveDate'))}`,
    `Expected Business Logic: ${displayOrUnknown(textValue(project, 'expectedBusinessLogic'))}`,
  ]

  for (const [key, value] of Object.entries(input.flow.values)) {
    if (
      key === 'flowKey' ||
      key === 'flowName' ||
      key === 'platform' ||
      key === 'flowRequestType'
    ) {
      continue
    }
    if (value == null || value === '') continue
    parts.push(
      `${key}: ${Array.isArray(value) ? value.join(', ') : String(value)}`,
    )
  }

  return parts.join('\n')
}

/**
 * Ensures at least one flow exists for staging. Uses pending discoveries when
 * available; otherwise creates an UNKNOWN/UNKNOWN placeholder so submission
 * can proceed without fabricating OIC/NEW defaults.
 */
async function ensureFlowForSubmission(
  prisma: PrismaClient,
  requestId: string,
): Promise<void> {
  const existing = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: {
      flows: true,
      conversations: {
        orderBy: { updatedAt: 'desc' },
        take: 1,
        include: { messages: { orderBy: { createdAt: 'desc' }, take: 40 } },
      },
    },
  })

  if (existing.flows.length > 0) return

  const pending = loadPendingFlowDiscoveries(
    existing.conversations[0]?.messages ?? [],
  )
  const first = pending[0]
  const projectValues = asRecord(existing.projectValues)
  const name =
    first?.name?.trim() ||
    textValue(projectValues, 'projectName') ||
    'Integration requirement'

  await addFlow(prisma, requestId, {
    name,
    platform: first?.platform ?? 'UNKNOWN',
    requestType: first?.requestType ?? 'UNKNOWN',
  })
}

export async function submitRequest(
  prisma: PrismaClient,
  input: {
    requestId: string
    requesterId: string
    confirm: boolean
  },
) {
  if (!input.confirm) {
    throw Object.assign(
      new Error('Explicit confirmation is required to submit'),
      { statusCode: 400, code: 'CONFIRMATION_REQUIRED' },
    )
  }

  const existing = await prisma.intakeRequest.findUnique({
    where: { id: input.requestId },
    include: {
      flows: { orderBy: { sortOrder: 'asc' } },
      template: { include: { fields: true } },
      requester: { select: { id: true, name: true, email: true } },
      serviceNowRecord: true,
    },
  })

  if (!existing || existing.requesterId !== input.requesterId) {
    throw Object.assign(new Error('Request not found'), { statusCode: 404 })
  }

  if (existing.status !== 'DRAFT') {
    throw Object.assign(
      new Error('Request has already been submitted'),
      { statusCode: 409, code: 'ALREADY_SUBMITTED' },
    )
  }

  if (existing.serviceNowRecord) {
    throw Object.assign(
      new Error('Request has already been submitted'),
      { statusCode: 409, code: 'ALREADY_SUBMITTED' },
    )
  }

  if (existing.flows.length === 0) {
    await ensureFlowForSubmission(prisma, input.requestId)
  }

  const refreshedPre = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: input.requestId },
    include: {
      flows: { orderBy: { sortOrder: 'asc' } },
      template: { include: { fields: true } },
      requester: { select: { id: true, name: true, email: true } },
    },
  })

  const projectValues = asRecord(refreshedPre.projectValues)
  const completeness = calculateCompleteness({
    fields: refreshedPre.template.fields.map((field) => ({
      fieldKey: field.fieldKey,
      scope: field.scope,
      platform: field.platform,
      requestType: field.requestType,
      requiredMode: field.requiredMode,
      condition: field.condition,
      systemManaged: field.systemManaged,
      dataType: field.dataType,
    })),
    projectValues,
    flows: refreshedPre.flows.map((flow) => ({
      platform: flow.platform,
      requestType: flow.requestType,
      values: {
        flowKey: flow.flowKey,
        flowName: flow.name,
        platform: flow.platform,
        flowRequestType: flow.requestType,
        ...asRecord(flow.values),
      },
    })),
  })

  // Build 8: do not block on optional fields. Only fail when mandatory gaps remain.
  if (completeness.missing.length > 0 && completeness.percent < 100) {
    throw Object.assign(
      new Error('Request is incomplete and cannot be submitted'),
      {
        statusCode: 400,
        code: 'INCOMPLETE',
        missing: completeness.missing,
        completeness,
      },
    )
  }

  if (refreshedPre.flows.length === 0) {
    throw Object.assign(
      new Error('Unable to prepare an integration requirement for submission'),
      { statusCode: 400, code: 'NO_FLOWS' },
    )
  }

  const submittedAt = new Date()

  try {
    return await prisma.$transaction(async (tx) => {
      const locked = await tx.intakeRequest.updateMany({
        where: {
          id: input.requestId,
          status: 'DRAFT',
          requesterId: input.requesterId,
        },
        data: {
          status: 'SUBMITTED',
          submittedAt,
        },
      })

      if (locked.count !== 1) {
        throw Object.assign(
          new Error('Request has already been submitted'),
          { statusCode: 409, code: 'ALREADY_SUBMITTED' },
        )
      }

      const snow = new DatabaseServiceNowIntegration(tx)
      const jira = new DatabaseJiraIntegration(tx)

      const projectName =
        displayOrUnknown(textValue(projectValues, 'projectName'), refreshedPre.publicId)
      const businessPriority = 'Not specified'

      const serviceNow = await snow.createRequest({
        requestId: refreshedPre.id,
        publicId: refreshedPre.publicId,
        shortDescription: `OperateFlow: ${projectName}`,
        detailedDescription: buildDetailedDescription({
          publicId: refreshedPre.publicId,
          projectValues,
          flows: refreshedPre.flows.map((flow) => ({
            flowKey: flow.flowKey,
            name: flow.name,
            platform: flow.platform,
            requestType: flow.requestType,
            values: asRecord(flow.values),
          })),
        }),
        requesterName: refreshedPre.requester.name,
        requesterEmail: refreshedPre.requester.email,
        projectName,
        businessPriority,
      })

      const jiraRecords = []
      for (const flow of refreshedPre.flows) {
        const flowValues = asRecord(flow.values)
        const businessLogic = displayOrUnknown(
          textValue(projectValues, 'expectedBusinessLogic'),
          'Not provided',
        )
        const created = await jira.createIssue({
          requestId: refreshedPre.id,
          flowId: flow.id,
          serviceNowId: serviceNow.id,
          summary: `${flow.flowKey}: ${flow.name}`,
          requirementDescription: buildFlowRequirementDescription({
            projectValues,
            flow: {
              flowKey: flow.flowKey,
              name: flow.name,
              platform: flow.platform,
              requestType: flow.requestType,
              values: flowValues,
            },
          }),
          platform: flow.platform,
          requestType: flow.requestType,
          acceptanceCriteria: businessLogic,
        })
        jiraRecords.push(created)

        await tx.intakeFlow.update({
          where: { id: flow.id },
          data: { assessmentStatus: 'PENDING_ASSESSMENT' },
        })
      }

      const refreshed = await tx.intakeRequest.findUniqueOrThrow({
        where: { id: refreshedPre.id },
        include: {
          flows: { orderBy: { sortOrder: 'asc' } },
          requester: {
            select: { id: true, name: true, email: true, role: true },
          },
          serviceNowRecord: true,
          jiraRecords: { orderBy: { createdAt: 'asc' } },
          template: {
            include: { fields: { orderBy: { displayOrder: 'asc' } } },
          },
        },
      })

      await recordRequestHistory(tx, {
        requestId: refreshed.id,
        eventType: 'REQUEST_SUBMITTED',
        actorId: input.requesterId,
        actorRole: refreshed.requester.role,
        previousStatus: 'DRAFT',
        newStatus: 'SUBMITTED',
        detail: 'Request submitted for assessment',
        createdAt: submittedAt,
      })

      return {
        request: refreshed,
        serviceNow,
        jiraRecords,
        submittedAt,
      }
    }).then(async (result) => {
      // Indicative historical estimation — never fails a valid submission.
      try {
        const { persistIndicativeEstimationsForRequest } = await import(
          '../estimation/baseline-service.js'
        )
        await persistIndicativeEstimationsForRequest(prisma, result.request.id)
        const withIndicative = await prisma.intakeRequest.findUniqueOrThrow({
          where: { id: result.request.id },
          include: {
            flows: { orderBy: { sortOrder: 'asc' } },
            requester: {
              select: { id: true, name: true, email: true, role: true },
            },
            serviceNowRecord: true,
            jiraRecords: { orderBy: { createdAt: 'asc' } },
            template: {
              include: { fields: { orderBy: { displayOrder: 'asc' } } },
            },
          },
        })
        return { ...result, request: withIndicative }
      } catch {
        return result
      }
    })
  } catch (error) {
    const err = error as {
      statusCode?: number
      code?: string
      message?: string
    }
    if (err.statusCode) throw error

    const prismaError = error as { code?: string }
    if (prismaError.code === 'P2002') {
      throw Object.assign(
        new Error('Request has already been submitted'),
        { statusCode: 409, code: 'ALREADY_SUBMITTED' },
      )
    }
    throw error
  }
}

export type SubmissionResult = Awaited<ReturnType<typeof submitRequest>>

export function serializeSubmissionError(error: unknown): {
  statusCode: number
  body: Record<string, unknown>
} {
  const err = error as {
    statusCode?: number
    code?: string
    message?: string
    missing?: unknown
    completeness?: unknown
  }
  return {
    statusCode: err.statusCode ?? 500,
    body: {
      error: err.code ?? 'submission_failed',
      message: err.message ?? 'Submission failed',
      missing: err.missing,
      completeness: err.completeness,
    },
  }
}

/** Helper used by tests to force integration failure mid-transaction. */
export async function submitRequestWithHooks(
  prisma: PrismaClient,
  input: {
    requestId: string
    requesterId: string
    confirm: boolean
    afterServiceNow?: () => Promise<void>
  },
) {
  if (input.afterServiceNow) {
    const existing = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: input.requestId },
      include: {
        flows: true,
        template: { include: { fields: true } },
        requester: true,
      },
    })

    return prisma.$transaction(async (tx) => {
      const locked = await tx.intakeRequest.updateMany({
        where: {
          id: input.requestId,
          status: 'DRAFT',
          requesterId: input.requesterId,
        },
        data: { status: 'SUBMITTED', submittedAt: new Date() },
      })
      if (locked.count !== 1) {
        throw Object.assign(new Error('Already submitted'), {
          statusCode: 409,
        })
      }

      const snow = new DatabaseServiceNowIntegration(tx)
      const projectValues = asRecord(existing.projectValues)
      const serviceNow = await snow.createRequest({
        requestId: existing.id,
        publicId: existing.publicId,
        shortDescription: 'hook-test',
        detailedDescription: 'hook-test',
        requesterName: existing.requester.name,
        requesterEmail: existing.requester.email,
        projectName: textValue(projectValues, 'projectName') || 'Test',
        businessPriority: 'Not specified',
      })

      await input.afterServiceNow!()

      const jira = new DatabaseJiraIntegration(tx)
      for (const flow of existing.flows) {
        await jira.createIssue({
          requestId: existing.id,
          flowId: flow.id,
          serviceNowId: serviceNow.id,
          summary: flow.name,
          requirementDescription: flow.name,
          platform: flow.platform,
          requestType: flow.requestType,
          acceptanceCriteria: 'n/a',
        })
      }

      return tx.intakeRequest.findUniqueOrThrow({
        where: { id: existing.id },
      })
    })
  }

  return submitRequest(prisma, input)
}
