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
      templateVersion: 1,
      contentRevision: 2,
      completenessPercent: 10,
      projectValues: {
        projectName: 'Asset Management Modernization',
        valueStatement:
          'Automate asset synchronization to improve financial asset record accuracy.',
        requestorName: 'Tester',
        requestDate: '2026-11-28',
      },
      flows: [],
      template: { version: 1, fields: [] },
    },
    templateGuidance: [
      {
        fieldKey: 'projectName',
        label: 'Project Name',
        scope: 'PROJECT',
        platform: null,
        requestType: null,
        requiredMode: 'MANDATORY',
        condition: null,
        dataType: 'STRING',
        allowedValues: null,
        aiGuidance: null,
        exampleText: null,
      },
      {
        fieldKey: 'providerSystems',
        label: 'Provider System(s)',
        scope: 'FLOW',
        platform: 'OIC',
        requestType: 'NEW',
        requiredMode: 'MANDATORY',
        condition: null,
        dataType: 'TEXT',
        allowedValues: null,
        aiGuidance: null,
        exampleText: null,
      },
      {
        fieldKey: 'filePattern',
        label: 'File Pattern',
        scope: 'FLOW',
        platform: 'OMFT',
        requestType: 'NEW',
        requiredMode: 'MANDATORY',
        condition: null,
        dataType: 'STRING',
        allowedValues: null,
        aiGuidance: null,
        exampleText: null,
      },
    ],
    missingRequired: [
      { scope: 'PROJECT', fieldKey: 'priority' },
      { scope: 'FLOW', fieldKey: '_flows' },
    ],
    history: [
      {
        role: 'USER',
        content: 'Asset Management Modernization...',
        createdAt: new Date().toISOString(),
        metadata: null,
      },
    ],
    pendingFlowDiscoveries: [
      {
        provisionalKey: 'asset-sync',
        name: 'Asset sync',
        sourceSystem: 'Maximo',
        targetSystem: 'Oracle ERP',
        businessProblem: 'Manual synchronization causes discrepancies.',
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

describe('AI context payloads', () => {
  it('IntelligentIntake context includes draft, pending, history, and template', () => {
    const payload = buildIntelligentIntakeContextPayload(baseContext())

    expect(payload.currentFormState.projectValues.projectName).toBe(
      'Asset Management Modernization',
    )
    expect(payload.unresolvedDiscoveries[0]?.sourceSystem).toBe('Maximo')
    expect(payload.conversationHistory.length).toBeGreaterThan(0)
    expect(payload.intakeTemplate.fields.some((f) => f.fieldKey === 'projectName')).toBe(
      true,
    )
  })

  it('classifier context excludes the intake template catalog', () => {
    const payload = buildClassifierContextPayload(baseContext())
    expect(payload.draftSummary.publicId).toBe('OF-1')
    expect(
      Object.prototype.hasOwnProperty.call(payload, 'intakeTemplate'),
    ).toBe(false)
    expect(JSON.stringify(payload)).not.toContain('providerSystems')
  })

  it('omits irrelevant platform branches when platform is unknown', () => {
    const fields = selectRelevantTemplateFields(
      baseContext().templateGuidance,
      [],
      baseContext().pendingFlowDiscoveries,
    )

    expect(fields.some((field) => field.fieldKey === 'projectName')).toBe(true)
    expect(fields.some((field) => field.fieldKey === 'providerSystems')).toBe(
      false,
    )
    expect(fields.some((field) => field.fieldKey === 'filePattern')).toBe(false)
  })

  it('includes OIC NEW branch once platform is known', () => {
    const fields = selectRelevantTemplateFields(
      baseContext().templateGuidance,
      [
        {
          id: 'f1',
          flowKey: 'INT-001',
          name: 'Asset Sync',
          platform: 'OIC',
          requestType: 'NEW',
          values: {},
        },
      ],
      [],
    )

    expect(fields.some((field) => field.fieldKey === 'providerSystems')).toBe(
      true,
    )
    expect(fields.some((field) => field.fieldKey === 'filePattern')).toBe(false)
  })
})
