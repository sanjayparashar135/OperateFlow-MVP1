import type { PrismaClient } from '../../db/prisma.js'
import { calculateCompleteness } from '../intake/completeness.js'
import { DatabaseJiraIntegration } from '../integrations/jira-db.js'
import { DatabaseServiceNowIntegration } from '../integrations/servicenow-db.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

function textValue(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (value == null) return ''
  if (Array.isArray(value)) return value.map(String).join(', ')
  return String(value)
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
    `Project: ${textValue(input.projectValues, 'projectName') || 'Untitled'}`,
    `Business Priority: ${textValue(input.projectValues, 'businessPriority') || 'Medium'}`,
    `Stakeholders: ${textValue(input.projectValues, 'stakeholders')}`,
    `Business Context: ${textValue(input.projectValues, 'businessContext')}`,
    '',
    'Integration Flows:',
  ]

  for (const flow of input.flows) {
    lines.push(
      `- ${flow.flowKey} ${flow.name} (${flow.platform} / ${flow.requestType})`,
    )
    const acceptance = textValue(flow.values, 'acceptanceCriteria')
    if (acceptance) lines.push(`  Acceptance Criteria: ${acceptance}`)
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
  const values = input.flow.values
  const parts = [
    `Project: ${textValue(project, 'projectName')}`,
    `Flow: ${input.flow.flowKey} — ${input.flow.name}`,
    `Platform: ${input.flow.platform}`,
    `Request Type: ${input.flow.requestType}`,
    `Business Context: ${textValue(project, 'businessContext')}`,
  ]

  for (const [key, value] of Object.entries(values)) {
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

  // Pre-validate outside the write transaction for clear errors.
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
    throw Object.assign(
      new Error('At least one integration flow is required'),
      { statusCode: 400, code: 'NO_FLOWS' },
    )
  }

  const projectValues = asRecord(existing.projectValues)
  const completeness = calculateCompleteness({
    fields: existing.template.fields.map((field) => ({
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
    flows: existing.flows.map((flow) => ({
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

  if (completeness.percent < 100 || completeness.missing.length > 0) {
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

  const submittedAt = new Date()

  try {
    return await prisma.$transaction(async (tx) => {
      // Atomic guard against double-submit / retry races.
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
        textValue(projectValues, 'projectName') || existing.publicId
      const businessPriority =
        textValue(projectValues, 'businessPriority') || 'Medium'

      const serviceNow = await snow.createRequest({
        requestId: existing.id,
        publicId: existing.publicId,
        shortDescription: `OperateFlow: ${projectName}`,
        detailedDescription: buildDetailedDescription({
          publicId: existing.publicId,
          projectValues,
          flows: existing.flows.map((flow) => ({
            flowKey: flow.flowKey,
            name: flow.name,
            platform: flow.platform,
            requestType: flow.requestType,
            values: asRecord(flow.values),
          })),
        }),
        requesterName: existing.requester.name,
        requesterEmail: existing.requester.email,
        projectName,
        businessPriority,
      })

      const jiraRecords = []
      for (const flow of existing.flows) {
        const flowValues = asRecord(flow.values)
        const created = await jira.createIssue({
          requestId: existing.id,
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
          acceptanceCriteria:
            textValue(flowValues, 'acceptanceCriteria') ||
            'Not specified',
        })
        jiraRecords.push(created)

        await tx.intakeFlow.update({
          where: { id: flow.id },
          data: { assessmentStatus: 'PENDING_ASSESSMENT' },
        })
      }

      const refreshed = await tx.intakeRequest.findUniqueOrThrow({
        where: { id: existing.id },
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

      return {
        request: refreshed,
        serviceNow,
        jiraRecords,
        submittedAt,
      }
    })
  } catch (error) {
    const err = error as {
      statusCode?: number
      code?: string
      message?: string
    }
    if (err.statusCode) throw error

    // Unique constraint races (duplicate snow/jira/request) surface as conflict.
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
    // Used only in tests — wraps submit with a hook after SN create.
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
        businessPriority: 'Medium',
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
