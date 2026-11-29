export const AGENT_IDS = {
  INTENT_CLASSIFICATION: 'intent_classification',
  INTELLIGENT_INTAKE: 'intelligent_intake',
  ESTIMATION_ANALYSIS: 'estimation_analysis',
} as const

export type AgentId = (typeof AGENT_IDS)[keyof typeof AGENT_IDS]

export const AGENT_LABELS: Record<AgentId, string> = {
  intent_classification: 'IntentClassificationAgent',
  intelligent_intake: 'IntelligentIntakeAgent',
  estimation_analysis: 'EstimationAnalysisAgent',
}
