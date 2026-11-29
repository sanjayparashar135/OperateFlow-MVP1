import { describe, expect, it } from 'vitest'
import {
  buildClassifierContextPayload,
  buildIntelligentIntakeContextPayload,
  selectRelevantTemplateFields,
  type IntakeAiContext,
} from './context.js'

function baseContext(
  overrides: Partial<IntakeAiContext> = {},
): IntakeAiContext {
  return {
    request: {
      id: 'req-1',
      publicId: 'OF-1',
      templateVersion: 3,
      contentRevision: 2,
      completenessPercent: 100,
      projectValues: {
        projectName: 'Nightly Workday to HCM sync',
        expectedBusinessLogic:
          'Synchronize employee information from Workday to Oracle HCM every night.',
        requestorName: 'Tester',
        requestDate: '2026-11-28',
      },
      flows: [],
      template: { version: 3, fields: [] },
    },
    templateGuidance: [
      {
        fieldKey: 'projectName',
        label: 'Request Title',
        scope: 'PROJECT',
        platform: null,
        requestType: null,
        requiredMode: 'OPTIONAL',
        condition: null,
        dataType: 'STRING',
        allowedValues: null,
        aiGuidance: null,
        exampleText: null,
        systemManaged: false,
      },
      {
        fieldKey: 'expectedBusinessLogic',
        label: 'Expected Business Logic',
        scope: 'PROJECT',
        platform: null,
        requestType: null,
        requiredMode: 'OPTIONAL',
        condition: null,
        dataType: 'TEXT',
        allowedValues: null,
        aiGuidance: null,
        exampleText: null,
        systemManaged: false,
      },
      {
        fieldKey: 'platform',
        label: 'Technology',
        scope: 'FLOW',
        platform: null,
        requestType: null,
        requiredMode: 'OPTIONAL',
        condition: null,
        dataType: 'ENUM',
        allowedValues: ['OIC', 'OMFT', 'UNKNOWN'],
        aiGuidance: null,
        exampleText: null,
        systemManaged: true,
      },
    ],
    missingRequired: [],
    history: [
      {
        role: 'USER',
        content: 'Workday to Oracle HCM nightly sync',
        createdAt: new Date().toISOString(),
        metadata: null,
      },
    ],
    pendingFlowDiscoveries: [
      {
        provisionalKey: 'employee-sync',
        name: 'Employee sync',
        sourceSystem: 'Workday',
        targetSystem: 'Oracle HCM',
        businessProblem: null,
        notes: null,
        platform: null,
        requestType: null,
        otherFacts: [],
      },
    ],
    conversationId: 'conv-1',
    ...overrides,
  } as IntakeAiContext
}

describe('AI context payloads (Build 8)', () => {
  it('IntelligentIntake context includes complete template from the first turn', () => {
    const payload = buildIntelligentIntakeContextPayload(baseContext())

    expect(payload.intakeTemplate.complete).toBe(true)
    expect(payload.intakeTemplate.fields.map((f) => f.fieldKey)).toEqual(
      expect.arrayContaining(['projectName', 'expectedBusinessLogic', 'platform']),
    )
    expect(payload.currentFormState.projectValues.projectName).toBe(
      'Nightly Workday to HCM sync',
    )
    expect(payload.unresolvedDiscoveries[0]?.sourceSystem).toBe('Workday')
  })

  it('classifier context excludes the intake template catalog', () => {
    const payload = buildClassifierContextPayload(baseContext())
    expect(payload.draftSummary.publicId).toBe('OF-1')
    expect(
      Object.prototype.hasOwnProperty.call(payload, 'intakeTemplate'),
    ).toBe(false)
  })

  it('does not filter template fields when technology is unknown', () => {
    const fields = selectRelevantTemplateFields(
      baseContext().templateGuidance,
      [],
      baseContext().pendingFlowDiscoveries,
    )

    expect(fields).toHaveLength(baseContext().templateGuidance.length)
  })
})
