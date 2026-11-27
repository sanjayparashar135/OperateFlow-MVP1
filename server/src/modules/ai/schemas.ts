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
})

export type IntentClassification = z.infer<typeof intentSchema>

export const intakeTurnSchema = z.object({
  assistantMessage: z.string(),
  projectUpdates: z.array(
    z.object({
      fieldKey: z.string(),
      value: z.union([z.string(), z.boolean(), z.array(z.string())]),
      confidence: z.enum(['high', 'medium', 'low']),
      explicitCorrection: z.boolean(),
    }),
  ),
  flowOperations: z.array(
    z.object({
      operation: z.enum(['add_flow', 'update_flow']),
      flowKey: z.string().nullable(),
      name: z.string().nullable(),
      platform: z.enum(['OIC', 'OMFT']).nullable(),
      requestType: z.enum(['NEW', 'ENHANCEMENT']).nullable(),
      fieldUpdates: z.array(
        z.object({
          fieldKey: z.string(),
          value: z.union([z.string(), z.boolean(), z.array(z.string())]),
          confidence: z.enum(['high', 'medium', 'low']),
          explicitCorrection: z.boolean(),
        }),
      ),
    }),
  ),
  ambiguities: z.array(z.string()),
  missingInformationHints: z.array(z.string()),
})

export type IntakeTurnResult = z.infer<typeof intakeTurnSchema>

export const assistanceSchema = z.object({
  assistantMessage: z.string(),
})

export const reviewSchema = z.object({
  assistantMessage: z.string(),
  ambiguities: z.array(z.string()),
  acceptanceCriteriaNotes: z.array(z.string()),
  suggestedImprovements: z.array(z.string()),
})
