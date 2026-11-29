import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import { recordAdminAudit } from './audit.js'
import { scenarioImportSchema } from './evaluation/scenario-schema.js'

export const FEEDBACK_CATEGORIES = [
  'intent_misclassification',
  'missing_context',
  'incorrect_information_extraction',
  'incorrect_field_mapping',
  'validation_rejection',
  'persistence_failure',
  'lost_conversation_information',
  'repeated_question',
  'irrelevant_response_option',
  'unsupported_assumption',
  'poor_acceptance_criteria',
  'unnecessary_technical_solutioning',
  'failure_to_complete_intake',
  'latency_or_cost',
  'other',
] as const

export const ROOT_CAUSE_CLASSES = [
  'prompt_issue',
  'model_issue',
  'context_issue',
  'schema_issue',
  'application_issue',
  'template_issue',
  'unknown',
] as const

export async function createFeedbackItem(
  prisma: PrismaClient,
  input: {
    title: string
    description?: string
    category: string
    severity?: string
    agentOrWorkflow?: string
    source?:
      | 'TRACE'
      | 'DEBUGGER'
      | 'EVALUATION'
      | 'CONVERSATION_TURN'
      | 'BUSINESS_USER'
      | 'MANUAL'
    observedBehavior?: string
    expectedBehavior?: string
    proposedImprovement?: string
    rootCauseClass?: string
    traceId?: string
    conversationId?: string
    messageId?: string
    evaluationScenarioId?: string
    evaluationScenarioResultId?: string
    evaluationRunId?: string
    promptVersionId?: string
    modelConfigVersionId?: string
    createdById?: string
    businessUserId?: string
    businessRating?: string
    businessComment?: string
  },
) {
  return prisma.aiFeedbackItem.create({
    data: {
      title: input.title,
      description: input.description ?? '',
      category: input.category,
      severity: input.severity ?? 'medium',
      agentOrWorkflow: input.agentOrWorkflow,
      source: input.source ?? 'MANUAL',
      observedBehavior: input.observedBehavior ?? '',
      expectedBehavior: input.expectedBehavior ?? '',
      proposedImprovement: input.proposedImprovement ?? '',
      rootCauseClass: input.rootCauseClass,
      traceId: input.traceId,
      conversationId: input.conversationId,
      messageId: input.messageId,
      evaluationScenarioId: input.evaluationScenarioId,
      evaluationScenarioResultId: input.evaluationScenarioResultId,
      evaluationRunId: input.evaluationRunId,
      promptVersionId: input.promptVersionId,
      modelConfigVersionId: input.modelConfigVersionId,
      createdById: input.createdById,
      businessUserId: input.businessUserId,
      businessRating: input.businessRating,
      businessComment: input.businessComment,
    },
  })
}

export async function updateFeedbackItem(
  prisma: PrismaClient,
  input: {
    id: string
    actorId: string
    status?:
      | 'OPEN'
      | 'INVESTIGATING'
      | 'IMPROVEMENT_PROPOSED'
      | 'EVALUATING'
      | 'RESOLVED'
      | 'DEFERRED'
    rootCauseClass?: string
    proposedImprovement?: string
    resolutionNotes?: string
    promptVersionId?: string
    modelConfigVersionId?: string
  },
) {
  const updated = await prisma.aiFeedbackItem.update({
    where: { id: input.id },
    data: {
      status: input.status,
      rootCauseClass: input.rootCauseClass,
      proposedImprovement: input.proposedImprovement,
      resolutionNotes: input.resolutionNotes,
      promptVersionId: input.promptVersionId,
      modelConfigVersionId: input.modelConfigVersionId,
      resolvedAt: input.status === 'RESOLVED' ? new Date() : undefined,
    },
  })
  if (input.status === 'RESOLVED') {
    await recordAdminAudit(prisma, {
      actorId: input.actorId,
      action: 'feedback.resolved',
      targetType: 'AiFeedbackItem',
      targetId: updated.id,
    })
  }
  return updated
}

export async function convertFeedbackToScenario(
  prisma: PrismaClient,
  input: {
    actorId: string
    feedbackId: string
    key: string
    name: string
    expectedReview: {
      projectFields?: Record<string, unknown>
      flows?: Array<Record<string, unknown>>
      intent?: string
      notes?: string
    }
  },
) {
  const feedback = await prisma.aiFeedbackItem.findUniqueOrThrow({
    where: { id: input.feedbackId },
    include: {
      evaluationScenarioResult: true,
      message: true,
    },
  })

  const userMessages: string[] = []
  if (feedback.message?.role === 'USER') {
    userMessages.push(feedback.message.content)
  } else if (feedback.observedBehavior) {
    userMessages.push(
      `Reproduce from feedback: ${feedback.observedBehavior.slice(0, 500)}`,
    )
  } else {
    userMessages.push('Reproduce the failing intake behaviour described in feedback.')
  }

  // Never treat the failed AI output as the expected result.
  const scenario = scenarioImportSchema.parse({
    key: input.key,
    name: input.name,
    description: `Regression scenario created from feedback ${feedback.id}. ${input.expectedReview.notes ?? ''}`.trim(),
    agentOrWorkflow: 'e2e_intake',
    category: 'regression',
    evaluationType: 'single_turn',
    tags: ['from-feedback', feedback.category],
    enabled: true,
    isHeldOut: true,
    definition: {
      userMessages,
      expected: {
        intent: input.expectedReview.intent,
        projectFields: input.expectedReview.projectFields ?? {},
        flows: input.expectedReview.flows ?? [],
      },
    },
  })

  const created = await prisma.evaluationScenario.create({
    data: {
      key: scenario.key,
      name: scenario.name,
      description: scenario.description,
      agentOrWorkflow: scenario.agentOrWorkflow,
      category: scenario.category,
      evaluationType: scenario.evaluationType,
      definition: scenario.definition as unknown as Prisma.InputJsonValue,
      tags: scenario.tags,
      enabled: scenario.enabled,
      isHeldOut: scenario.isHeldOut,
      version: 1,
    },
  })

  await prisma.aiFeedbackItem.update({
    where: { id: feedback.id },
    data: {
      evaluationScenarioId: created.id,
      status: 'EVALUATING',
    },
  })

  await recordAdminAudit(prisma, {
    actorId: input.actorId,
    action: 'feedback.converted_to_scenario',
    targetType: 'EvaluationScenario',
    targetId: created.id,
    details: { feedbackId: feedback.id },
  })

  return created
}
