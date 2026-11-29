import { z } from 'zod'

export const intentSchema = z.object({
  intent: z.enum([
    'new_requirement',
    'additional_information',
    'correction',
    'clarification_question',
    'review_request',
    'process_question',
    'unrelated',
  ]),
  confidence: z.number().min(0).max(1),
  rationale: z.string(),
  targetsExistingFlowKey: z.string().nullable(),
  mentionsNewFlow: z.boolean(),
  /**
   * Concise reply for general/process/unrelated conversation.
   * Null when IntelligentIntakeAgent should handle the turn.
   */
  generalResponse: z.string().nullable(),
})

export type IntentClassification = z.infer<typeof intentSchema>

const platformSchema = z.enum(['OIC', 'OMFT', 'UNKNOWN'])
const requestTypeSchema = z.enum(['NEW', 'ENHANCEMENT', 'UNKNOWN'])

const fieldUpdateSchema = z.object({
  fieldKey: z.string(),
  value: z.union([z.string(), z.boolean(), z.array(z.string())]),
  confidence: z.enum(['high', 'medium', 'low']),
  explicitCorrection: z.boolean(),
})

export const pendingFlowDiscoverySchema = z.object({
  provisionalKey: z.string(),
  name: z.string().nullable(),
  sourceSystem: z.string().nullable(),
  targetSystem: z.string().nullable(),
  businessProblem: z.string().nullable(),
  notes: z.string().nullable(),
  platform: platformSchema.nullable(),
  requestType: requestTypeSchema.nullable(),
  otherFacts: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
    }),
  ),
})

export type PendingFlowDiscovery = z.infer<typeof pendingFlowDiscoverySchema>

const followUpQuestionSchema = z.object({
  questionId: z.string(),
  fieldKey: z.string().nullable(),
  flowKey: z.string().nullable(),
  prompt: z.string(),
  selectionMode: z.enum(['single', 'multiple']),
  /** Null or empty = free-text question with no clickable choices. */
  options: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        value: z.string(),
      }),
    )
    .nullable(),
})

const unknownFieldSchema = z.object({
  fieldKey: z.string(),
  scope: z.enum(['PROJECT', 'FLOW']),
  flowKey: z.string().nullable(),
  reason: z.enum(['unknown', 'skipped', 'deferred']),
})

const businessLogicResolutionSchema = z.enum([
  'UNRESOLVED',
  'PROVIDED',
  'CONFIRMED_TBD',
])

/**
 * Simplified IntelligentIntakeAgent output contract (Build 8).
 */
export const intelligentIntakeResultSchema = z.object({
  assistantMessage: z.string(),
  requestTitle: z.string().nullable(),
  projectUpdates: z.array(fieldUpdateSchema),
  flowOperations: z.array(
    z.object({
      operation: z.enum(['add_flow', 'update_flow']),
      flowKey: z.string().nullable(),
      name: z.string().nullable(),
      platform: platformSchema.nullable(),
      requestType: requestTypeSchema.nullable(),
      fieldUpdates: z.array(fieldUpdateSchema),
    }),
  ),
  pendingFlowDiscoveries: z.array(pendingFlowDiscoverySchema),
  unknownFields: z.array(unknownFieldSchema).default([]),
  /**
   * LLM sufficiency assessment for expectedBusinessLogic.
   * Null when unchanged this turn. Server persists and owns readiness.
   */
  businessLogicResolution: businessLogicResolutionSchema.nullable().default(null),
  followUpQuestions: z.array(followUpQuestionSchema).max(1),
  ambiguities: z.array(z.string()),
  intakeReady: z.boolean(),
})

export type IntelligentIntakeResult = z.infer<
  typeof intelligentIntakeResultSchema
>

/**
 * Persistence-facing subset used by apply-updates.
 */
export const extractionResultSchema = z.object({
  projectUpdates: z.array(fieldUpdateSchema),
  flowOperations: z.array(
    z.object({
      operation: z.enum(['add_flow', 'update_flow']),
      flowKey: z.string().nullable(),
      name: z.string().nullable(),
      platform: platformSchema.nullable(),
      requestType: requestTypeSchema.nullable(),
      fieldUpdates: z.array(fieldUpdateSchema),
    }),
  ),
  pendingFlowDiscoveries: z.array(pendingFlowDiscoverySchema),
  ambiguities: z.array(z.string()),
  businessLogicResolution: businessLogicResolutionSchema.nullable().optional(),
})

export type ExtractionResult = z.infer<typeof extractionResultSchema>

/** @deprecated Use ExtractionResult; retained for apply-updates compatibility aliases. */
export type IntakeTurnResult = ExtractionResult

const UNKNOWN_SENTINEL = '__UNKNOWN__'

/**
 * Deterministic adapter from simplified AI contract → persistence extraction.
 * Maps requestTitle and explicit unknown markers onto validated field updates.
 */
export function toExtractionResult(
  result: IntelligentIntakeResult,
): ExtractionResult {
  const projectUpdates = [...result.projectUpdates]
  const flowOperations = result.flowOperations.map((op) => ({
    ...op,
    fieldUpdates: [...op.fieldUpdates],
  }))
  const pendingFlowDiscoveries = result.pendingFlowDiscoveries.map((item) => ({
    ...item,
    otherFacts: [...item.otherFacts],
  }))

  if (result.requestTitle?.trim()) {
    const hasTitle = projectUpdates.some((u) => u.fieldKey === 'projectName')
    if (!hasTitle) {
      projectUpdates.push({
        fieldKey: 'projectName',
        value: result.requestTitle.trim(),
        confidence: 'high',
        explicitCorrection: false,
      })
    }
  }

  let unknownPlatform = false
  let unknownRequestType = false
  let businessLogicResolution = result.businessLogicResolution ?? null

  for (const unknown of result.unknownFields ?? []) {
    if (unknown.scope === 'PROJECT') {
      if (
        !projectUpdates.some((u) => u.fieldKey === unknown.fieldKey) &&
        ['projectCode', 'expectedGoLiveDate', 'expectedBusinessLogic'].includes(
          unknown.fieldKey,
        )
      ) {
        projectUpdates.push({
          fieldKey: unknown.fieldKey,
          value: UNKNOWN_SENTINEL,
          confidence: 'high',
          explicitCorrection: true,
        })
      }
      if (unknown.fieldKey === 'expectedBusinessLogic') {
        businessLogicResolution = 'CONFIRMED_TBD'
      }
      continue
    }

    if (unknown.fieldKey === 'platform') unknownPlatform = true
    if (unknown.fieldKey === 'flowRequestType') unknownRequestType = true
  }

  if (
    !businessLogicResolution &&
    projectUpdates.some(
      (update) =>
        update.fieldKey === 'expectedBusinessLogic' &&
        String(update.value) === UNKNOWN_SENTINEL,
    )
  ) {
    businessLogicResolution = 'CONFIRMED_TBD'
  }

  if (unknownPlatform || unknownRequestType) {
    const target =
      flowOperations.find(
        (op) => op.operation === 'update_flow' || op.operation === 'add_flow',
      ) ?? null

    if (target) {
      if (unknownPlatform && !target.platform) target.platform = 'UNKNOWN'
      if (unknownRequestType && !target.requestType) target.requestType = 'UNKNOWN'
    } else if (pendingFlowDiscoveries.length > 0) {
      const pending = pendingFlowDiscoveries[0]!
      if (unknownPlatform && pending.platform == null) pending.platform = 'UNKNOWN'
      if (unknownRequestType && pending.requestType == null) {
        pending.requestType = 'UNKNOWN'
      }
    } else {
      flowOperations.push({
        operation: 'add_flow',
        flowKey: null,
        name: result.requestTitle?.trim() || 'Integration requirement',
        platform: unknownPlatform ? 'UNKNOWN' : null,
        requestType: unknownRequestType ? 'UNKNOWN' : null,
        fieldUpdates: [],
      })
    }
  }

  return {
    projectUpdates,
    flowOperations,
    pendingFlowDiscoveries,
    ambiguities: result.ambiguities,
    businessLogicResolution,
  }
}
