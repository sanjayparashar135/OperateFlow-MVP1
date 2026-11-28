import { z } from 'zod'
import type { IntelligentIntakeResult } from './schemas.js'
import {
  INTAKE_COMPLETE_MESSAGE,
  type QuestionPlan,
} from './next-question-planner.js'

export const responseOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  value: z.string(),
})

export const responseOptionGroupSchema = z.object({
  questionId: z.string(),
  fieldKey: z.string().nullable(),
  flowKey: z.string().nullable(),
  prompt: z.string(),
  selectionMode: z.enum(['single', 'multiple']),
  options: z.array(responseOptionSchema).min(1),
})

export type ResponseOptionGroup = z.infer<typeof responseOptionGroupSchema>

/**
 * Validate follow-up questions from IntelligentIntakeAgent and keep only
 * clickable option groups that belong to those questions.
 */
export function buildResponseOptionGroupsFromIntake(
  result: Pick<
    IntelligentIntakeResult,
    'followUpQuestions' | 'intakeReady' | 'confirmationOperations'
  >,
): ResponseOptionGroup[] {
  const groups: ResponseOptionGroup[] = []

  for (const question of result.followUpQuestions.slice(0, 2)) {
    if (!question.options || question.options.length === 0) continue
    const parsed = responseOptionGroupSchema.safeParse({
      questionId: question.questionId || `q-${groups.length + 1}`,
      fieldKey: question.fieldKey,
      flowKey: question.flowKey,
      prompt: question.prompt,
      selectionMode: question.selectionMode,
      options: question.options,
    })
    if (parsed.success) {
      groups.push(parsed.data)
    }
  }

  const guideToSubmit =
    result.intakeReady ||
    result.confirmationOperations.some(
      (item) => item.type === 'guide_to_submit',
    )

  if (guideToSubmit && !groups.some((group) => group.questionId === 'intake-complete')) {
    groups.push(buildIntakeCompleteOptionGroup())
  }

  return groups
}

export function buildIntakeCompleteOptionGroup(): ResponseOptionGroup {
  return {
    questionId: 'intake-complete',
    fieldKey: null,
    flowKey: null,
    prompt: INTAKE_COMPLETE_MESSAGE,
    selectionMode: 'single',
    options: [
      {
        id: 'review-submit',
        label: 'Review & Submit',
        value: '__REVIEW_SUBMIT__',
      },
    ],
  }
}

/** @deprecated Prefer buildResponseOptionGroupsFromIntake */
export function buildResponseOptionGroupsFromPlan(
  plan: QuestionPlan,
): ResponseOptionGroup[] {
  return plan.questions
    .filter((question) => question.options && question.options.length > 0)
    .map((question) => ({
      questionId: question.questionId,
      fieldKey: question.fieldKey,
      flowKey: question.flowKey,
      prompt: question.askPrompt,
      selectionMode: question.selectionMode,
      options: question.options!,
    }))
}

export function formatOptionSelectionsAsMessage(
  selections: Array<{
    questionId: string
    prompt: string
    labels: string[]
    values: string[]
  }>,
): string {
  if (selections.length === 1) {
    const selected = selections[0]!
    return selected.values.join(', ')
  }
  return selections
    .map((item) => `${item.prompt} ${item.labels.join(', ')}`)
    .join('\n')
}
