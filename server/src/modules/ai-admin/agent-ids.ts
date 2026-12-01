export const AGENT_IDS = {
  INTENT_CLASSIFICATION: 'intent_classification',
  INTELLIGENT_INTAKE: 'intelligent_intake',
  /** Legacy id — preserved for historical traces, prompts, and evaluations. */
  ESTIMATION_ANALYSIS: 'estimation_analysis',
  /** Active qualitative assessment agent (replaces EstimationAnalysisAgent at runtime). */
  REQUEST_ASSESSMENT: 'request_assessment',
  /** Qualitative delivery planning assistance (deterministic matching remains authoritative). */
  DELIVERY_PLANNING: 'delivery_planning',
  /** Technical/business rewrite for delivery escalations (never blocks human workflow). */
  DELIVERY_ESCALATION: 'delivery_escalation',
} as const

export type AgentId = (typeof AGENT_IDS)[keyof typeof AGENT_IDS]

export const AGENT_LABELS: Record<AgentId, string> = {
  intent_classification: 'IntentClassificationAgent',
  intelligent_intake: 'IntelligentIntakeAgent',
  estimation_analysis: 'EstimationAnalysisAgent',
  request_assessment: 'RequestAssessmentAgent',
  delivery_planning: 'DeliveryPlanningAgent',
  delivery_escalation: 'DeliveryEscalationAgent',
}

/** Agents that are active for new executions / admin bootstrap of new versions. */
export const ACTIVE_AGENT_IDS: AgentId[] = [
  AGENT_IDS.INTENT_CLASSIFICATION,
  AGENT_IDS.INTELLIGENT_INTAKE,
  AGENT_IDS.REQUEST_ASSESSMENT,
  AGENT_IDS.DELIVERY_PLANNING,
  AGENT_IDS.DELIVERY_ESCALATION,
]

/** All known agent ids including legacy estimation_analysis. */
export const ALL_AGENT_IDS: AgentId[] = [
  AGENT_IDS.INTENT_CLASSIFICATION,
  AGENT_IDS.INTELLIGENT_INTAKE,
  AGENT_IDS.ESTIMATION_ANALYSIS,
  AGENT_IDS.REQUEST_ASSESSMENT,
  AGENT_IDS.DELIVERY_PLANNING,
  AGENT_IDS.DELIVERY_ESCALATION,
]
