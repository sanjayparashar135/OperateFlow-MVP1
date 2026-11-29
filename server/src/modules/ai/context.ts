import type { PrismaClient } from '../../db/prisma.js'
import {
  calculateCompleteness,
  isFieldRequiredForCompleteness,
  type CompletenessField,
} from '../intake/completeness.js'
import { UNKNOWN_FIELD_VALUE } from '../intake/template-fields.js'
import {
  summarizeIntakeReadiness,
  type FieldResolutionState,
} from './field-resolution.js'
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
    .filter((field) => !field.systemManaged || field.structurallyEssential)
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
      systemManaged: field.systemManaged,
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

/**
 * Build 8: always supply the complete simplified template from the first
 * substantive message. Do not filter technology-specific knowledge.
 */
export function selectRelevantTemplateFields(
  fields: TemplateFieldGuidance[],
  _flows?: IntakeAiContext['request']['flows'],
  _pending?: PendingFlowDiscovery[],
): TemplateFieldGuidance[] {
  return fields
}

function classifyFieldState(value: unknown): 'unset' | 'provided' | 'unknown' {
  if (value === null || value === undefined) return 'unset'
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return 'unset'
    if (trimmed === UNKNOWN_FIELD_VALUE) return 'unknown'
    return 'provided'
  }
  if (Array.isArray(value)) return value.length === 0 ? 'unset' : 'provided'
  return 'provided'
}

function toLegacyState(state: FieldResolutionState): 'unset' | 'provided' | 'unknown' {
  if (state === 'UNRESOLVED') return 'unset'
  if (state === 'CONFIRMED_TBD') return 'unknown'
  return 'provided'
}

function draftSummary(context: IntakeAiContext) {
  const readiness = summarizeIntakeReadiness({
    projectValues: context.request.projectValues,
    flows: context.request.flows,
    pendingFlowDiscoveries: context.pendingFlowDiscoveries,
  })
  const projectFieldStates: Record<string, string> = {}
  for (const [key, value] of Object.entries(context.request.projectValues)) {
    projectFieldStates[key] = classifyFieldState(value)
  }
  projectFieldStates.projectCode = toLegacyState(readiness.fields.projectCode)
  projectFieldStates.expectedGoLiveDate = toLegacyState(
    readiness.fields.expectedGoLiveDate,
  )
  projectFieldStates.expectedBusinessLogic = toLegacyState(
    readiness.fields.expectedBusinessLogic,
  )

  return {
    publicId: context.request.publicId,
    contentRevision: context.request.contentRevision,
    completenessPercent: context.request.completenessPercent,
    projectValues: context.request.projectValues,
    projectFieldStates,
    fieldResolution: readiness.fields,
    unresolvedFields: readiness.unresolvedFields,
    addressedCount: readiness.addressedCount,
    intakeReady: readiness.intakeReady,
    flows: context.request.flows.map((flow) => ({
      flowKey: flow.flowKey,
      name: flow.name,
      platform: flow.platform,
      requestType: flow.requestType,
      values: flow.values,
      technologyState: toLegacyState(readiness.fields.technology),
      requestTypeState: toLegacyState(readiness.fields.requestType),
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
 * Complete simplified template first; dynamic draft/history after (prompt-cache friendly).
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
      complete: true,
      informationAreas: [
        'Technology (OIC | OMFT | UNKNOWN)',
        'Request type (NEW | ENHANCEMENT | UNKNOWN)',
        'Project code',
        'Expected go-live date',
        'Expected business logic',
      ],
      fields: templateFields,
      optionalFieldSemantics: {
        UNRESOLVED: 'Not yet supplied or confirmed — display TBD; ask about this',
        PROVIDED: 'Requester supplied a value',
        CONFIRMED_TBD:
          'Explicitly unavailable / unknown / deferred — display TBD; do not ask again',
        unset: 'Not yet discussed (alias of UNRESOLVED)',
        provided: 'Requester supplied a value',
        unknown: 'Explicitly unknown / skipped / deferred — do not ask again',
        sentinel: UNKNOWN_FIELD_VALUE,
        preferredAskSequence: [
          'technology',
          'requestType',
          'expectedBusinessLogic',
          'projectCode',
          'expectedGoLiveDate',
        ],
        maxFollowUpQuestions: 1,
      },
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
    recentConversation: payload.conversationHistory.slice(-8),
  }
}

/** @deprecated Prefer buildIntelligentIntakeContextPayload */
export function buildConversationContextPayload(context: IntakeAiContext) {
  const capturedProjectKeys = Object.entries(context.request.projectValues)
    .filter(([, value]) => classifyFieldState(value) !== 'unset')
    .map(([key]) => key)

  return {
    draft: draftSummary(context),
    pendingFlowDiscoveries: context.pendingFlowDiscoveries,
    missingRequired: context.missingRequired.slice(0, 12),
    capturedProjectKeys,
    recentConversation: recentConversation(context).slice(-8),
    guidance: {
      askAtMostOneQuestion: true,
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
