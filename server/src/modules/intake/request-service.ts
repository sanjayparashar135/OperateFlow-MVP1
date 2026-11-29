import type {
  FlowRequestType,
  IntegrationPlatform,
  Prisma,
} from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  calculateCompleteness,
  type CompletenessField,
} from './completeness.js'
import { getLatestPublishedTemplate } from './template-service.js'
import {
  mergeValues,
  normalizeIncomingValues,
  stripIncompatibleFlowValues,
} from './values.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

function toCompletenessFields(
  fields: Array<{
    fieldKey: string
    scope: 'PROJECT' | 'FLOW'
    platform: IntegrationPlatform | null
    requestType: FlowRequestType | null
    requiredMode: 'MANDATORY' | 'OPTIONAL' | 'CONDITIONAL'
    condition: unknown
    systemManaged: boolean
    dataType: CompletenessField['dataType']
    allowedValues?: unknown
  }>,
): Array<CompletenessField & { allowedValues?: unknown }> {
  return fields.map((field) => ({
    fieldKey: field.fieldKey,
    scope: field.scope,
    platform: field.platform,
    requestType: field.requestType,
    requiredMode: field.requiredMode,
    condition: field.condition,
    systemManaged: field.systemManaged,
    dataType: field.dataType,
    allowedValues: field.allowedValues,
  }))
}

async function nextPublicId(prisma: PrismaClient): Promise<string> {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const latest = await prisma.intakeRequest.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { publicId: true },
    })
    let next = 1
    if (latest?.publicId) {
      const match = /^OF-REQ-(\d+)$/.exec(latest.publicId)
      if (match) next = Number(match[1]) + 1 + attempt
      else next = (await prisma.intakeRequest.count()) + 1 + attempt
    } else {
      next = (await prisma.intakeRequest.count()) + 1 + attempt
    }
    const candidate = `OF-REQ-${String(next).padStart(5, '0')}`
    const existing = await prisma.intakeRequest.findUnique({
      where: { publicId: candidate },
      select: { id: true },
    })
    if (!existing) return candidate
  }
  return `OF-REQ-${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 90 + 10)}`
}

async function nextFlowKey(
  prisma: PrismaClient,
  requestId: string,
  platform: IntegrationPlatform,
): Promise<string> {
  const prefix =
    platform === 'OIC' ? 'INT' : platform === 'OMFT' ? 'FT' : 'REQ'
  const existing = await prisma.intakeFlow.count({
    where: { requestId, platform },
  })
  return `${prefix}-${String(existing + 1).padStart(3, '0')}`
}

export async function recomputeCompleteness(
  prisma: PrismaClient,
  requestId: string,
) {
  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: {
      flows: { orderBy: { sortOrder: 'asc' } },
      template: { include: { fields: true } },
    },
  })

  const fields = toCompletenessFields(request.template.fields)
  const projectValues = asRecord(request.projectValues)
  const result = calculateCompleteness({
    fields,
    projectValues,
    flows: request.flows.map((flow) => ({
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

  return prisma.intakeRequest.update({
    where: { id: requestId },
    data: { completenessPercent: result.percent },
    include: {
      flows: { orderBy: { sortOrder: 'asc' } },
      requester: {
        select: { id: true, name: true, email: true, role: true },
      },
    },
  })
}

export async function createDraftRequest(
  prisma: PrismaClient,
  user: { id: string; name: string },
  options?: { isEvaluation?: boolean; publicIdPrefix?: string },
) {
  const template = await getLatestPublishedTemplate(prisma)
  const publicId = options?.isEvaluation
    ? `OF-EVAL-${Date.now().toString(36)}-${Math.floor(Math.random() * 90 + 10)}`
    : await nextPublicId(prisma)
  const today = new Date().toISOString().slice(0, 10)

  const created = await prisma.intakeRequest.create({
    data: {
      publicId,
      status: 'DRAFT',
      templateId: template.id,
      templateVersion: template.version,
      requesterId: user.id,
      isEvaluation: options?.isEvaluation ?? false,
      projectValues: {
        requestorName: user.name,
        requestDate: today,
      },
      completenessPercent: 0,
    },
  })

  return recomputeCompleteness(prisma, created.id)
}

export async function updateProjectValues(
  prisma: PrismaClient,
  requestId: string,
  patch: Record<string, unknown>,
) {
  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: { template: { include: { fields: true } } },
  })
  const fields = toCompletenessFields(request.template.fields)

  // Internal underscore markers (resolution state) bypass template validation.
  const markers: Record<string, unknown> = {}
  const fieldPatch: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(patch)) {
    if (key.startsWith('_')) markers[key] = value
    else fieldPatch[key] = value
  }

  const { values, errors } = normalizeIncomingValues(fields, fieldPatch, {
    scope: 'PROJECT',
  })
  if (errors.length > 0) {
    throw Object.assign(new Error(errors.join('; ')), { statusCode: 400 })
  }

  const merged = {
    ...mergeValues(asRecord(request.projectValues), values),
    ...markers,
  }
  // Preserve system-managed fields
  merged.requestorName = asRecord(request.projectValues).requestorName
  merged.requestDate = asRecord(request.projectValues).requestDate

  await prisma.intakeRequest.update({
    where: { id: requestId },
    data: {
      projectValues: merged as Prisma.InputJsonValue,
      contentRevision: { increment: 1 },
    },
  })
  return recomputeCompleteness(prisma, requestId)
}

export async function addFlow(
  prisma: PrismaClient,
  requestId: string,
  input: {
    name: string
    platform: IntegrationPlatform
    requestType: FlowRequestType
    /** Identity fields stored as UNKNOWN only as temporary placeholders. */
    unresolvedIdentity?: Array<'platform' | 'requestType'>
  },
) {
  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: { flows: true },
  })
  const flowKey = await nextFlowKey(prisma, requestId, input.platform)
  const sortOrder = request.flows.length

  const values: Record<string, unknown> = { notes: '' }
  if (input.unresolvedIdentity?.includes('platform')) {
    values._unresolvedPlatform = true
  }
  if (input.unresolvedIdentity?.includes('requestType')) {
    values._unresolvedRequestType = true
  }

  await prisma.intakeFlow.create({
    data: {
      requestId,
      flowKey,
      name: input.name.trim(),
      platform: input.platform,
      requestType: input.requestType,
      sortOrder,
      values: values as Prisma.InputJsonValue,
    },
  })
  await prisma.intakeRequest.update({
    where: { id: requestId },
    data: { contentRevision: { increment: 1 } },
  })

  return recomputeCompleteness(prisma, requestId)
}

export async function updateFlow(
  prisma: PrismaClient,
  requestId: string,
  flowId: string,
  input: {
    name?: string
    platform?: IntegrationPlatform
    requestType?: FlowRequestType
    values?: Record<string, unknown>
    confirmDiscardIncompatible?: boolean
  },
) {
  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: {
      template: { include: { fields: true } },
      flows: true,
    },
  })
  const flow = request.flows.find((item) => item.id === flowId)
  if (!flow) {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }

  const nextPlatform = input.platform ?? flow.platform
  const nextType = input.requestType ?? flow.requestType
  const fields = toCompletenessFields(request.template.fields)
  let nextValues = asRecord(flow.values)

  const platformChanged =
    input.platform !== undefined && input.platform !== flow.platform
  const typeChanged =
    input.requestType !== undefined && input.requestType !== flow.requestType

  if (platformChanged || typeChanged) {
    const stripped = stripIncompatibleFlowValues(
      nextValues,
      fields,
      nextPlatform,
      nextType,
    )
    const discardedKeys = Object.keys(nextValues).filter(
      (key) => !(key in stripped) && !key.startsWith('_unresolved'),
    )
    if (discardedKeys.length > 0 && !input.confirmDiscardIncompatible) {
      throw Object.assign(
        new Error(
          `Changing platform/request type will discard incompatible fields: ${discardedKeys.join(', ')}`,
        ),
        {
          statusCode: 409,
          code: 'INCOMPATIBLE_FIELD_DISCARD',
          discardedKeys,
        },
      )
    }
    nextValues = stripped
    // Explicit identity updates clear placeholder markers (PROVIDED or CONFIRMED_TBD).
    if (input.platform !== undefined) delete nextValues._unresolvedPlatform
    if (input.requestType !== undefined) delete nextValues._unresolvedRequestType
  }

  if (input.values) {
    const { values, errors } = normalizeIncomingValues(fields, input.values, {
      scope: 'FLOW',
      platform: nextPlatform,
      requestType: nextType,
    })
    if (errors.length > 0) {
      throw Object.assign(new Error(errors.join('; ')), { statusCode: 400 })
    }
    nextValues = mergeValues(nextValues, values)
  }

  // Keep identity fields system-owned on the row, mirrored into values for completeness.
  nextValues.flowKey = flow.flowKey
  nextValues.platform = nextPlatform
  nextValues.flowRequestType = nextType
  nextValues.flowName = (input.name ?? flow.name).trim()

  await prisma.intakeFlow.update({
    where: { id: flowId },
    data: {
      name: (input.name ?? flow.name).trim(),
      platform: nextPlatform,
      requestType: nextType,
      values: nextValues as Prisma.InputJsonValue,
    },
  })
  await prisma.intakeRequest.update({
    where: { id: requestId },
    data: { contentRevision: { increment: 1 } },
  })

  return recomputeCompleteness(prisma, requestId)
}

export async function deleteFlow(
  prisma: PrismaClient,
  requestId: string,
  flowId: string,
) {
  const flow = await prisma.intakeFlow.findFirst({
    where: { id: flowId, requestId },
  })
  if (!flow) {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }
  await prisma.intakeFlow.delete({ where: { id: flowId } })
  await prisma.intakeRequest.update({
    where: { id: requestId },
    data: { contentRevision: { increment: 1 } },
  })
  return recomputeCompleteness(prisma, requestId)
}

/** Delete a requester-owned draft only. Submitted requests are rejected. */
export async function deleteDraftRequest(
  prisma: PrismaClient,
  input: { requestId: string; requesterId: string },
) {
  const existing = await prisma.intakeRequest.findUnique({
    where: { id: input.requestId },
    select: { id: true, status: true, requesterId: true, publicId: true },
  })
  if (!existing || existing.requesterId !== input.requesterId) {
    throw Object.assign(new Error('Request not found'), { statusCode: 404 })
  }
  if (existing.status !== 'DRAFT') {
    throw Object.assign(
      new Error('Only draft requests can be discarded'),
      { statusCode: 409, code: 'NOT_DRAFT' },
    )
  }

  // Conversations/flows cascade. AI traces keep requestId nullable (SetNull).
  await prisma.intakeRequest.delete({ where: { id: existing.id } })
  return { deleted: true, publicId: existing.publicId }
}
