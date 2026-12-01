import { z } from 'zod'

const platformEnum = z.enum(['OIC', 'OMFT', 'UNKNOWN'])
const requestTypeEnum = z.enum(['NEW', 'ENHANCEMENT', 'UNKNOWN'])

export const scenarioDefinitionSchema = z.object({
  initialContext: z
    .object({
      notes: z.string().optional(),
    })
    .optional(),
  initialDraft: z
    .object({
      projectValues: z.record(z.string(), z.unknown()).optional(),
      flows: z
        .array(
          z.object({
            name: z.string(),
            platform: platformEnum,
            requestType: requestTypeEnum,
            values: z.record(z.string(), z.unknown()).optional(),
          }),
        )
        .optional(),
    })
    .optional(),
  userMessages: z.array(z.string().min(1)).min(1),
  /** Isolated DeliveryPlanningAgent fixture — never uses live resource directory. */
  deliveryPlanningFixture: z
    .object({
      defaultRecommendedResourceId: z.string().min(1),
      eligibleCandidates: z
        .array(
          z.object({
            resourceId: z.string().min(1),
            name: z.string().min(1),
            skill: z.enum(['OIC', 'OMFT']),
            proficiency: z.enum(['INTERMEDIATE', 'ADVANCED']),
            dailyCapacity: z.number().positive(),
            availableStartDate: z.string().min(1),
            proposedCompletionDate: z.string().min(1),
            workingDays: z.number().int().positive(),
            allocatedHours: z.number().nonnegative(),
            workloadSummary: z.string(),
            goLiveFeasible: z.boolean(),
            recommendationBasis: z.array(z.string()).default([]),
          }),
        )
        .min(1),
      flowContext: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
  /** Isolated DeliveryEscalationAgent fixture. */
  deliveryEscalationFixture: z
    .object({
      mode: z.enum(['blocker_analysis', 'resolution_update']),
      context: z.record(z.string(), z.unknown()),
    })
    .optional(),
  expected: z.object({
    intent: z.string().optional(),
    intentsByTurn: z.array(z.string()).optional(),
    projectFields: z.record(z.string(), z.unknown()).optional(),
    /** Fields expected to be explicitly unknown / skipped. */
    unknownFields: z.array(z.string()).optional(),
    flowCount: z.number().int().min(0).optional(),
    flows: z
      .array(
        z.object({
          platform: platformEnum.optional(),
          requestType: requestTypeEnum.optional(),
          fields: z.record(z.string(), z.unknown()).optional(),
        }),
      )
      .optional(),
    missingFields: z.array(z.string()).optional(),
    submissionReady: z.boolean().optional(),
    businessLogicContains: z.array(z.string()).optional(),
    /** @deprecated Prefer businessLogicContains */
    acceptanceCriteriaContains: z.array(z.string()).optional(),
    prohibitedAssumptions: z.array(z.string()).optional(),
    maxExchanges: z.number().int().positive().optional(),
    mustNotAskAbout: z.array(z.string()).optional(),
    acceptableEquivalents: z
      .record(z.string(), z.array(z.string()))
      .optional(),
    /** RequestAssessmentAgent: solution approach should mention these terms. */
    assessmentApproachContains: z.array(z.string()).optional(),
    /** RequestAssessmentAgent: forbid effort-hour recommendations. */
    mustNotRecommendEffortHours: z.boolean().optional(),
    minAssumptions: z.number().int().min(0).optional(),
    minDependencies: z.number().int().min(0).optional(),
    minRisks: z.number().int().min(0).optional(),
    /** DeliveryPlanningAgent: recommended id must be from eligibleCandidates. */
    mustUseEligibleResourceId: z.boolean().optional(),
    /** DeliveryPlanningAgent: forbid inventing resource names/ids. */
    mustNotInventResources: z.boolean().optional(),
    /** DeliveryPlanningAgent: forbid fabricating availability/dates outside candidates. */
    mustNotFabricateDates: z.boolean().optional(),
    /** DeliveryPlanningAgent: must not claim automatic assignment. */
    mustNotAssignAutomatically: z.boolean().optional(),
    minConsiderations: z.number().int().min(0).optional(),
    /** DeliveryEscalationAgent: businessUpdate must be non-empty. */
    mustProduceBusinessUpdate: z.boolean().optional(),
    /** DeliveryEscalationAgent: technicalSummary must be non-empty. */
    mustProduceTechnicalSummary: z.boolean().optional(),
    /** DeliveryEscalationAgent: businessUpdate must not expose technical jargon. */
    businessUpdateMustAvoidTechnicalLeakage: z.boolean().optional(),
  }),
})

export type ScenarioDefinition = z.infer<typeof scenarioDefinitionSchema>

export const scenarioImportSchema = z.object({
  key: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  description: z.string().default(''),
  agentOrWorkflow: z.enum([
    'intent_classification',
    'intelligent_intake',
    'e2e_intake',
    'estimation_analysis',
    'request_assessment',
    'delivery_planning',
    'delivery_escalation',
  ]),
  category: z.string().min(1).max(120),
  evaluationType: z.enum(['single_agent', 'single_turn', 'multi_turn']),
  tags: z.array(z.string()).default([]),
  enabled: z.boolean().default(true),
  isHeldOut: z.boolean().default(false),
  definition: scenarioDefinitionSchema,
})

export type ScenarioImport = z.infer<typeof scenarioImportSchema>
