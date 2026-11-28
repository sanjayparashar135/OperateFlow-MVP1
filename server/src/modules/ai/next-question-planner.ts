import type { IntakeAiContext } from './context.js'

export interface PlannedOption {
  id: string
  label: string
  value: string
}

export interface PlannedQuestion {
  questionId: string
  fieldKey: string | null
  flowKey: string | null
  purpose: string
  askPrompt: string
  freeTextExpected: boolean
  selectionMode: 'single' | 'multiple'
  options: PlannedOption[] | null
}

export interface QuestionPlan {
  questions: PlannedQuestion[]
  missingApplicableFieldKeys: string[]
  excludedAnsweredFieldKeys: string[]
  unresolvedPendingKeys: string[]
  resolvedPendingKeys: string[]
  intakeComplete: boolean
}

export const INTAKE_COMPLETE_MESSAGE =
  "Your requirement is ready! I've captured everything the delivery team needs to begin their assessment. Please review and submit your request."

export function isAcceptanceCriteriaConfirmed(value: unknown): boolean {
  return typeof value === 'string' && value.includes('[confirmed]')
}

export function isIntakeSubmissionReady(context: IntakeAiContext): boolean {
  const missing = context.missingRequired.filter(
    (item) => item.fieldKey !== '_flows',
  )
  if (missing.length > 0) return false
  if (context.request.flows.length === 0) return false
  if (context.pendingFlowDiscoveries.some((item) => !item.platform || !item.requestType)) {
    return false
  }
  return context.request.flows.every((flow) =>
    isAcceptanceCriteriaConfirmed(flow.values.acceptanceCriteria),
  )
}

function isFilled(value: unknown): boolean {
  if (value === null || value === undefined) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  return true
}

function enumOptions(
  fieldKey: string,
  labels: string[],
  values: string[] = labels,
): PlannedOption[] {
  return labels.map((label, index) => ({
    id: `${fieldKey}-${index}`,
    label,
    value: values[index] ?? label,
  }))
}

/** Optional technical fields — never ask these in BA intake conversation. */
export const ARCHITECT_ONLY_FIELD_KEYS = new Set([
  'authenticationMethod',
  'errorHandling',
  'dataTransformation',
  'dataElements',
  'volumetry',
  'omftVolumetry',
  'monitoringRequirement',
  'securityRequirements',
  'encryptionRequired',
  'encryptionType',
  'archivalStrategy',
  'postTransferActions',
  'fileSizeVolume',
  'rollbackPlan',
  'omftRollbackPlan',
  'impactAssessment',
  'omftImpactAssessment',
  'technicalContact',
  'domainTeamContact',
  'businessOwner',
  'projectCode',
  'businessPriorityDriver',
  'deadlineType',
  'expectedGoLiveDate',
  'dependencies',
  'serviceType',
  'notes',
])

/**
 * Legacy deterministic planner retained for readiness helpers/tests.
 * Runtime follow-up questions and clickable options now come from
 * IntelligentIntakeAgent (validated in response-options.ts).
 */
export function planNextQuestions(
  context: IntakeAiContext,
  options?: { materializedPendingKeys?: string[] },
): QuestionPlan {
  const questions: PlannedQuestion[] = []
  const excludedAnsweredFieldKeys: string[] = []
  const missingApplicableFieldKeys = context.missingRequired
    .map((item) => item.fieldKey)
    .filter((key) => key !== '_flows')

  const pending = context.pendingFlowDiscoveries
  const unresolvedPending = pending.filter(
    (item) => !item.platform || !item.requestType,
  )
  const unresolvedPendingKeys = unresolvedPending.map(
    (item) => item.provisionalKey,
  )
  const resolvedPendingKeys = options?.materializedPendingKeys ?? []

  const push = (question: PlannedQuestion) => {
    if (questions.length >= 2) return
    if (questions.some((item) => item.questionId === question.questionId)) return
    const hasFreeTextOnly = questions.some(
      (item) => item.freeTextExpected && (!item.options || item.options.length === 0),
    )
    const hasOptions = questions.some(
      (item) => item.options && item.options.length > 0,
    )
    const incomingFreeTextOnly =
      question.freeTextExpected &&
      (!question.options || question.options.length === 0)
    const incomingHasOptions = Boolean(question.options?.length)
    // Never mix a free-text question with unrelated clickable options.
    if (hasFreeTextOnly && incomingHasOptions) return
    if (hasOptions && incomingFreeTextOnly) return
    questions.push(question)
  }

  if (isIntakeSubmissionReady(context)) {
    return {
      questions: [
        {
          questionId: 'intake-complete',
          fieldKey: null,
          flowKey: null,
          purpose: 'Guide requester to submit',
          askPrompt: INTAKE_COMPLETE_MESSAGE,
          freeTextExpected: false,
          selectionMode: 'single',
          options: [
            {
              id: 'review-submit',
              label: 'Review & Submit',
              value: '__REVIEW_SUBMIT__',
            },
          ],
        },
      ],
      missingApplicableFieldKeys,
      excludedAnsweredFieldKeys: [...missingApplicableFieldKeys],
      unresolvedPendingKeys,
      resolvedPendingKeys,
      intakeComplete: true,
    }
  }

  const markAnswered = (fieldKey: string) => {
    if (!excludedAnsweredFieldKeys.includes(fieldKey)) {
      excludedAnsweredFieldKeys.push(fieldKey)
    }
  }

  // 1) Platform / request type — only for unresolved pending discoveries.
  // Never re-ask once a confirmed flow exists and pending identity is resolved.
  const noFlows = context.request.flows.length === 0
  const pendingNeedsPlatform =
    unresolvedPending.some((item) => !item.platform) ||
    (noFlows && pending.length > 0 && pending.some((item) => !item.platform))
  const pendingNeedsRequestType =
    unresolvedPending.some((item) => !item.requestType) ||
    (noFlows && pending.length > 0 && pending.some((item) => !item.requestType))

  if (pendingNeedsPlatform) {
    push({
      questionId: 'platform',
      fieldKey: 'platform',
      flowKey:
        unresolvedPending[0]?.provisionalKey ??
        pending[0]?.provisionalKey ??
        null,
      purpose: 'Confirm integration platform',
      askPrompt:
        'Which approach fits this work — Oracle Integration Cloud (OIC), Oracle Managed File Transfer (OMFT), or are you unsure?',
      freeTextExpected: true,
      selectionMode: 'single',
      options: [
        {
          id: 'platform-oic',
          label: 'Oracle Integration Cloud (OIC)',
          value: 'OIC',
        },
        {
          id: 'platform-omft',
          label: 'Oracle Managed File Transfer (OMFT)',
          value: 'OMFT',
        },
        {
          id: 'platform-unsure',
          label: 'Not sure — need guidance',
          value: 'Not sure — need guidance choosing between OIC and OMFT',
        },
      ],
    })
  } else {
    markAnswered('platform')
  }

  if (pendingNeedsRequestType) {
    push({
      questionId: 'requestType',
      fieldKey: 'requestType',
      flowKey:
        unresolvedPending[0]?.provisionalKey ??
        pending[0]?.provisionalKey ??
        null,
      purpose: 'Confirm new vs enhancement',
      askPrompt:
        'Is this a new integration or an enhancement to an existing one?',
      freeTextExpected: true,
      selectionMode: 'single',
      options: [
        { id: 'rt-new', label: 'New integration', value: 'NEW' },
        { id: 'rt-enh', label: 'Enhancement', value: 'ENHANCEMENT' },
      ],
    })
  } else {
    markAnswered('requestType')
  }

  // Keep platform + request type paired when both are missing.
  if (pendingNeedsPlatform || pendingNeedsRequestType) {
    return {
      questions,
      missingApplicableFieldKeys,
      excludedAnsweredFieldKeys,
      unresolvedPendingKeys,
      resolvedPendingKeys,
      intakeComplete: false,
    }
  }

  // 2) Flow business fields for confirmed flows
  for (const flow of context.request.flows) {
    if (questions.length >= 2) break
    const values = flow.values

    if (flow.platform === 'OIC' && flow.requestType === 'NEW') {
      if (!isFilled(values.providerSystems) || !isFilled(values.consumerSystems)) {
        push({
          questionId: `systems-${flow.flowKey}`,
          fieldKey: 'providerSystems',
          flowKey: flow.flowKey,
          purpose: 'Confirm source and target systems',
          askPrompt:
            'Which system is the source of the information, and which system should receive it?',
          freeTextExpected: true,
          selectionMode: 'single',
          options: null,
        })
      } else {
        markAnswered('providerSystems')
        markAnswered('consumerSystems')
      }

      if (
        !isFilled(values.integrationLogic) &&
        questions.length < 2 &&
        !canInferBusinessBehavior(context, flow)
      ) {
        push({
          questionId: `behavior-${flow.flowKey}`,
          fieldKey: 'integrationLogic',
          flowKey: flow.flowKey,
          purpose: 'Clarify expected business behavior',
          askPrompt: 'What should the integration accomplish for the business?',
          freeTextExpected: true,
          selectionMode: 'single',
          options: null,
        })
      } else if (isFilled(values.integrationLogic) || canInferBusinessBehavior(context, flow)) {
        markAnswered('integrationLogic')
      }

      if (!isFilled(values.triggerMechanism) && questions.length < 2) {
        push({
          questionId: `trigger-${flow.flowKey}`,
          fieldKey: 'triggerMechanism',
          flowKey: flow.flowKey,
          purpose: 'Clarify when synchronization should run',
          askPrompt: 'How often should the information be synchronized?',
          freeTextExpected: true,
          selectionMode: 'single',
          options: [
            { id: 'trig-sched', label: 'Scheduled', value: 'Scheduled' },
            {
              id: 'trig-event',
              label: 'Whenever a record changes',
              value: 'Event-driven',
            },
            {
              id: 'trig-demand',
              label: 'On demand',
              value: 'On-demand / Manual Trigger',
            },
            {
              id: 'trig-unsure',
              label: 'Not sure',
              value: 'Not sure yet about the trigger mechanism',
            },
          ],
        })
      } else if (isFilled(values.triggerMechanism)) {
        markAnswered('triggerMechanism')
      }
    }

    if (flow.platform === 'OMFT' && flow.requestType === 'NEW') {
      if (
        !isFilled(values.sourceConnectionDetails) ||
        !isFilled(values.targetConnectionDetails)
      ) {
        push({
          questionId: `omft-systems-${flow.flowKey}`,
          fieldKey: 'sourceConnectionDetails',
          flowKey: flow.flowKey,
          purpose: 'Confirm source and target for file transfer',
          askPrompt:
            'Where should files come from, and where should they be delivered?',
          freeTextExpected: true,
          selectionMode: 'single',
          options: null,
        })
      }
      if (!isFilled(values.pollingFrequency) && questions.length < 2) {
        push({
          questionId: `omft-schedule-${flow.flowKey}`,
          fieldKey: 'pollingFrequency',
          flowKey: flow.flowKey,
          purpose: 'Clarify transfer timing',
          askPrompt: 'How often should the file transfer run?',
          freeTextExpected: true,
          selectionMode: 'single',
          options: null,
        })
      }
    }
  }

  // 3) Project priority and functional contact
  const project = context.request.projectValues
  if (!isFilled(project.priority) && questions.length < 2) {
    const priorityField = context.templateGuidance.find(
      (field) => field.fieldKey === 'priority',
    )
    const allowed = Array.isArray(priorityField?.allowedValues)
      ? (priorityField!.allowedValues as string[])
      : ['High', 'Medium', 'Low']
    push({
      questionId: 'priority',
      fieldKey: 'priority',
      flowKey: null,
      purpose: 'Capture business priority',
      askPrompt: 'How urgent is this for the business?',
      freeTextExpected: true,
      selectionMode: 'single',
      options: enumOptions('priority', allowed),
    })
  } else if (isFilled(project.priority)) {
    markAnswered('priority')
  }

  if (!isFilled(project.functionalContact) && questions.length < 2) {
    push({
      questionId: 'functionalContact',
      fieldKey: 'functionalContact',
      flowKey: null,
      purpose: 'Capture functional contact',
      askPrompt:
        'Who is the main business contact for this request (name and email if available)?',
      freeTextExpected: true,
      selectionMode: 'single',
      options: null,
    })
  } else if (isFilled(project.functionalContact)) {
    markAnswered('functionalContact')
  }

  // 4) Acceptance criteria — present alone so Confirm/Request changes match the ask.
  if (questions.length === 0) {
    for (const flow of context.request.flows) {
      const criteria = flow.values.acceptanceCriteria
      if (isFilled(criteria)) {
        markAnswered('acceptanceCriteria')
        if (!isAcceptanceCriteriaConfirmed(criteria)) {
          questions.push({
            questionId: `ac-${flow.flowKey}`,
            fieldKey: 'acceptanceCriteria',
            flowKey: flow.flowKey,
            purpose: 'Confirm proposed acceptance criteria',
            askPrompt:
              'I drafted acceptance criteria from what you shared. Do these look right?',
            freeTextExpected: true,
            selectionMode: 'single',
            options: [
              {
                id: `ac-confirm-${flow.flowKey}`,
                label: 'Confirm',
                value: `Confirm acceptance criteria for ${flow.name}`,
              },
              {
                id: `ac-change-${flow.flowKey}`,
                label: 'Request changes',
                value: `Please revise the acceptance criteria for ${flow.name}`,
              },
            ],
          })
          break
        }
      } else {
        questions.push({
          questionId: `ac-draft-${flow.flowKey}`,
          fieldKey: 'acceptanceCriteria',
          flowKey: flow.flowKey,
          purpose: 'Propose acceptance criteria from captured facts',
          askPrompt:
            'I can draft acceptance criteria from the requirements so far — should I propose them?',
          freeTextExpected: true,
          selectionMode: 'single',
          options: [
            {
              id: `ac-propose-${flow.flowKey}`,
              label: 'Yes, draft them',
              value: 'Please draft acceptance criteria from what we have captured',
            },
          ],
        })
        break
      }
    }
  }

  return {
    questions: questions.slice(0, 2),
    missingApplicableFieldKeys,
    excludedAnsweredFieldKeys,
    unresolvedPendingKeys,
    resolvedPendingKeys,
    intakeComplete: false,
  }
}

function canInferBusinessBehavior(
  context: IntakeAiContext,
  flow: IntakeAiContext['request']['flows'][number],
): boolean {
  if (isFilled(flow.values.integrationLogic)) return true
  if (isFilled(flow.values.businessProcessContext)) return true
  if (isFilled(context.request.projectValues.valueStatement)) return true
  return context.pendingFlowDiscoveries.some((item) =>
    Boolean(item.businessProblem?.trim()),
  )
}

export function questionPlanToResponseOptions(plan: QuestionPlan) {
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

export function questionPlanForConversationAgent(plan: QuestionPlan) {
  return {
    intakeComplete: plan.intakeComplete,
    askOnlyTheseQuestions: plan.questions.map((question) => ({
      questionId: question.questionId,
      fieldKey: question.fieldKey,
      flowKey: question.flowKey,
      purpose: question.purpose,
      askPrompt: question.askPrompt,
      freeTextExpected: question.freeTextExpected,
      hasClickableOptions: Boolean(question.options?.length),
      optionLabels: question.options?.map((option) => option.label) ?? [],
    })),
    doNotAskFieldKeys: [
      ...ARCHITECT_ONLY_FIELD_KEYS,
      ...plan.excludedAnsweredFieldKeys,
    ],
    rules: [
      'Ask only the questions in askOnlyTheseQuestions.',
      'Do not invent additional questions.',
      'Do not ask architect-only technical design questions.',
      'Keep wording close to askPrompt; you may lightly rephrase for natural tone.',
      'If clickable options exist, align your spoken question with those choices and do not re-list the choices in prose.',
      'If intakeComplete is true, use askPrompt as the completion message and stop gathering information.',
      'Prefer a short successful intake over an exhaustive conversation.',
    ],
  }
}
