import { z } from 'zod'

export const requestAssessmentAgentSchema = z.object({
  solutionApproach: z.string().min(1),
  assumptions: z.array(z.string()),
  dependencies: z.array(z.string()),
  risks: z.array(z.string()),
})

export type RequestAssessmentAgentResult = z.infer<
  typeof requestAssessmentAgentSchema
>

/** Legacy estimation schema retained for reading historical traces/tests. */
export const estimationAgentSchema = z.object({
  suggestedHours: z.object({
    discovery: z.number().min(0),
    development: z.number().min(0),
    sit: z.number().min(0),
    uat: z.number().min(0),
    production: z.number().min(0),
  }),
  rationale: z.string(),
  supportingJiraKeys: z.array(z.string()),
  assumptions: z.array(z.string()),
  limitations: z.array(z.string()),
  uncertaintyOrRanges: z.string(),
})

export type EstimationAgentResult = z.infer<typeof estimationAgentSchema>
