import type { PrismaClient } from '../../db/prisma.js'
import {
  calculateCompleteness,
  isFieldRequiredForCompleteness,
  type CompletenessField,
} from '../intake/completeness.js'
import { loadPendingFlowDiscoveries } from './pending-flows.js'
import type { PendingFlowDiscovery } from './schemas.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

/** Prefer full conversation history for normal demos; hard cap for exceptional cases. */
const MAX_HISTORY_MESSAGES = 40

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
      metadata: message.metadata,
    }))

  const pendingFlowDiscoveries = loadPendingFlowDiscoveries(
    request.conversations[0]?.messages ?? [],
  )

  return {
    request: {
      id: request.id,
      publicId: request.publicId,
      templateVersion: request.templateVersion,
      contentRevision: request.contentRevision,
      completenessPercent: request.completenessPercent,
      projectValues,
      flows: flowViews,
      // Included so SSE draft_update / assistant_done never omit schema fields
      // (frontend remount/summary would otherwise crash on missing template).
      template: {
        version: request.template.version,
        fields: request.template.fields.map((field) => ({
          fieldKey: field.fieldKey,
          label: field.label,
          scope: field.scope,
          platform: field.platform,
          requestType: field.requestType,
          requiredMode: field.requiredMode,
          condition: field.condition,
          dataType: field.dataType,
          allowedValues: field.allowedValues,
          systemManaged: field.systemManaged,
          displayOrder: field.displayOrder,
          aiGuidance: field.aiGuidance,
          exampleText: field.exampleText,
        })),
      },
    },
    templateGuidance,
    missingRequired,
    history,
    pendingFlowDiscoveries,
    conversationId: request.conversations[0]?.id ?? null,
  }
}

export type IntakeAiContext = Awaited<ReturnType<typeof loadIntakeAiContext>>

type TemplateFieldGuidance = IntakeAiContext['templateGuidance'][number]

function knownPlatformRequestTypes(
  flows: IntakeAiContext['request']['flows'],
  pending: PendingFlowDiscovery[],
): Array<{ platform: 'OIC' | 'OMFT'; requestType: 'NEW' | 'ENHANCEMENT' }> {
  const pairs = new Map<string, { platform: 'OIC' | 'OMFT'; requestType: 'NEW' | 'ENHANCEMENT' }>()
  for (const flow of flows) {
    pairs.set(`${flow.platform}:${flow.requestType}`, {
      platform: flow.platform,
      requestType: flow.requestType,
    })
  }
  for (const item of pending) {
    if (item.platform && item.requestType) {
      pairs.set(`${item.platform}:${item.requestType}`, {
        platform: item.platform,
        requestType: item.requestType,
      })
    }
  }
  return [...pairs.values()]
}

/**
 * Include project fields always. Include platform-specific flow branches only
 * when that platform/requestType is known. When unknown, omit bulky branches.
 */
export function selectRelevantTemplateFields(
  fields: TemplateFieldGuidance[],
  flows: IntakeAiContext['request']['flows'],
  pending: PendingFlowDiscovery[],
): TemplateFieldGuidance[] {
  const known = knownPlatformRequestTypes(flows, pending)
  const platformKnown = known.length > 0

  return fields.filter((field) => {
    if (field.scope === 'PROJECT') return true
    if (!field.platform && !field.requestType) return true
    if (!platformKnown) {
      return false
    }
    return known.some((pair) => {
      if (field.platform && field.platform !== pair.platform) return false
      if (field.requestType && field.requestType !== pair.requestType) {
        return false
      }
      return true
    })
  })
}

function draftSummary(context: IntakeAiContext) {
  return {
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
  }
}

function recentConversation(context: IntakeAiContext) {
  return context.history.map((message) => ({
    role: message.role,
    content: message.content,
    createdAt: message.createdAt,
  }))
}

/** Minimal classifier context — no intake template catalog. */
export function buildClassifierContextPayload(context: IntakeAiContext) {
  return {
    draftSummary: {
      publicId: context.request.publicId,
      flows: context.request.flows.map((flow) => ({
        flowKey: flow.flowKey,
        name: flow.name,
        platform: flow.platform,
        requestType: flow.requestType,
      })),
      projectKeys: Object.keys(context.request.projectValues),
      pendingFlowCount: context.pendingFlowDiscoveries.length,
    },
    recentConversation: recentConversation(context).slice(-4),
  }
}

/**
 * Full IntelligentIntakeAgent turn context.
 * Stable template guidance first; dynamic draft/history after (prompt-cache friendly).
 */
export function buildIntelligentIntakeContextPayload(
  context: IntakeAiContext,
) {
  const templateFields = selectRelevantTemplateFields(
    context.templateGuidance,
    context.request.flows,
    context.pendingFlowDiscoveries,
  )

  return {
    intakeTemplate: {
      version: context.request.templateVersion,
      fields: templateFields,
      fieldMappingHints: {
        projectName: 'official project title',
        valueStatement: 'business value / why this matters',
        providerSystems: 'OIC NEW source/provider systems',
        consumerSystems: 'OIC NEW target/consumer systems',
        businessProcessContext: 'OIC NEW business process / problem context',
        sourceConnectionDetails: 'OMFT NEW source system',
        targetConnectionDetails: 'OMFT NEW target system',
      },
      architectOnlyFieldKeysAvoidAsking: [
        'authenticationMethod',
        'errorHandling',
        'dataTransformation',
        'dataElements',
        'volumetry',
        'monitoringRequirement',
        'securityRequirements',
        'technicalContact',
      ],
    },
    currentFormState: draftSummary(context),
    unresolvedDiscoveries: context.pendingFlowDiscoveries,
    missingRequired: context.missingRequired,
    conversationHistory: recentConversation(context),
  }
}

/** @deprecated Prefer buildIntelligentIntakeContextPayload */
export function buildExtractionContextPayload(context: IntakeAiContext) {
  const payload = buildIntelligentIntakeContextPayload(context)
  return {
    draft: payload.currentFormState,
    pendingFlowDiscoveries: payload.unresolvedDiscoveries,
    missingRequired: payload.missingRequired,
    templateFields: payload.intakeTemplate.fields,
    fieldMappingHints: payload.intakeTemplate.fieldMappingHints,
    recentConversation: payload.conversationHistory.slice(-8),
  }
}

/** @deprecated Prefer buildIntelligentIntakeContextPayload */
export function buildConversationContextPayload(context: IntakeAiContext) {
  const capturedProjectKeys = Object.entries(context.request.projectValues)
    .filter(([, value]) => {
      if (value === null || value === undefined) return false
      if (typeof value === 'string') return value.trim().length > 0
      if (Array.isArray(value)) return value.length > 0
      return true
    })
    .map(([key]) => key)

  return {
    draft: draftSummary(context),
    pendingFlowDiscoveries: context.pendingFlowDiscoveries,
    missingRequired: context.missingRequired.slice(0, 12),
    capturedProjectKeys,
    recentConversation: recentConversation(context).slice(-8),
    guidance: {
      askAtMostTwoQuestions: true,
      prioritizePlatformAndRequestType:
        context.request.flows.length === 0 &&
        context.pendingFlowDiscoveries.some(
          (item) => !item.platform || !item.requestType,
        ),
    },
  }
}

/** @deprecated Prefer buildIntelligentIntakeContextPayload */
export function buildDynamicContextPayload(context: IntakeAiContext) {
  return buildExtractionContextPayload(context)
}
