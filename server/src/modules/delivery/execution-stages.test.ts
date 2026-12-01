import { describe, expect, it } from 'vitest'
import {
  allowedDeveloperActions,
  allowedOpsActions,
  assertDeveloperTransition,
  assertOpsTransition,
  canReportDeveloperBlocker,
  nextStageForDeveloperAction,
  POST_HANDOVER_STAGE,
} from './execution-stages.js'
import {
  deriveRequestStatusFromExecutionStages,
  jiraStatusForExecution,
  projectStatusLabel,
  requestStatusForExecutionStage,
} from '../lifecycle/status.js'
import {
  toBusinessView,
  toOperationsView,
  toTechnicalView,
} from './escalation-service.js'
import {
  ESCALATION_BUSINESS_FALLBACK_BLOCKER,
  validateDeliveryEscalationOutput,
} from './delivery-escalation-schema.js'

describe('execution stage transitions', () => {
  it('allows developer happy-path transitions', () => {
    expect(nextStageForDeveloperAction('ASSIGNED_FOR_DELIVERY', 'startDevelopment')).toBe(
      'DEVELOPMENT_IN_PROGRESS',
    )
    expect(
      assertDeveloperTransition('DEVELOPMENT_IN_PROGRESS', 'startUnitTesting'),
    ).toBe('UNIT_TESTING_IN_PROGRESS')
    expect(
      assertDeveloperTransition('UNIT_TESTING_IN_PROGRESS', 'completeDevelopment'),
    ).toBe('DEVELOPMENT_COMPLETE')
    expect(POST_HANDOVER_STAGE).toBe('READY_FOR_SIT')
  })

  it('blocks invalid developer transitions', () => {
    expect(() =>
      assertDeveloperTransition('READY_FOR_SIT', 'startDevelopment'),
    ).toThrow(/not allowed/)
  })

  it('allows ops transitions after handover', () => {
    expect(assertOpsTransition('READY_FOR_SIT', 'startSit')).toBe(
      'SIT_IN_PROGRESS',
    )
    expect(assertOpsTransition('UAT_COMPLETE', 'confirmProductionDeployed')).toBe(
      'PRODUCTION_DEPLOYED',
    )
    expect(
      assertOpsTransition('PRODUCTION_DEPLOYED', 'completeDelivery'),
    ).toBe('DELIVERY_COMPLETE')
  })

  it('hides transition actions while blocked but still lists blocker report when eligible', () => {
    expect(allowedDeveloperActions('DEVELOPMENT_IN_PROGRESS', true)).toEqual([])
    expect(allowedDeveloperActions('DEVELOPMENT_IN_PROGRESS', false)).toContain(
      'reportBlocker',
    )
    expect(canReportDeveloperBlocker('READY_FOR_SIT')).toBe(false)
    expect(allowedOpsActions('SIT_IN_PROGRESS', true)).toEqual([])
    expect(allowedOpsActions('SIT_IN_PROGRESS', false)).toContain(
      'requestAssistance',
    )
  })

  it('lists Complete Development before Return to Development', () => {
    expect(allowedDeveloperActions('UNIT_TESTING_IN_PROGRESS', false)).toEqual([
      'completeDevelopment',
      'returnToDevelopment',
      'reportBlocker',
    ])
  })

  it('lists forward ops action before requestAssistance', () => {
    expect(allowedOpsActions('READY_FOR_SIT', false)).toEqual([
      'startSit',
      'requestAssistance',
    ])
    expect(allowedOpsActions('UAT_COMPLETE', false)).toEqual([
      'confirmProductionDeployed',
      'requestAssistance',
    ])
    expect(allowedOpsActions('PRODUCTION_DEPLOYED', false)).toEqual([
      'completeDelivery',
      'requestAssistance',
    ])
  })
})

describe('execution status roll-up', () => {
  it('maps stages onto request statuses', () => {
    expect(requestStatusForExecutionStage('DEVELOPMENT_COMPLETE')).toBe(
      'READY_FOR_SIT',
    )
    expect(requestStatusForExecutionStage('SIT_COMPLETE')).toBe(
      'SIT_IN_PROGRESS',
    )
    expect(requestStatusForExecutionStage('DELIVERY_COMPLETE')).toBe(
      'DELIVERY_COMPLETE',
    )
  })

  it('uses bottleneck (least advanced) stage across flows', () => {
    expect(
      deriveRequestStatusFromExecutionStages([
        'DELIVERY_COMPLETE',
        'DEVELOPMENT_IN_PROGRESS',
        'UAT_IN_PROGRESS',
      ]),
    ).toBe('DEVELOPMENT_IN_PROGRESS')
  })

  it('returns DELIVERY_COMPLETE only when all flows complete', () => {
    expect(
      deriveRequestStatusFromExecutionStages([
        'DELIVERY_COMPLETE',
        'DELIVERY_COMPLETE',
      ]),
    ).toBe('DELIVERY_COMPLETE')
  })

  it('overlays blocked label on jira execution status', () => {
    expect(jiraStatusForExecution('SIT_IN_PROGRESS', true)).toBe(
      'SIT in Progress (Blocked)',
    )
    expect(projectStatusLabel('READY_FOR_SIT')).toBe('Ready for SIT')
  })
})

describe('escalation projections and AI fallback', () => {
  const baseEscalation = {
    id: 'esc-1',
    status: 'AWAITING_LEAD_RESPONSE' as const,
    origin: 'DEVELOPER_BLOCKER' as const,
    interruptedStage: 'DEVELOPMENT_IN_PROGRESS' as const,
    isActive: true,
    resolvedAt: null,
    reporter: {
      id: 'u1',
      name: 'Dev',
      email: 'dev@example.com',
      role: 'DEVELOPER' as const,
    },
    assignedDeveloper: {
      id: 'u1',
      name: 'Dev',
      email: 'dev@example.com',
      role: 'DEVELOPER' as const,
    },
    executionCycle: {
      id: 'c1',
      stage: 'DEVELOPMENT_IN_PROGRESS' as const,
      isBlocked: true,
      interruptedStage: 'DEVELOPMENT_IN_PROGRESS' as const,
    },
    flow: { id: 'f1', flowKey: 'F1', name: 'Flow' },
    request: {
      id: 'r1',
      publicId: 'OF-REQ-SYNTH-001',
      status: 'DEVELOPMENT_IN_PROGRESS' as const,
    },
    events: [
      {
        id: 'e1',
        kind: 'BLOCKER_REPORTED' as const,
        actorId: 'u1',
        technicalBody: 'secret stack trace',
        businessBody: ESCALATION_BUSINESS_FALLBACK_BLOCKER,
        isTechnicalRestricted: true,
        createdAt: new Date(),
        payload: null,
      },
    ],
    aiCommunications: [
      {
        id: 'ai1',
        kind: 'BLOCKER_ANALYSIS' as const,
        technicalSummary: 'tech detail',
        businessUpdate: ESCALATION_BUSINESS_FALLBACK_BLOCKER,
        generationStatus: 'FAILED' as const,
        generatedAt: null,
      },
    ],
  }

  it('strips technical bodies from business view', () => {
    const business = toBusinessView(baseEscalation as never)
    expect(business.view).toBe('business')
    expect(business.events[0]).not.toHaveProperty('technicalBody')
    expect(business.aiCommunications[0]).not.toHaveProperty('technicalSummary')
    expect(business.aiCommunications[0]?.businessUpdate).toBe(
      ESCALATION_BUSINESS_FALLBACK_BLOCKER,
    )
  })

  it('keeps technical bodies in technical view', () => {
    const technical = toTechnicalView(baseEscalation as never)
    expect(technical.view).toBe('technical')
    expect(technical.events[0]?.technicalBody).toBe('secret stack trace')
    expect(technical.aiCommunications[0]?.technicalSummary).toBe('tech detail')
  })

  it('operations view keeps ops reports but strips lead guidance and AI technical summaries', () => {
    const opsEscalation = {
      ...baseEscalation,
      origin: 'OPERATIONS_ASSISTANCE' as const,
      events: [
        {
          id: 'e-ops',
          kind: 'OPS_ASSISTANCE_REQUESTED' as const,
          actorId: 'ops1',
          technicalBody: 'SIT failed on mapping',
          businessBody: ESCALATION_BUSINESS_FALLBACK_BLOCKER,
          isTechnicalRestricted: true,
          createdAt: new Date(),
          payload: null,
        },
        {
          id: 'e-lead',
          kind: 'LEAD_GUIDANCE' as const,
          actorId: 'lead1',
          technicalBody: 'restricted lead guidance',
          businessBody: null,
          isTechnicalRestricted: true,
          createdAt: new Date(),
          payload: null,
        },
        {
          id: 'e-dev',
          kind: 'DEVELOPER_CONFIRMED_RESOLUTION' as const,
          actorId: 'dev1',
          technicalBody: 'restricted developer resolution notes',
          businessBody: null,
          isTechnicalRestricted: true,
          createdAt: new Date(),
          payload: null,
        },
      ],
    }
    const opsView = toOperationsView(opsEscalation as never)
    expect(opsView.view).toBe('operations')
    expect(opsView.events.map((e) => e.kind)).toEqual([
      'OPS_ASSISTANCE_REQUESTED',
    ])
    const firstEvent = opsView.events[0] as {
      technicalBody?: string | null
    }
    expect(firstEvent.technicalBody).toBe('SIT failed on mapping')
    expect(opsView.aiCommunications[0]).not.toHaveProperty('technicalSummary')
    expect(opsView.aiCommunications[0]?.businessUpdate).toBe(
      ESCALATION_BUSINESS_FALLBACK_BLOCKER,
    )
  })

  it('validates escalation agent schema and keeps fallback constant', () => {
    const ok = validateDeliveryEscalationOutput({
      technicalSummary: 'Adapter credential rejected',
      businessUpdate: 'Delivery is temporarily blocked while the team investigates.',
    })
    expect(ok.ok).toBe(true)
    expect(ESCALATION_BUSINESS_FALLBACK_BLOCKER.length).toBeGreaterThan(20)
  })

  it('uses awaiting-verification language for correction-submitted fallback', async () => {
    const { ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED } = await import(
      './delivery-escalation-schema.js'
    )
    expect(ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED.toLowerCase()).toContain(
      'awaiting',
    )
    expect(ESCALATION_BUSINESS_FALLBACK_CORRECTION_SUBMITTED.toLowerCase()).not.toContain(
      'has been addressed',
    )
  })
})
