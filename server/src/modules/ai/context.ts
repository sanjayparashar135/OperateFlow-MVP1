import type { PrismaClient } from '../../db/prisma.js'
import {
  calculateCompleteness,
  isFieldRequiredForCompleteness,
  type CompletenessField,
} from '../intake/completeness.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

const MAX_HISTORY_MESSAGES = 12

export async function loadIntakeAiContext(
  prisma: PrismaClient,
  requestId: string,
) {
  const request = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: {
      flows: { orderBy: { sortOrder: 'asc' } },
      template: { include: { fields: { orderBy: { displayOrder: 'asc' } } } },
      conversations: {
        orderBy: { updatedAt: 'desc' },
        take: 1,
        include: {
          messages: {
            orderBy: { createdAt: 'desc' },
            take: MAX_HISTORY_MESSAGES,
          },
        },
      },
    },
  })

  const fields: CompletenessField[] = request.template.fields.map((field) => ({
    fieldKey: field.fieldKey,
    scope: field.scope,
    platform: field.platform,
    requestType: field.requestType,
    requiredMode: field.requiredMode,
    condition: field.condition,
    systemManaged: field.systemManaged,
    dataType: field.dataType,
  }))

  const projectValues = asRecord(request.projectValues)
  const flowViews = request.flows.map((flow) => ({
    id: flow.id,
    flowKey: flow.flowKey,
    name: flow.name,
    platform: flow.platform,
    requestType: flow.requestType,
    values: asRecord(flow.values),
  }))

  const completeness = calculateCompleteness({
    fields,
    projectValues,
    flows: flowViews.map((flow) => ({
      platform: flow.platform,
      requestType: flow.requestType,
      values: {
        flowKey: flow.flowKey,
        flowName: flow.name,
        platform: flow.platform,
        flowRequestType: flow.requestType,
        ...flow.values,
      },
    })),
  })

  const templateGuidance = request.template.fields
    .filter((field) => !field.systemManaged)
    .map((field) => ({
      fieldKey: field.fieldKey,
      label: field.label,
      scope: field.scope,
      platform: field.platform,
      requestType: field.requestType,
      requiredMode: field.requiredMode,
      condition: field.condition,
      dataType: field.dataType,
      allowedValues: field.allowedValues,
      aiGuidance: field.aiGuidance,
      exampleText: field.exampleText,
    }))

  const missingRequired = completeness.missing.filter((item) => {
    if (item.fieldKey === '_flows') return true
    const field = fields.find((candidate) => candidate.fieldKey === item.fieldKey)
    if (!field) return true
    if (item.scope === 'PROJECT') {
      return isFieldRequiredForCompleteness(field, projectValues)
    }
    const flow = flowViews[item.flowIndex ?? -1]
    if (!flow) return false
    return isFieldRequiredForCompleteness(field, projectValues, {
      platform: flow.platform,
      requestType: flow.requestType,
      values: flow.values,
    })
  })

  const history = [...(request.conversations[0]?.messages ?? [])]
    .reverse()
    .map((message) => ({
      role: message.role,
      content: message.content,
      createdAt: message.createdAt.toISOString(),
    }))

  return {
    request: {
      id: request.id,
      publicId: request.publicId,
      templateVersion: request.templateVersion,
      contentRevision: request.contentRevision,
      completenessPercent: request.completenessPercent,
      projectValues,
      flows: flowViews,
    },
    templateGuidance,
    missingRequired,
    history,
    conversationId: request.conversations[0]?.id ?? null,
  }
}

export function buildDynamicContextPayload(context: Awaited<
  ReturnType<typeof loadIntakeAiContext>
>) {
  return {
    draft: {
      publicId: context.request.publicId,
      contentRevision: context.request.contentRevision,
      completenessPercent: context.request.completenessPercent,
      projectValues: context.request.projectValues,
      flows: context.request.flows.map((flow) => ({
        flowKey: flow.flowKey,
        name: flow.name,
        platform: flow.platform,
        requestType: flow.requestType,
        values: flow.values,
      })),
    },
    missingRequired: context.missingRequired,
    templateFields: context.templateGuidance,
    recentConversation: context.history,
  }
}
