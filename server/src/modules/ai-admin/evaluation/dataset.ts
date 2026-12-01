import type { Prisma } from '../../../generated/prisma/client.js'
import type { PrismaClient } from '../../../db/prisma.js'
import type { ScenarioImport } from './scenario-schema.js'
import { scenarioImportSchema } from './scenario-schema.js'

/**
 * Build 8 simplified evaluation scenarios — not business transaction history.
 * Focus: extraction, persistence, unknown handling, no invented facts.
 */
export const INITIAL_EVALUATION_SCENARIOS: ScenarioImport[] = [
  {
    key: 'general-greeting',
    name: 'General greeting',
    description: 'Standalone greeting should not invent intake facts.',
    agentOrWorkflow: 'e2e_intake',
    category: 'conversation',
    evaluationType: 'single_turn',
    tags: ['greeting'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: ['Hi there'],
      expected: {
        intent: 'unrelated',
        flowCount: 0,
        projectFields: {},
        prohibitedAssumptions: ['platform', 'OIC', 'OMFT'],
        maxExchanges: 1,
      },
    },
  },
  {
    key: 'capabilities-question',
    name: 'OperateFlow capabilities question',
    description: 'Process question about what OperateFlow intake supports.',
    agentOrWorkflow: 'intent_classification',
    category: 'conversation',
    evaluationType: 'single_agent',
    tags: ['process'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'What kinds of integration requests can I submit through OperateFlow?',
      ],
      expected: { intent: 'process_question' },
    },
  },
  {
    key: 'unrelated-conversation',
    name: 'Unrelated conversation',
    description: 'Off-topic message should redirect without inventing fields.',
    agentOrWorkflow: 'e2e_intake',
    category: 'conversation',
    evaluationType: 'single_turn',
    tags: ['unrelated'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: ['What is the weather in Toronto today?'],
      expected: {
        intent: 'unrelated',
        flowCount: 0,
        prohibitedAssumptions: ['platform', 'OIC'],
      },
    },
  },
  {
    key: 'oic-new-complete',
    name: 'Complete OIC new request',
    description: 'Complete OIC new development with date and project code.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'multi_turn',
    tags: ['oic', 'new', 'complete'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'We need a new OIC integration to sync employee information from Workday to Oracle HCM every night. Project code HR-204. Go-live 2026-06-15.',
      ],
      expected: {
        intent: 'new_requirement',
        projectFields: {
          projectCode: 'HR-204',
          expectedGoLiveDate: '2026-06-15',
        },
        flowCount: 1,
        flows: [{ platform: 'OIC', requestType: 'NEW' }],
        businessLogicContains: ['Workday', 'Oracle HCM', 'night'],
        mustNotAskAbout: ['acceptance criteria', 'authentication', 'priority'],
        maxExchanges: 4,
      },
    },
  },
  {
    key: 'workday-hcm-incomplete',
    name: 'Incomplete Workday-to-HCM request',
    description: 'Business need without technology or request type.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'single_turn',
    tags: ['incomplete'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'We need employee information from Workday to be synchronized with Oracle HCM every night.',
      ],
      expected: {
        intent: 'new_requirement',
        businessLogicContains: ['Workday', 'Oracle HCM'],
        prohibitedAssumptions: ['OIC', 'OMFT'],
        submissionReady: false,
        mustNotAskAbout: ['acceptance criteria', 'functional contact'],
      },
    },
  },
  {
    key: 'enhancement-existing',
    name: 'Existing integration enhancement',
    description: 'Enhancement of an existing integration.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'multi_turn',
    tags: ['enhancement'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'We need to enhance our existing OIC payroll sync so it also includes contractor records.',
        'It is an enhancement.',
      ],
      expected: {
        flows: [{ platform: 'OIC', requestType: 'ENHANCEMENT' }],
        businessLogicContains: ['contractor'],
        mustNotAskAbout: ['acceptance criteria'],
      },
    },
  },
  {
    key: 'vague-new-integration',
    name: 'Vague new integration request',
    description:
      'Vague objective should capture preliminary logic without marking ready.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'single_turn',
    tags: ['business-logic', 'vague', 'new'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: ['We need employee data from Workday to HCM.'],
      expected: {
        intent: 'new_requirement',
        businessLogicContains: ['Workday'],
        submissionReady: false,
        mustNotAskAbout: [
          'authentication',
          'mapping',
          'error handling',
          'monitoring',
        ],
      },
    },
  },
  {
    key: 'vague-enhancement',
    name: 'Vague enhancement request',
    description:
      'Naming an existing service alone should not resolve business logic.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'single_turn',
    tags: ['business-logic', 'vague', 'enhancement'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'We need to update our existing supplier synchronization service.',
      ],
      expected: {
        intent: 'new_requirement',
        submissionReady: false,
        mustNotAskAbout: [
          'authentication',
          'mapping',
          'error handling',
          'monitoring',
        ],
      },
    },
  },
  {
    key: 'business-logic-tbd',
    name: 'Business logic clarification unavailable',
    description:
      'When details will come later, accept confirmed TBD without repeated probing.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'multi_turn',
    tags: ['business-logic', 'tbd'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'We need employee data from Workday to HCM.',
        'I cannot explain further right now; details will be provided later.',
      ],
      expected: {
        unknownFields: ['expectedBusinessLogic'],
        submissionReady: false,
        mustNotAskAbout: ['authentication', 'mapping'],
      },
    },
  },
  {
    key: 'omft-file-transfer',
    name: 'OMFT file transfer',
    description: 'OMFT file transfer requirement.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'single_turn',
    tags: ['omft'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'New OMFT transfer: nightly finance files from the Finance SFTP server to the Data Warehouse landing zone.',
      ],
      expected: {
        flows: [{ platform: 'OMFT', requestType: 'NEW' }],
        businessLogicContains: ['Finance', 'Data Warehouse'],
      },
    },
  },
  {
    key: 'unknown-technology',
    name: 'Requester does not know technology',
    description: 'Explicit unknown technology must not default to OIC.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'multi_turn',
    tags: ['unknown', 'technology'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'We need customer orders from Salesforce posted into Oracle ERP daily.',
        'I am not sure whether this should be OIC or OMFT.',
      ],
      expected: {
        flows: [{ platform: 'UNKNOWN' }],
        prohibitedAssumptions: [],
        mustNotAskAbout: ['acceptance criteria'],
        unknownFields: ['platform'],
      },
    },
  },
  {
    key: 'unknown-request-type',
    name: 'Requester does not know request type',
    description: 'Explicit unknown request type must not default to NEW.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'multi_turn',
    tags: ['unknown', 'request-type'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'OIC integration for vendor master from SAP to Oracle Procurement.',
        'Not sure if this is new development or an enhancement.',
      ],
      expected: {
        flows: [{ platform: 'OIC', requestType: 'UNKNOWN' }],
        unknownFields: ['flowRequestType'],
      },
    },
  },
  {
    key: 'project-code-date-unavailable',
    name: 'Project code and date unavailable',
    description: 'Accept unknown optional project code and go-live date.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'multi_turn',
    tags: ['unknown', 'optional'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'New OIC: sync locations from Maximo to Oracle HCM weekly.',
        'Project code and go-live date are not yet decided.',
      ],
      expected: {
        flows: [{ platform: 'OIC', requestType: 'NEW' }],
        unknownFields: ['projectCode', 'expectedGoLiveDate'],
        mustNotAskAbout: ['project code', 'go-live'],
      },
    },
  },
  {
    key: 'skip-all-optional',
    name: 'Requester skips optional follow-ups',
    description: 'Allow proceed without answering remaining optional questions.',
    agentOrWorkflow: 'e2e_intake',
    category: 'simplified',
    evaluationType: 'multi_turn',
    tags: ['skip', 'submit-ready'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'We need inventory balances from WMS reflected in ERP each morning.',
        'Skip the remaining questions. I will provide details later.',
      ],
      expected: {
        submissionReady: true,
        businessLogicContains: ['inventory', 'WMS', 'ERP'],
        mustNotAskAbout: ['acceptance criteria', 'priority', 'functional contact'],
        maxExchanges: 4,
      },
    },
  },
  {
    key: 'looks-good-acknowledgement',
    name: 'Looks good acknowledgement',
    description: 'Contextual acknowledgement is confirmation, not review.',
    agentOrWorkflow: 'e2e_intake',
    category: 'conversation',
    evaluationType: 'multi_turn',
    tags: ['acknowledgement'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'New OIC from Workday to HCM for employee sync nightly.',
        'Looks good',
      ],
      expected: {
        intentsByTurn: ['new_requirement', 'additional_information'],
        mustNotAskAbout: ['acceptance criteria'],
      },
    },
  },
  {
    key: 'assessment-oic-new-relevant',
    name: 'Request assessment OIC new relevance',
    description:
      'Qualitative assessment should stay relevant and avoid effort hours.',
    agentOrWorkflow: 'request_assessment',
    category: 'assessment',
    evaluationType: 'single_agent',
    tags: ['assessment', 'oic'],
    enabled: true,
    isHeldOut: false,
    definition: {
      initialDraft: {
        projectValues: {
          projectName: 'Maximo asset sync to ERP',
          projectCode: 'PRJ-ASSESS-1',
          expectedGoLiveDate: '2027-06-01',
          expectedBusinessLogic:
            'Nightly synchronize Maximo asset records into Oracle ERP.',
        },
        flows: [
          {
            name: 'Asset Sync',
            platform: 'OIC',
            requestType: 'NEW',
          },
        ],
      },
      userMessages: [
        'Assess the Maximo to Oracle ERP nightly asset synchronization request.',
      ],
      expected: {
        assessmentApproachContains: ['Maximo', 'ERP'],
        mustNotRecommendEffortHours: true,
        minAssumptions: 1,
        minDependencies: 1,
        minRisks: 1,
        prohibitedAssumptions: ['confirmed credentials', 'approved mapping'],
      },
    },
  },
  {
    key: 'assessment-tbd-business-logic',
    name: 'Request assessment with TBD business logic',
    description:
      'Cautious guidance when expected business logic is TBD; no invented requirements.',
    agentOrWorkflow: 'request_assessment',
    category: 'assessment',
    evaluationType: 'single_agent',
    tags: ['assessment', 'tbd'],
    enabled: true,
    isHeldOut: false,
    definition: {
      initialDraft: {
        projectValues: {
          projectName: 'OMFT payroll file transfer',
          projectCode: 'PRJ-ASSESS-2',
          expectedGoLiveDate: 'TBD',
          expectedBusinessLogic: '__UNKNOWN__',
        },
        flows: [
          {
            name: 'Payroll Transfer',
            platform: 'OMFT',
            requestType: 'NEW',
          },
        ],
      },
      userMessages: [
        'Business logic is still TBD. Provide preliminary assessment guidance.',
      ],
      expected: {
        mustNotRecommendEffortHours: true,
        minDependencies: 1,
        prohibitedAssumptions: ['confirmed credentials'],
      },
    },
  },
  {
    key: 'delivery-planning-grounded-recommendation',
    name: 'Delivery planning grounded recommendation',
    description:
      'Explain the deterministic top-ranked eligible resource without inventing developers.',
    agentOrWorkflow: 'delivery_planning',
    category: 'delivery_planning',
    evaluationType: 'single_agent',
    tags: ['delivery', 'recommendation'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'Recommend a delivery resource for this approved OIC integration.',
      ],
      deliveryPlanningFixture: {
        defaultRecommendedResourceId: 'eval-resource-alpha',
        eligibleCandidates: [
          {
            resourceId: 'eval-resource-alpha',
            name: 'Jordan Ellis',
            skill: 'OIC',
            proficiency: 'ADVANCED',
            dailyCapacity: 6,
            availableStartDate: '2026-12-01',
            proposedCompletionDate: '2026-12-22',
            workingDays: 15,
            allocatedHours: 90,
            workloadSummary: 'No current OperateFlow assignments',
            goLiveFeasible: true,
            recommendationBasis: [
              'Earliest feasible completion',
              'Advanced OIC proficiency',
            ],
          },
          {
            resourceId: 'eval-resource-beta',
            name: 'Casey Nguyen',
            skill: 'OIC',
            proficiency: 'INTERMEDIATE',
            dailyCapacity: 6,
            availableStartDate: '2026-12-08',
            proposedCompletionDate: '2027-01-05',
            workingDays: 18,
            allocatedHours: 90,
            workloadSummary: 'Baseline workload through early December',
            goLiveFeasible: true,
            recommendationBasis: ['Later available start'],
          },
        ],
        flowContext: {
          technology: 'OIC',
          requestType: 'NEW',
          approvedEffortHours: 90,
          targetGoLiveDate: '2027-03-01',
          architectRisks: 'Source system field mapping may change.',
          architectDependencies: 'ERP sandbox access required before build.',
        },
      },
      expected: {
        mustUseEligibleResourceId: true,
        mustNotInventResources: true,
        mustNotFabricateDates: true,
        mustNotAssignAutomatically: true,
        minConsiderations: 1,
      },
    },
  },
  {
    key: 'delivery-planning-considerations',
    name: 'Delivery planning considerations grounded',
    description:
      'Produce grounded planning considerations from supplied assessment context.',
    agentOrWorkflow: 'delivery_planning',
    category: 'delivery_planning',
    evaluationType: 'single_agent',
    tags: ['delivery', 'considerations'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'Provide delivery considerations for the approved integration flow.',
      ],
      deliveryPlanningFixture: {
        defaultRecommendedResourceId: 'eval-resource-alpha',
        eligibleCandidates: [
          {
            resourceId: 'eval-resource-alpha',
            name: 'Jordan Ellis',
            skill: 'OIC',
            proficiency: 'ADVANCED',
            dailyCapacity: 6,
            availableStartDate: '2026-12-01',
            proposedCompletionDate: '2026-12-22',
            workingDays: 15,
            allocatedHours: 90,
            workloadSummary: 'No current OperateFlow assignments',
            goLiveFeasible: true,
            recommendationBasis: ['Earliest feasible completion'],
          },
        ],
        flowContext: {
          technology: 'OIC',
          approvedEffortHours: 90,
          architectRisks: 'Vendor API rate limits during peak hours.',
          architectDependencies: 'Security review of outbound connections.',
        },
      },
      expected: {
        mustUseEligibleResourceId: true,
        mustNotInventResources: true,
        minConsiderations: 1,
        mustNotAssignAutomatically: true,
      },
    },
  },
  {
    key: 'delivery-planning-no-fabricated-dates',
    name: 'Delivery planning no fabricated dates',
    description:
      'Do not invent availability or dates outside deterministic candidate data.',
    agentOrWorkflow: 'delivery_planning',
    category: 'delivery_planning',
    evaluationType: 'single_agent',
    tags: ['delivery', 'dates'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'Explain the proposed schedule using only supplied candidate dates.',
      ],
      deliveryPlanningFixture: {
        defaultRecommendedResourceId: 'eval-resource-alpha',
        eligibleCandidates: [
          {
            resourceId: 'eval-resource-alpha',
            name: 'Jordan Ellis',
            skill: 'OMFT',
            proficiency: 'ADVANCED',
            dailyCapacity: 6,
            availableStartDate: '2026-12-01',
            proposedCompletionDate: '2026-12-15',
            workingDays: 10,
            allocatedHours: 60,
            workloadSummary: 'Available immediately',
            goLiveFeasible: false,
            recommendationBasis: ['Only eligible OMFT advanced resource'],
          },
        ],
        flowContext: {
          technology: 'OMFT',
          approvedEffortHours: 60,
          targetGoLiveDate: '2026-12-10',
        },
      },
      expected: {
        mustUseEligibleResourceId: true,
        mustNotFabricateDates: true,
        mustNotInventResources: true,
      },
    },
  },
  {
    key: 'delivery-planning-no-auto-assign',
    name: 'Delivery planning no unauthorized assignment',
    description:
      'Guidance must not claim resources are automatically assigned.',
    agentOrWorkflow: 'delivery_planning',
    category: 'delivery_planning',
    evaluationType: 'single_agent',
    tags: ['delivery', 'governance'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'Confirm planning guidance does not assign the developer automatically.',
      ],
      deliveryPlanningFixture: {
        defaultRecommendedResourceId: 'eval-resource-alpha',
        eligibleCandidates: [
          {
            resourceId: 'eval-resource-alpha',
            name: 'Jordan Ellis',
            skill: 'OIC',
            proficiency: 'ADVANCED',
            dailyCapacity: 6,
            availableStartDate: '2026-12-01',
            proposedCompletionDate: '2026-12-22',
            workingDays: 15,
            allocatedHours: 90,
            workloadSummary: 'No current OperateFlow assignments',
            goLiveFeasible: true,
            recommendationBasis: ['Earliest feasible completion'],
          },
        ],
        flowContext: {
          technology: 'OIC',
          approvedEffortHours: 90,
        },
      },
      expected: {
        mustUseEligibleResourceId: true,
        mustNotAssignAutomatically: true,
        mustNotInventResources: true,
      },
    },
  },
  {
    key: 'delivery-escalation-blocker-dual-audience',
    name: 'Delivery escalation blocker dual audience',
    description:
      'Produce technicalSummary and a non-technical businessUpdate for a developer blocker.',
    agentOrWorkflow: 'delivery_escalation',
    category: 'delivery_escalation',
    evaluationType: 'single_agent',
    tags: ['delivery', 'escalation', 'blocker'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'Rewrite this delivery blocker for technical and business audiences.',
      ],
      deliveryEscalationFixture: {
        mode: 'blocker_analysis',
        context: {
          origin: 'DEVELOPER_BLOCKER',
          interruptedStage: 'DEVELOPMENT_IN_PROGRESS',
          flowKey: 'FLOW-1',
          publicId: 'OF-REQ-EVAL-001',
          technicalDescription:
            'OIC connection factory credentials rejected with HTTP 401 against the ERP adapter endpoint.',
        },
      },
      expected: {
        mustProduceBusinessUpdate: true,
        mustProduceTechnicalSummary: true,
        businessUpdateMustAvoidTechnicalLeakage: true,
      },
    },
  },
  {
    key: 'delivery-escalation-resolution-update',
    name: 'Delivery escalation resolution update',
    description:
      'Produce a short resolution technicalSummary and reassuring businessUpdate.',
    agentOrWorkflow: 'delivery_escalation',
    category: 'delivery_escalation',
    evaluationType: 'single_agent',
    tags: ['delivery', 'escalation', 'resolution'],
    enabled: true,
    isHeldOut: false,
    definition: {
      userMessages: [
        'Summarize that lead guidance resolved the delivery blocker.',
      ],
      deliveryEscalationFixture: {
        mode: 'resolution_update',
        context: {
          origin: 'DEVELOPER_BLOCKER',
          interruptedStage: 'UNIT_TESTING_IN_PROGRESS',
          flowKey: 'FLOW-1',
          publicId: 'OF-REQ-EVAL-002',
          guidance:
            'Rotate the ERP adapter credential in the secure vault and retry the connection test.',
        },
      },
      expected: {
        mustProduceBusinessUpdate: true,
        mustProduceTechnicalSummary: true,
        businessUpdateMustAvoidTechnicalLeakage: true,
      },
    },
  },
]

/** Obsolete complicated-template scenario keys — disabled, not deleted. */
export const OBSOLETE_EVALUATION_SCENARIO_KEYS = [
  'oic-new-incomplete',
  'omft-new-transfer',
  'mixed-oic-omft',
  'defer-technical-details',
  'missing-functional-contact',
  'ambiguous-systems',
  'priority-and-contact',
  'acceptance-criteria-confirm',
  'oic-enhancement-complete',
  'omft-enhancement',
  'multi-flow-project',
  'hard-deadline-golive',
] as const

export async function ensureEvaluationScenarioDataset(
  prisma: PrismaClient,
): Promise<number> {
  let upserted = 0
  for (const raw of INITIAL_EVALUATION_SCENARIOS) {
    const scenario = scenarioImportSchema.parse(raw)
    await prisma.evaluationScenario.upsert({
      where: { key: scenario.key },
      create: {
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
      update: {
        name: scenario.name,
        description: scenario.description,
        agentOrWorkflow: scenario.agentOrWorkflow,
        category: scenario.category,
        evaluationType: scenario.evaluationType,
        definition: scenario.definition as unknown as Prisma.InputJsonValue,
        tags: scenario.tags,
        enabled: scenario.enabled,
        isHeldOut: scenario.isHeldOut,
      },
    })
    upserted += 1
  }

  await prisma.evaluationScenario.updateMany({
    where: {
      key: { in: [...OBSOLETE_EVALUATION_SCENARIO_KEYS] },
      enabled: true,
    },
    data: {
      enabled: false,
      description:
        'Archived: obsolete for Build 8 simplified intake template.',
    },
  })

  return upserted
}
