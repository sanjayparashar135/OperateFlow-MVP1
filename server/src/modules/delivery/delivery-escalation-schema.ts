import { z } from 'zod'

export const deliveryEscalationAgentSchema = z.object({
  technicalSummary: z.string().min(1),
  businessUpdate: z.string().min(1),
})

export type DeliveryEscalationAgentResult = z.infer<
  typeof deliveryEscalationAgentSchema
>

export function validateDeliveryEscalationOutput(
  parsed: DeliveryEscalationAgentResult,
):
  | { ok: true; result: DeliveryEscalationAgentResult }
  | { ok: false; errors: string[] } {
  const errors: string[] = []
  if (!parsed.technicalSummary.trim()) {
    errors.push('technicalSummary is required')
  }
  if (!parsed.businessUpdate.trim()) {
    errors.push('businessUpdate is required')
  }
  if (errors.length > 0) return { ok: false, errors }
  return {
    ok: true,
    result: {
      technicalSummary: parsed.technicalSummary.trim(),
      businessUpdate: parsed.businessUpdate.trim(),
    },
  }
}

/** Safe generic business text when AI generation fails. */
export const ESCALATION_BUSINESS_FALLBACK_BLOCKER =
  'A delivery blocker has been reported and is being reviewed by the delivery team. Business stakeholders will be updated when progress resumes.'

/** Guidance provided / technical correction in progress — not yet accepted. */
export const ESCALATION_BUSINESS_FALLBACK_GUIDANCE =
  'The delivery team has provided next steps for the reported issue. Work remains interrupted until the correction is confirmed.'

/** Developer submitted a technical correction — awaiting Operations verification. */
export const ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED =
  'A technical correction has been submitted and is awaiting Operations verification. Delivery remains interrupted until Operations accepts the resolution.'

/** Operations accepted the resolution — safe to claim progress resumes. */
export const ESCALATION_BUSINESS_FALLBACK_RESOLUTION =
  'The reported delivery issue has been accepted as resolved. Delivery coordination continues from the prior stage.'

/** @deprecated Prefer phase-specific fallbacks; retained for older call sites. */
export const ESCALATION_BUSINESS_FALLBACK_RESOLUTION_LEGACY =
  ESCALATION_BUSINESS_FALLBACK_RESOLUTION
