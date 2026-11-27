import type {
  FlowRequestType,
  IntegrationPlatform,
} from '../../generated/prisma/client.js'

export interface CreateServiceNowInput {
  requestId: string
  publicId: string
  shortDescription: string
  detailedDescription: string
  requesterName: string
  requesterEmail: string
  projectName: string
  businessPriority: string
}

export interface ServiceNowRecord {
  id: string
  snowNumber: string
  requestId: string
  shortDescription: string
  detailedDescription: string
  requesterName: string
  requesterEmail: string
  projectName: string
  businessPriority: string
  status: string
  createdAt: Date
  updatedAt: Date
}

export interface CreateJiraInput {
  requestId: string
  flowId: string
  serviceNowId: string
  summary: string
  requirementDescription: string
  platform: IntegrationPlatform
  requestType: FlowRequestType
  acceptanceCriteria: string
}

export interface JiraRecord {
  id: string
  issueKey: string
  requestId: string
  flowId: string
  serviceNowId: string
  summary: string
  requirementDescription: string
  platform: IntegrationPlatform
  requestType: FlowRequestType
  acceptanceCriteria: string
  status: string
  estimatedEffortHours: number | null
  estimationBreakdown: unknown
  assessmentId: string | null
  createdAt: Date
  updatedAt: Date
}

export interface UpdateJiraEstimationInput {
  status: string
  estimatedEffortHours: number
  estimationBreakdown: {
    discovery: number
    development: number
    sit: number
    uat: number
    production: number
  }
  assessmentId: string
}

/** Replaceable ServiceNow integration boundary. */
export interface ServiceNowIntegration {
  createRequest(input: CreateServiceNowInput): Promise<ServiceNowRecord>
}

/** Replaceable Jira integration boundary. */
export interface JiraIntegration {
  createIssue(input: CreateJiraInput): Promise<JiraRecord>
  updateEstimation(
    issueId: string,
    input: UpdateJiraEstimationInput,
  ): Promise<JiraRecord>
}
