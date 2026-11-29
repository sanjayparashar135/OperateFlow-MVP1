import { scoreScenario } from '../src/modules/ai-admin/evaluation/scoring.js'

const result = scoreScenario({
  definition: {
    userMessages: ['x'],
    expected: {
      projectFields: {
        projectName: 'Employee Master Sync',
        businessPriority: 'High',
        functionalContact: 'Nina Alvarez',
      },
      flowCount: 1,
      flows: [
        {
          platform: 'OIC',
          requestType: 'NEW',
          fields: {
            providerSystems: 'Workday',
            consumerSystems: 'HCM',
          },
        },
      ],
    },
  },
  intents: ['new_requirement'],
  assistantMessages: ['ok'],
  followUpQuestions: [],
  actual: {
    projectValues: {
      projectName: 'Employee Master Sync',
      priority: 'High',
      functionalContact: 'Nina Alvarez',
    },
    flows: [
      {
        platform: 'OIC',
        requestType: 'NEW',
        values: { notes: 'Source: Workday. Target: HCM.' },
      },
    ],
    missingRequired: [],
    submissionReady: false,
    llmCallCount: 1,
    exchangeCount: 1,
  },
})

console.log(JSON.stringify(result, null, 2))
