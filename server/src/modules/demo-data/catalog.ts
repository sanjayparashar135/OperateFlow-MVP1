export type DemoDataCategory =
  | 'business_transactions'
  | 'ai_operations'
  | 'configuration_administration'

export type DemoTableKey =
  | 'intakeRequest'
  | 'intakeFlow'
  | 'intakeConversation'
  | 'intakeMessage'
  | 'serviceNowStg'
  | 'jiraStg'
  | 'stagingComment'
  | 'flowAssessment'
  | 'estimationPackage'
  | 'flowEstimationSnapshot'
  | 'estimationDecision'
  | 'requestHistoryEvent'
  | 'deliveryResource'
  | 'deliveryResourceSkill'
  | 'resourceUnavailability'
  | 'resourceAllocation'
  | 'deliveryPlan'
  | 'deliveryPlanningRecommendation'
  | 'aiTrace'
  | 'aiSpan'
  | 'aiDebugCapture'
  | 'evaluationRun'
  | 'evaluationScenarioResult'
  | 'aiFeedbackItem'
  | 'intakeTemplate'
  | 'intakeTemplateField'
  | 'aiPromptVersion'
  | 'aiModelConfigVersion'
  | 'evaluationScenario'
  | 'user'
  | 'aiSystemSetting'
  | 'adminAuditEvent'
  | 'session'

export interface DemoTableDefinition {
  key: DemoTableKey
  friendlyName: string
  tableName: string
  category: DemoDataCategory
  categoryLabel: string
  canView: boolean
  canEdit: boolean
  canDelete: boolean
  protectedValues?: boolean
  editableFields?: string[]
  searchFields?: string[]
}

export const DEMO_TABLE_CATALOG: DemoTableDefinition[] = [
  {
    key: 'intakeRequest',
    friendlyName: 'Requests',
    tableName: 'IntakeRequest',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: true,
    canDelete: true,
    editableFields: ['projectValues', 'status', 'completenessPercent'],
    searchFields: ['publicId', 'id'],
  },
  {
    key: 'intakeFlow',
    friendlyName: 'Integration flows',
    tableName: 'IntakeFlow',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: true,
    canDelete: true,
    editableFields: ['name', 'values', 'assessmentStatus'],
    searchFields: ['flowKey', 'name', 'id'],
  },
  {
    key: 'intakeConversation',
    friendlyName: 'Intake conversations',
    tableName: 'IntakeConversation',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'requestId'],
  },
  {
    key: 'intakeMessage',
    friendlyName: 'Conversation messages',
    tableName: 'IntakeMessage',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'conversationId'],
  },
  {
    key: 'serviceNowStg',
    friendlyName: 'ServiceNow staging',
    tableName: 'SERVICENOW_STG_TBL',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: true,
    canDelete: false,
    editableFields: ['status', 'shortDescription', 'detailedDescription'],
    searchFields: ['snowNumber', 'id', 'projectName'],
  },
  {
    key: 'jiraStg',
    friendlyName: 'Jira staging',
    tableName: 'JIRA_STG_TBL',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: true,
    canDelete: false,
    editableFields: ['status', 'summary', 'requirementDescription'],
    searchFields: ['issueKey', 'id', 'summary'],
  },
  {
    key: 'stagingComment',
    friendlyName: 'Staging comments',
    tableName: 'StagingComment',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'requestId', 'body'],
  },
  {
    key: 'flowAssessment',
    friendlyName: 'Architect assessments',
    tableName: 'FlowAssessment',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: true,
    canDelete: true,
    editableFields: [
      'solutionApproach',
      'assessmentNotes',
      'assumptions',
      'dependencies',
      'risksConstraints',
    ],
    searchFields: ['id', 'requestId', 'flowId'],
  },
  {
    key: 'estimationPackage',
    friendlyName: 'Estimation packages',
    tableName: 'EstimationPackage',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'requestId'],
  },
  {
    key: 'flowEstimationSnapshot',
    friendlyName: 'Estimation snapshots',
    tableName: 'FlowEstimationSnapshot',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'flowId', 'requestId'],
  },
  {
    key: 'estimationDecision',
    friendlyName: 'Estimation decisions',
    tableName: 'EstimationDecision',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'requestId'],
  },
  {
    key: 'requestHistoryEvent',
    friendlyName: 'Request history',
    tableName: 'RequestHistoryEvent',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'requestId', 'eventType'],
  },
  {
    key: 'deliveryResource',
    friendlyName: 'Delivery resources',
    tableName: 'DeliveryResource',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: true,
    canDelete: false,
    editableFields: ['displayName', 'dailyCapacityHours', 'isActive'],
    searchFields: ['id', 'displayName', 'demoKey'],
  },
  {
    key: 'deliveryResourceSkill',
    friendlyName: 'Resource skills',
    tableName: 'DeliveryResourceSkill',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: false,
    searchFields: ['id', 'resourceId'],
  },
  {
    key: 'resourceUnavailability',
    friendlyName: 'Resource unavailability',
    tableName: 'ResourceUnavailability',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'resourceId', 'reason'],
  },
  {
    key: 'resourceAllocation',
    friendlyName: 'Resource allocations',
    tableName: 'ResourceAllocation',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'title', 'resourceId', 'requestId'],
  },
  {
    key: 'deliveryPlan',
    friendlyName: 'Delivery plans',
    tableName: 'DeliveryPlan',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'requestId', 'flowId'],
  },
  {
    key: 'deliveryPlanningRecommendation',
    friendlyName: 'Planning recommendations',
    tableName: 'DeliveryPlanningRecommendation',
    category: 'business_transactions',
    categoryLabel: 'Business Transactions',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'requestId', 'flowId'],
  },
  {
    key: 'aiTrace',
    friendlyName: 'Traces',
    tableName: 'AiTrace',
    category: 'ai_operations',
    categoryLabel: 'AI Operations',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'correlationId', 'workflowName'],
  },
  {
    key: 'aiSpan',
    friendlyName: 'Spans',
    tableName: 'AiSpan',
    category: 'ai_operations',
    categoryLabel: 'AI Operations',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'traceId', 'name'],
  },
  {
    key: 'aiDebugCapture',
    friendlyName: 'Debug captures',
    tableName: 'AiDebugCapture',
    category: 'ai_operations',
    categoryLabel: 'AI Operations',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'spanId'],
  },
  {
    key: 'evaluationRun',
    friendlyName: 'Evaluation runs',
    tableName: 'EvaluationRun',
    category: 'ai_operations',
    categoryLabel: 'AI Operations',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'status'],
  },
  {
    key: 'evaluationScenarioResult',
    friendlyName: 'Evaluation results',
    tableName: 'EvaluationScenarioResult',
    category: 'ai_operations',
    categoryLabel: 'AI Operations',
    canView: true,
    canEdit: false,
    canDelete: true,
    searchFields: ['id', 'runId', 'scenarioId'],
  },
  {
    key: 'aiFeedbackItem',
    friendlyName: 'Feedback items',
    tableName: 'AiFeedbackItem',
    category: 'ai_operations',
    categoryLabel: 'AI Operations',
    canView: true,
    canEdit: true,
    canDelete: true,
    editableFields: ['status', 'resolutionNotes', 'title', 'description'],
    searchFields: ['id', 'title', 'status'],
  },
  {
    key: 'intakeTemplate',
    friendlyName: 'Templates',
    tableName: 'IntakeTemplate',
    category: 'configuration_administration',
    categoryLabel: 'Configuration and Administration',
    canView: true,
    canEdit: false,
    canDelete: false,
    searchFields: ['id', 'key', 'name'],
  },
  {
    key: 'intakeTemplateField',
    friendlyName: 'Template versions / fields',
    tableName: 'IntakeTemplateField',
    category: 'configuration_administration',
    categoryLabel: 'Configuration and Administration',
    canView: true,
    canEdit: false,
    canDelete: false,
    searchFields: ['id', 'fieldKey', 'label'],
  },
  {
    key: 'aiPromptVersion',
    friendlyName: 'Prompts',
    tableName: 'AiPromptVersion',
    category: 'configuration_administration',
    categoryLabel: 'Configuration and Administration',
    canView: true,
    canEdit: false,
    canDelete: false,
    searchFields: ['id', 'agentId', 'version'],
  },
  {
    key: 'aiModelConfigVersion',
    friendlyName: 'Model configurations',
    tableName: 'AiModelConfigVersion',
    category: 'configuration_administration',
    categoryLabel: 'Configuration and Administration',
    canView: true,
    canEdit: false,
    canDelete: false,
    searchFields: ['id', 'agentId', 'version'],
  },
  {
    key: 'evaluationScenario',
    friendlyName: 'Evaluation scenario definitions',
    tableName: 'EvaluationScenario',
    category: 'configuration_administration',
    categoryLabel: 'Configuration and Administration',
    canView: true,
    canEdit: false,
    canDelete: false,
    searchFields: ['id', 'key', 'name'],
  },
  {
    key: 'user',
    friendlyName: 'Users',
    tableName: 'User',
    category: 'configuration_administration',
    categoryLabel: 'Configuration and Administration',
    canView: true,
    canEdit: false,
    canDelete: false,
    protectedValues: true,
    searchFields: ['id', 'email', 'name'],
  },
  {
    key: 'aiSystemSetting',
    friendlyName: 'Settings',
    tableName: 'AiSystemSetting',
    category: 'configuration_administration',
    categoryLabel: 'Configuration and Administration',
    canView: true,
    canEdit: false,
    canDelete: false,
    searchFields: ['id', 'key'],
  },
  {
    key: 'adminAuditEvent',
    friendlyName: 'Audit records',
    tableName: 'AdminAuditEvent',
    category: 'configuration_administration',
    categoryLabel: 'Configuration and Administration',
    canView: true,
    canEdit: false,
    canDelete: false,
    searchFields: ['id', 'action', 'targetType'],
  },
  {
    key: 'session',
    friendlyName: 'Sessions',
    tableName: 'Session',
    category: 'configuration_administration',
    categoryLabel: 'Configuration and Administration',
    canView: false,
    canEdit: false,
    canDelete: false,
    protectedValues: true,
    searchFields: ['id', 'userId'],
  },
]

export function getDemoTable(key: string): DemoTableDefinition | undefined {
  return DEMO_TABLE_CATALOG.find((table) => table.key === key)
}
