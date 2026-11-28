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
  platform: z.enum(['OIC', 'OMFT']).nullable(),
  requestType: z.enum(['NEW', 'ENHANCEMENT']).nullable(),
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

const confirmationOperationSchema = z.object({
  type: z.enum([
    'confirm_acceptance_criteria',
    'acknowledge_deferral',
    'guide_to_submit',
  ]),
  flowKey: z.string().nullable(),
  notes: z.string().nullable(),
})

/**
 * Single coherent IntelligentIntakeAgent output contract.
 * Conversational text streams from assistantMessage; structured fields apply after validation.
 */
export const intelligentIntakeResultSchema = z.object({
  assistantMessage: z.string(),
  projectUpdates: z.array(fieldUpdateSchema),
  flowOperations: z.array(
    z.object({
      operation: z.enum(['add_flow', 'update_flow']),
      flowKey: z.string().nullable(),
      name: z.string().nullable(),
      platform: z.enum(['OIC', 'OMFT']).nullable(),
      requestType: z.enum(['NEW', 'ENHANCEMENT']).nullable(),
      fieldUpdates: z.array(fieldUpdateSchema),
    }),
  ),
  pendingFlowDiscoveries: z.array(pendingFlowDiscoverySchema),
  followUpQuestions: z.array(followUpQuestionSchema).max(2),
  proposedAcceptanceCriteria: z.array(
    z.object({
      flowKey: z.string().nullable(),
      criteria: z.string(),
    }),
  ),
  confirmationOperations: z.array(confirmationOperationSchema),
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
      platform: z.enum(['OIC', 'OMFT']).nullable(),
      requestType: z.enum(['NEW', 'ENHANCEMENT']).nullable(),
      fieldUpdates: z.array(fieldUpdateSchema),
    }),
  ),
  pendingFlowDiscoveries: z.array(pendingFlowDiscoverySchema),
  ambiguities: z.array(z.string()),
})

export type ExtractionResult = z.infer<typeof extractionResultSchema>

/** @deprecated Use ExtractionResult; retained for apply-updates compatibility aliases. */
export type IntakeTurnResult = ExtractionResult

export function toExtractionResult(
  result: IntelligentIntakeResult,
): ExtractionResult {
  const projectUpdates = [...result.projectUpdates]
  const flowOperations = result.flowOperations.map((op) => ({
    ...op,
    fieldUpdates: [...op.fieldUpdates],
  }))

  for (const proposed of result.proposedAcceptanceCriteria) {
    if (!proposed.criteria.trim()) continue
    const flowKey = proposed.flowKey
    let target = flowOperations.find(
      (op) =>
        op.operation === 'update_flow' &&
        ((flowKey && op.flowKey === flowKey) || (!flowKey && op.flowKey)),
    )
    if (!target && flowOperations.length === 1) {
      target = flowOperations[0]
    }
    if (!target) {
      flowOperations.push({
        operation: 'update_flow',
        flowKey,
        name: null,
        platform: null,
        requestType: null,
        fieldUpdates: [],
      })
      target = flowOperations[flowOperations.length - 1]!
    }
    const already = target.fieldUpdates.some(
      (item) => item.fieldKey === 'acceptanceCriteria',
    )
    if (!already) {
      target.fieldUpdates.push({
        fieldKey: 'acceptanceCriteria',
        value: proposed.criteria,
        confidence: 'high',
        explicitCorrection: false,
      })
    }
  }

  for (const confirmation of result.confirmationOperations) {
    if (confirmation.type !== 'confirm_acceptance_criteria') continue
    const flowKey = confirmation.flowKey
    let target = flowOperations.find(
      (op) =>
        op.operation === 'update_flow' &&
        ((flowKey && op.flowKey === flowKey) || (!flowKey && op.flowKey)),
    )
    if (!target) {
      flowOperations.push({
        operation: 'update_flow',
        flowKey,
        name: null,
        platform: null,
        requestType: null,
        fieldUpdates: [
          {
            fieldKey: 'acceptanceCriteriaConfirmation',
            value: true,
            confidence: 'high',
            explicitCorrection: true,
          },
        ],
      })
    } else if (
      !target.fieldUpdates.some(
        (item) => item.fieldKey === 'acceptanceCriteriaConfirmation',
      )
    ) {
      target.fieldUpdates.push({
        fieldKey: 'acceptanceCriteriaConfirmation',
        value: true,
        confidence: 'high',
        explicitCorrection: true,
      })
    }
  }

  return {
    projectUpdates,
    flowOperations,
    pendingFlowDiscoveries: result.pendingFlowDiscoveries,
    ambiguities: result.ambiguities,
  }
}
