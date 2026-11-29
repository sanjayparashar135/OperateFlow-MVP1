import type { Prisma } from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import { isOpenAiConfigured } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import type { AgentRuntimeOverrides } from './agents.js'
import {
  classifyIntent,
  streamIntelligentIntakeAgent,
} from './agents.js'
import { maybeCaptureDebugPayload } from '../ai-admin/debug-capture.js'
import { applyIntakeTurnUpdates, type ApplyResult } from './apply-updates.js'
import { sanitizeExtractionAssumptions } from './assumption-guard.js'
import {
  normalizeExtractionFieldAliases,
  toBusinessApplyMessage,
} from './field-aliases.js'
import { enrichExtractionFromUserMessage } from './extraction-enrichment.js'
import { applyExplicitSkipRemaining } from './skip-remaining.js'
import {
  explicitlyRequestsReview,
  isSimpleAcknowledgement,
} from './acknowledgements.js'
import {
  summarizeIntakeReadinessFromContext,
} from './field-resolution.js'
import {
  INTAKE_COMPLETE_MESSAGE,
  isIntakeSubmissionReady,
} from './next-question-planner.js'
import {
  buildIntakeCompleteOptionGroup,
  buildResponseOptionGroupsFromIntake,
  type ResponseOptionGroup,
} from './response-options.js'
import {
  appendMessage,
  appendUserMessageForTurn,
  getOrCreateConversation,
} from './conversation-service.js'
import {
  buildClassifierContextPayload,
  buildIntelligentIntakeContextPayload,
  loadIntakeAiContext,
} from './context.js'
import { GREETING_RESPONSE, isStandaloneGreeting } from './greetings.js'
import {
  createOpenAiClient,
  OpenAiNotConfiguredError,
  sanitizeProviderError,
} from './openai-client.js'
import {
  toExtractionResult,
  type IntentClassification,
} from './schemas.js'
import type { IntakeStreamEvent } from './stream-events.js'
import {
  finishSpan,
  finishTrace,
  startSpan,
  startTrace,
} from './tracing.js'

export type RouteDecision =
  | 'intake_turn'
  | 'general'
  | 'unrelated'
  | 'greeting'
  | 'intake_complete'

export function routeIntent(intent: IntentClassification): RouteDecision {
  switch (intent.intent) {
    case 'new_requirement':
    case 'additional_information':
    case 'correction':
    case 'review_request':
    case 'clarification_question':
      return 'intake_turn'
    case 'process_question':
      return intent.generalResponse?.trim() ? 'general' : 'intake_turn'
    case 'unrelated':
      return 'unrelated'
    default:
      return 'unrelated'
  }
}

function emptyApplySummary(): ApplyResult {
  return {
    appliedProjectKeys: [],
    appliedFlowKeys: [],
    skipped: [],
    errors: [],
    rejected: [],
    validationFailureCategories: [],
    pendingFlowDiscoveries: [],
    proposedProjectUpdateCount: 0,
    proposedFlowUpdateCount: 0,
    materializedPendingKeys: [],
  }
}

export function extractionOutcome(applySummary: ApplyResult): string {
  if (
    applySummary.errors.length > 0 &&
    applySummary.appliedProjectKeys.length === 0 &&
    applySummary.appliedFlowKeys.length === 0
  ) {
    return 'proposed_updates_rejected'
  }
  if (
    applySummary.proposedProjectUpdateCount === 0 &&
    applySummary.proposedFlowUpdateCount === 0 &&
    applySummary.pendingFlowDiscoveries.length === 0 &&
    applySummary.materializedPendingKeys.length === 0
  ) {
    return 'no_new_information'
  }
  if (
    applySummary.appliedProjectKeys.length > 0 ||
    applySummary.appliedFlowKeys.length > 0 ||
    applySummary.materializedPendingKeys.length > 0
  ) {
    return 'extracted_and_persisted'
  }
  if (applySummary.pendingFlowDiscoveries.length > 0) {
    return 'pending_only'
  }
  if (applySummary.rejected.length > 0 || applySummary.skipped.length > 0) {
    return 'proposed_updates_rejected'
  }
  return 'no_new_information'
}

function serializeMessage(message: {
  id: string
  role: string
  content: string
  createdAt: Date
}) {
  return {
    id: message.id,
    role: message.role as 'USER' | 'ASSISTANT',
    content: message.content,
    createdAt: message.createdAt.toISOString(),
  }
}

type QueueItem = IntakeStreamEvent | { type: '_stream_finished' }

type IntakeAgentStreamResult = Awaited<
  ReturnType<typeof streamIntelligentIntakeAgent>
>

async function* yieldFromDeltaQueue(
  run: (pushDelta: (delta: string) => void) => Promise<IntakeAgentStreamResult>,
): AsyncGenerator<IntakeStreamEvent, IntakeAgentStreamResult> {
  const queue: QueueItem[] = []
  let wake: (() => void) | null = null
  const push = (item: QueueItem) => {
    queue.push(item)
    wake?.()
    wake = null
  }

  const running = run((delta) => {
    push({ type: 'assistant_delta', delta })
  }).then(
    (result) => {
      push({ type: '_stream_finished' })
      return result
    },
    (error: unknown) => {
      push({ type: '_stream_finished' })
      throw error
    },
  )

  while (true) {
    while (queue.length === 0) {
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
    while (queue.length > 0) {
      const item = queue.shift()!
      if (item.type === '_stream_finished') {
        return await running
      }
      yield item
    }
  }
}

const UNRELATED_FALLBACK =
  'I can help capture integration intake requirements for this project. Share the business goal, systems involved, or any flows you already know about.'

export interface ProcessIntakeOptions {
  prisma: PrismaClient
  env: Env
  requestId: string
  userId: string
  correlationId: string
  userMessage: string
  executionType?: 'BUSINESS' | 'EVALUATION' | 'DEBUG_REPLAY' | 'CANDIDATE_TEST'
  evaluationRunId?: string
  runtimeOverrides?: AgentRuntimeOverrides
  /** When true, skip appending user/assistant messages (replay isolation). */
  skipConversationPersist?: boolean
  /** When true, run validation but do not write draft changes. */
  skipDraftPersist?: boolean
}

export async function* processIntakeMessageEvents(
  input: ProcessIntakeOptions,
): AsyncGenerator<IntakeStreamEvent> {
  const turnStartedAt = Date.now()
  const conversation = await getOrCreateConversation(
    input.prisma,
    input.requestId,
  )
  const userMessage = input.skipConversationPersist
    ? {
        id: `ephemeral-user-${Date.now()}`,
        role: 'USER' as const,
        content: input.userMessage,
        createdAt: new Date(),
      }
    : await appendUserMessageForTurn(
        input.prisma,
        conversation.id,
        input.userMessage,
      )
  yield {
    type: 'user_message',
    message: serializeMessage(userMessage) as {
      id: string
      role: 'USER'
      content: string
      createdAt: string
    },
  }

  const requestMeta = await input.prisma.intakeRequest.findUnique({
    where: { id: input.requestId },
    select: { templateVersion: true, isEvaluation: true },
  })

  const trace = await startTrace(input.prisma, {
    correlationId: input.correlationId,
    userId: input.userId,
    workflowName: 'intelligent_intake_turn',
    requestId: input.requestId,
    conversationId: conversation.id,
    executionType:
      input.executionType ??
      (requestMeta?.isEvaluation ? 'EVALUATION' : 'BUSINESS'),
    evaluationRunId: input.evaluationRunId,
    templateVersion: requestMeta?.templateVersion,
  })

  try {
    yield { type: 'status', phase: 'preparing_context' }
    const prepareSpan = await startSpan(input.prisma, {
      traceId: trace.id,
      name: 'ContextPreparation',
      operationType: 'deterministic',
    })
    const context = await loadIntakeAiContext(input.prisma, input.requestId)
    const missingBefore = context.missingRequired.length
    await finishSpan(input.prisma, prepareSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      metadata: {
        missingMandatoryBefore: missingBefore,
        pendingFlowCount: context.pendingFlowDiscoveries.length,
      },
    })

    if (isStandaloneGreeting(input.userMessage)) {
      yield { type: 'status', phase: 'greeting' }
      const greetingSpan = await startSpan(input.prisma, {
        traceId: trace.id,
        name: 'GreetingHandler',
        operationType: 'deterministic',
      })
      await finishSpan(input.prisma, greetingSpan.id, {
        status: 'SUCCEEDED',
        usdToCad: input.env.OPENAI_USD_TO_CAD,
        metadata: { route: 'greeting', llmCalls: 0 },
      })

      yield { type: 'assistant_delta', delta: GREETING_RESPONSE }
      const assistant = await appendMessage(input.prisma, conversation.id, {
        role: 'ASSISTANT',
        content: GREETING_RESPONSE,
        metadata: {
          intent: 'greeting',
          route: 'greeting',
          ambiguities: [],
          applySummary: {
            appliedProjectKeys: [],
            appliedFlowKeys: [],
            skipped: [],
            errors: [],
            rejected: [],
            proposedProjectUpdateCount: 0,
            proposedFlowUpdateCount: 0,
          },
          traceId: trace.id,
          llmCallCount: 0,
        } as Prisma.InputJsonValue,
      })
      await finishTrace(input.prisma, trace.id, {
        status: 'SUCCEEDED',
        usdToCad: input.env.OPENAI_USD_TO_CAD,
        conversationId: conversation.id,
        agentName: 'GreetingHandler',
        timeToFirstVisibleMs: 0,
      })
      const refreshed = await loadIntakeAiContext(input.prisma, input.requestId)
      yield {
        type: 'assistant_done',
        message: serializeMessage(assistant) as {
          id: string
          role: 'ASSISTANT'
          content: string
          createdAt: string
        },
        intent: {
          intent: 'unrelated',
          confidence: 1,
          rationale: 'Standalone greeting handled locally',
          targetsExistingFlowKey: null,
          mentionsNewFlow: false,
          generalResponse: GREETING_RESPONSE,
        },
        route: 'greeting',
        ambiguities: [],
        applySummary: emptyApplySummary(),
        traceId: trace.id,
        request: refreshed.request,
        missingRequired: refreshed.missingRequired,
        responseOptions: [],
        timeToFirstTokenMs: 0,
        totalDurationMs: Date.now() - turnStartedAt,
      }
      return
    }

    const acknowledgement = isSimpleAcknowledgement(input.userMessage)
    const wantsExplicitReview = explicitlyRequestsReview(input.userMessage)
    const submissionReadyBefore = isIntakeSubmissionReady(context)

    // Contextual acknowledgements ("looks good") are not technical reviews.
    if (acknowledgement && !wantsExplicitReview && submissionReadyBefore) {
      const completeOptions = [buildIntakeCompleteOptionGroup()]
      yield { type: 'status', phase: 'intake_complete' }
      yield {
        type: 'assistant_delta',
        delta: INTAKE_COMPLETE_MESSAGE,
      }
      yield { type: 'response_options', groups: completeOptions }
      const assistant = await appendMessage(input.prisma, conversation.id, {
        role: 'ASSISTANT',
        content: INTAKE_COMPLETE_MESSAGE,
        metadata: {
          intent: 'additional_information',
          route: 'intake_complete',
          intakeReady: true,
          responseOptions: completeOptions,
          traceId: trace.id,
          llmCallCount: 0,
        } as Prisma.InputJsonValue,
      })
      await finishTrace(input.prisma, trace.id, {
        status: 'SUCCEEDED',
        usdToCad: input.env.OPENAI_USD_TO_CAD,
        conversationId: conversation.id,
        agentName: 'IntakeCompleteHandler',
        timeToFirstVisibleMs: 0,
      })
      const refreshed = await loadIntakeAiContext(input.prisma, input.requestId)
      yield {
        type: 'assistant_done',
        message: serializeMessage(assistant) as {
          id: string
          role: 'ASSISTANT'
          content: string
          createdAt: string
        },
        intent: {
          intent: 'additional_information',
          confidence: 1,
          rationale: 'Contextual acknowledgement while intake already complete',
          targetsExistingFlowKey: null,
          mentionsNewFlow: false,
          generalResponse: null,
        },
        route: 'intake_complete',
        ambiguities: [],
        applySummary: emptyApplySummary(),
        traceId: trace.id,
        request: refreshed.request,
        missingRequired: refreshed.missingRequired,
        responseOptions: completeOptions,
        intakeReady: true,
        timeToFirstTokenMs: 0,
        totalDurationMs: Date.now() - turnStartedAt,
      }
      return
    }

    if (!isOpenAiConfigured(input.env)) {
      throw new OpenAiNotConfiguredError()
    }

    const client = createOpenAiClient(input.env)

    let intent: IntentClassification
    let route: RouteDecision
    let llmCallCount = 0

    if (wantsExplicitReview) {
      intent = {
        intent: 'review_request',
        confidence: 1,
        rationale: 'User explicitly requested a requirements review',
        targetsExistingFlowKey: null,
        mentionsNewFlow: false,
        generalResponse: null,
      }
      route = 'intake_turn'
    } else if (acknowledgement) {
      intent = {
        intent: 'additional_information',
        confidence: 1,
        rationale: 'Contextual acknowledgement — continue intake, not review',
        targetsExistingFlowKey: null,
        mentionsNewFlow: false,
        generalResponse: null,
      }
      route = 'intake_turn'
    } else {
      yield { type: 'status', phase: 'classifying_intent' }
      const classifierContext = buildClassifierContextPayload(context)
      intent = await classifyIntent({
        prisma: input.prisma,
        env: input.env,
        client,
        traceId: trace.id,
        userMessage: input.userMessage,
        draftSummary: classifierContext.draftSummary,
        recentConversation: classifierContext.recentConversation,
        runtimeOverrides: input.runtimeOverrides,
      })
      llmCallCount += 1
      route = routeIntent(intent)
      // Safety net: short acknowledgements must never become review.
      if (
        intent.intent === 'review_request' &&
        isSimpleAcknowledgement(input.userMessage) &&
        !explicitlyRequestsReview(input.userMessage)
      ) {
        intent = {
          ...intent,
          intent: 'additional_information',
          generalResponse: null,
          rationale:
            'Reclassified acknowledgement away from review_request',
        }
        route = 'intake_turn'
      }
    }

    yield { type: 'status', phase: `routing:${route}` }

    let assistantMessage = ''
    let ambiguities: string[] = []
    let applySummary = emptyApplySummary()
    let missingAfter = missingBefore
    let timeToFirstTokenMs: number | null = null
    let responseOptions: ResponseOptionGroup[] = []
    let intakeReady = false
    let selectedQuestionIds: string[] = []
    let resolvedPromptVersion: string | null = null
    let resolvedModelConfigVersion: string | null = null
    let intakeAgentSpanId: string | null = null

    if (route === 'unrelated' || route === 'general') {
      assistantMessage =
        intent.generalResponse?.trim() || UNRELATED_FALLBACK
      yield { type: 'assistant_delta', delta: assistantMessage }
      timeToFirstTokenMs = 0
    } else {
      yield { type: 'status', phase: 'intelligent_intake' }
      const streamed = yield* yieldFromDeltaQueue(async (pushDelta) =>
        streamIntelligentIntakeAgent({
          prisma: input.prisma,
          env: input.env,
          client,
          traceId: trace.id,
          userMessage: input.userMessage,
          intent,
          turnContext: buildIntelligentIntakeContextPayload(context),
          onDelta: pushDelta,
          runtimeOverrides: input.runtimeOverrides,
        }),
      )
      llmCallCount += 1
      assistantMessage = streamed.assistantMessage
      timeToFirstTokenMs = streamed.timeToFirstTokenMs
      ambiguities = streamed.result.ambiguities
      intakeReady = streamed.result.intakeReady
      resolvedPromptVersion = streamed.promptVersion
      resolvedModelConfigVersion = streamed.modelConfigVersion

      const readinessBeforeTurn = summarizeIntakeReadinessFromContext(context)
      const intakeResult = applyExplicitSkipRemaining(
        input.userMessage,
        streamed.result,
        readinessBeforeTurn,
      )
      const assumptionSafe = sanitizeExtractionAssumptions(
        input.userMessage,
        toExtractionResult(intakeResult),
      )
      const aliasNormalized = normalizeExtractionFieldAliases(assumptionSafe)
      const extraction = enrichExtractionFromUserMessage(
        input.userMessage,
        aliasNormalized.extraction,
      )
      ambiguities = [...new Set([...ambiguities, ...extraction.ambiguities])]

      yield { type: 'status', phase: 'persisting_draft' }
      const persistSpan = await startSpan(input.prisma, {
        traceId: trace.id,
        name: 'OutputValidationAndPersistence',
        operationType: 'deterministic',
      })
      try {
        const readinessBefore = summarizeIntakeReadinessFromContext(context)
        const draftBefore = {
          projectValues: context.request.projectValues,
          flows: context.request.flows.map((flow) => ({
            flowKey: flow.flowKey,
            platform: flow.platform,
            requestType: flow.requestType,
            values: flow.values,
          })),
          fieldResolution: readinessBefore.fields,
          unresolvedFields: readinessBefore.unresolvedFields,
          intakeReady: readinessBefore.intakeReady,
        }

        if (input.skipDraftPersist) {
          applySummary = {
            ...emptyApplySummary(),
            proposedProjectUpdateCount:
              extraction.projectUpdates?.length ?? 0,
            proposedFlowUpdateCount:
              extraction.flowOperations?.reduce(
                (sum, op) =>
                  sum +
                  (('fieldUpdates' in op && Array.isArray(op.fieldUpdates)
                    ? op.fieldUpdates.length
                    : 0) as number),
                0,
              ) ?? 0,
            skipped: ['Replay isolation: draft persistence disabled'],
          }
        } else {
          applySummary = await applyIntakeTurnUpdates(
            input.prisma,
            input.requestId,
            context.request.contentRevision,
            extraction,
            context.pendingFlowDiscoveries,
          )
        }
        const outcome = extractionOutcome(applySummary)
        const afterContext = input.skipDraftPersist
          ? context
          : await loadIntakeAiContext(input.prisma, input.requestId)
        if (!input.skipDraftPersist) {
          afterContext.pendingFlowDiscoveries =
            applySummary.pendingFlowDiscoveries
        }
        const readinessAfter =
          summarizeIntakeReadinessFromContext(afterContext)
        const persistenceSummary = {
          before: draftBefore,
          after: {
            projectValues: afterContext.request.projectValues,
            flows: afterContext.request.flows.map((flow) => ({
              flowKey: flow.flowKey,
              name: flow.name,
              platform: flow.platform,
              requestType: flow.requestType,
              values: flow.values,
            })),
            fieldResolution: readinessAfter.fields,
            unresolvedFields: readinessAfter.unresolvedFields,
            intakeReady: readinessAfter.intakeReady,
          },
          aiProposed: {
            projectUpdates: extraction.projectUpdates,
            flowOperations: extraction.flowOperations,
            pendingFlowDiscoveries: extraction.pendingFlowDiscoveries,
            unknownFields: intakeResult.unknownFields,
            intakeReady: streamed.result.intakeReady,
          },
          applySummary,
          outcome,
          serverReadiness: readinessAfter,
        }
        await finishSpan(input.prisma, persistSpan.id, {
          status: applySummary.errors.length > 0 ? 'FAILED' : 'SUCCEEDED',
          usdToCad: input.env.OPENAI_USD_TO_CAD,
          errorSanitized:
            applySummary.errors.length > 0
              ? applySummary.errors.join('; ').slice(0, 400)
              : undefined,
          metadata: {
            outcome,
            proposedProjectUpdates: applySummary.proposedProjectUpdateCount,
            proposedFlowUpdates: applySummary.proposedFlowUpdateCount,
            appliedFieldIdentifiers: [
              ...applySummary.appliedProjectKeys,
              ...applySummary.appliedFlowKeys,
            ],
            rejectedFieldIdentifiers: applySummary.rejected,
            skippedFieldIdentifiers: applySummary.skipped,
            validationFailureCategories:
              applySummary.validationFailureCategories,
            missingMandatoryBefore: missingBefore,
            materializedPendingKeys: applySummary.materializedPendingKeys,
            pendingRemaining: applySummary.pendingFlowDiscoveries.length,
            remappedFieldAliases: aliasNormalized.remapped,
            invalidFieldAliases: aliasNormalized.invalid,
            rawApplyErrors: applySummary.errors,
            skipDraftPersist: Boolean(input.skipDraftPersist),
          },
        })

        const llmSpans = await input.prisma.aiSpan.findMany({
          where: {
            traceId: trace.id,
            name: 'IntelligentIntakeAgent',
            operationType: 'llm',
          },
          orderBy: { startedAt: 'desc' },
          take: 1,
        })
        intakeAgentSpanId = llmSpans[0]?.id ?? null
        if (intakeAgentSpanId) {
          await maybeCaptureDebugPayload(input.prisma, {
            spanId: intakeAgentSpanId,
            traceId: trace.id,
            force: input.runtimeOverrides?.forceDebugCapture,
            validationSummary: {
              remappedFieldAliases: aliasNormalized.remapped,
              invalidFieldAliases: aliasNormalized.invalid,
              rejected: applySummary.rejected,
              skipped: applySummary.skipped,
              errors: applySummary.errors,
              validationFailureCategories:
                applySummary.validationFailureCategories,
            },
            persistenceSummary,
          })
        }
      } catch (error) {
        const sanitized = sanitizeProviderError(error)
        await finishSpan(input.prisma, persistSpan.id, {
          status: 'FAILED',
          usdToCad: input.env.OPENAI_USD_TO_CAD,
          errorSanitized: sanitized.message,
          metadata: { outcome: 'workflow_failure' },
        })
        throw error
      }

      const refreshedContext = await loadIntakeAiContext(
        input.prisma,
        input.requestId,
      )
      refreshedContext.pendingFlowDiscoveries =
        applySummary.pendingFlowDiscoveries
      missingAfter = refreshedContext.missingRequired.length

      yield {
        type: 'draft_update',
        request: refreshedContext.request,
        missingRequired: refreshedContext.missingRequired,
        applySummary,
        highlightedKeys: [
          ...applySummary.appliedProjectKeys,
          ...applySummary.appliedFlowKeys,
        ],
      }

      // Server owns readiness — never promote from the LLM alone.
      const readiness = summarizeIntakeReadinessFromContext(refreshedContext)
      intakeReady = readiness.intakeReady

      const followUps = intakeResult.followUpQuestions.slice(0, 1)
      responseOptions = buildResponseOptionGroupsFromIntake({
        followUpQuestions: intakeReady ? [] : followUps,
        intakeReady,
      })
      selectedQuestionIds = [
        ...followUps.map((q) => q.questionId),
        ...responseOptions.map((group) => group.questionId),
      ]

      if (responseOptions.length > 0) {
        yield { type: 'response_options', groups: responseOptions }
      }
    }

    const businessError = toBusinessApplyMessage(applySummary.errors)
    if (businessError) {
      const suffix = `\n\n${businessError}`
      assistantMessage += suffix
      yield { type: 'assistant_delta', delta: suffix }
    } else if (
      applySummary.skipped.some((item) => item.includes('Draft changed'))
    ) {
      const suffix =
        '\n\nYour latest form edits were preserved; I did not overwrite them with older AI suggestions.'
      assistantMessage += suffix
      yield { type: 'assistant_delta', delta: suffix }
    }

    const messageMetadata: Prisma.InputJsonValue = {
      intent: intent.intent,
      route,
      ambiguities,
      applySummary: {
        appliedProjectKeys: applySummary.appliedProjectKeys,
        appliedFlowKeys: applySummary.appliedFlowKeys,
        skipped: applySummary.skipped,
        errors: applySummary.errors,
        rejected: applySummary.rejected,
        validationFailureCategories: applySummary.validationFailureCategories,
        proposedProjectUpdateCount: applySummary.proposedProjectUpdateCount,
        proposedFlowUpdateCount: applySummary.proposedFlowUpdateCount,
        materializedPendingKeys: applySummary.materializedPendingKeys,
        missingMandatoryBefore: missingBefore,
        missingMandatoryAfter: missingAfter,
        outcome: extractionOutcome(applySummary),
      },
      pendingFlowDiscoveries: applySummary.pendingFlowDiscoveries,
      questionPlan:
        selectedQuestionIds.length > 0
          ? { selectedQuestionIds }
          : null,
      responseOptions,
      intakeReady:
        intakeReady || selectedQuestionIds.includes('intake-complete'),
      traceId: trace.id,
      llmCallCount,
      timeToFirstTokenMs,
      totalDurationMs: Date.now() - turnStartedAt,
    }

    const assistant = input.skipConversationPersist
      ? {
          id: `ephemeral-assistant-${Date.now()}`,
          role: 'ASSISTANT' as const,
          content: assistantMessage,
          createdAt: new Date(),
        }
      : await appendMessage(input.prisma, conversation.id, {
          role: 'ASSISTANT',
          content: assistantMessage,
          metadata: messageMetadata,
        })

    await finishTrace(input.prisma, trace.id, {
      status: applySummary.errors.length > 0 ? 'PARTIAL' : 'SUCCEEDED',
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      timeToFirstVisibleMs: timeToFirstTokenMs,
      promptVersion: resolvedPromptVersion,
      modelConfigVersion: resolvedModelConfigVersion,
      agentName:
        route === 'intake_turn'
          ? 'IntelligentIntakeAgent'
          : 'IntentClassificationAgent',
      conversationId: conversation.id,
    })

    const refreshed = await loadIntakeAiContext(input.prisma, input.requestId)
    yield {
      type: 'assistant_done',
      message: serializeMessage(assistant) as {
        id: string
        role: 'ASSISTANT'
        content: string
        createdAt: string
      },
      intent,
      route,
      ambiguities,
      applySummary,
      traceId: trace.id,
      request: refreshed.request,
      missingRequired: refreshed.missingRequired,
      responseOptions,
      intakeReady:
        intakeReady || selectedQuestionIds.includes('intake-complete'),
      timeToFirstTokenMs,
      totalDurationMs: Date.now() - turnStartedAt,
    }
  } catch (error) {
    const sanitized = sanitizeProviderError(error)
    await finishTrace(input.prisma, trace.id, {
      status: 'FAILED',
      errorCategory: sanitized.category,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
    }).catch(() => undefined)

    await appendMessage(input.prisma, conversation.id, {
      role: 'ASSISTANT',
      content: `${sanitized.message} You can retry this message or continue editing the intake form manually.`,
      metadata: {
        errorCategory: sanitized.category,
        traceId: trace.id,
      },
    }).catch(() => undefined)

    yield {
      type: 'error',
      message: sanitized.message,
      code:
        error instanceof OpenAiNotConfiguredError
          ? 'openai_not_configured'
          : sanitized.category,
      traceId: trace.id,
    }
  }
}

/** Non-streaming wrapper for tests and JSON clients. */
export async function processIntakeMessage(input: ProcessIntakeOptions) {
  let done: Extract<IntakeStreamEvent, { type: 'assistant_done' }> | null = null
  let errorEvent: Extract<IntakeStreamEvent, { type: 'error' }> | null = null

  for await (const event of processIntakeMessageEvents(input)) {
    if (event.type === 'assistant_done') done = event
    if (event.type === 'error') errorEvent = event
  }

  if (errorEvent) {
    throw Object.assign(new Error(errorEvent.message), {
      statusCode:
        errorEvent.code === 'openai_not_configured'
          ? 503
          : errorEvent.code === 'rate_limit'
            ? 429
            : 502,
      code: errorEvent.code,
      traceId: errorEvent.traceId,
    })
  }

  if (!done) {
    throw new Error('Intake turn completed without an assistant response')
  }

  return {
    conversationId: (
      await getOrCreateConversation(input.prisma, input.requestId)
    ).id,
    message: {
      id: done.message.id,
      role: done.message.role,
      content: done.message.content,
      createdAt: new Date(done.message.createdAt),
      metadata: null,
    },
    intent: done.intent,
    route: done.route,
    ambiguities: done.ambiguities,
    applySummary: done.applySummary,
    traceId: done.traceId,
    request: done.request,
    missingRequired: done.missingRequired,
  }
}
