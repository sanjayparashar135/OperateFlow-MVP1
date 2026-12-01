import { apiRequest } from './api'

/** Shared delivery planning API types aligned to Build 11 backend. */

export type SkillProficiency = 'INTERMEDIATE' | 'ADVANCED'
export type DeliveryPlanStatus = 'UNPLANNED' | 'ASSIGNED' | 'COMPLETED'

export type FlowExecutionStage =
  | 'ASSIGNED_FOR_DELIVERY'
  | 'DEVELOPMENT_IN_PROGRESS'
  | 'UNIT_TESTING_IN_PROGRESS'
  | 'DEVELOPMENT_COMPLETE'
  | 'READY_FOR_SIT'
  | 'SIT_IN_PROGRESS'
  | 'SIT_COMPLETE'
  | 'UAT_IN_PROGRESS'
  | 'UAT_COMPLETE'
  | 'PRODUCTION_DEPLOYED'
  | 'DELIVERY_COMPLETE'

export type DeveloperExecutionAction =
  | 'START_DEVELOPMENT'
  | 'START_UNIT_TESTING'
  | 'RETURN_TO_DEVELOPMENT'
  | 'COMPLETE_DEVELOPMENT'
  | 'REPORT_BLOCKER'

export type OpsExecutionAction =
  | 'START_SIT'
  | 'COMPLETE_SIT'
  | 'START_UAT'
  | 'COMPLETE_UAT'
  | 'CONFIRM_PRODUCTION'
  | 'COMPLETE_DELIVERY'
  | 'REQUEST_ASSISTANCE'
export type AiGenerationStatus =
  | 'NOT_GENERATED'
  | 'GENERATING'
  | 'GENERATED'
  | 'FAILED'
  | 'STALE'

export interface PlanningQueueFlow {
  id: string
  flowKey: string
  name: string
  platform: string
  requestType: string
  jiraIssueKey?: string | null
  approvedEffortHours: number | null
  deliveryPlanStatus: DeliveryPlanStatus | string
}

export interface PlanningQueueRequest {
  id: string
  publicId: string
  status: string
  approvedAt: string | null
  approvedEstimationVersion: number | null
  approvedTotalHours: number | null
  projectName: string | null
  projectCode: string | null
  expectedGoLiveDate: string | null
  requester: { id: string; name: string; email: string }
  unplannedFlowCount: number
  totalFlowCount: number
  flows: PlanningQueueFlow[]
}

export interface DeliveryDashboardUpcoming {
  planId: string
  publicId: string
  flowKey: string
  flowName: string
  technology: string
  resourceName: string | null
  plannedStartDate: string | null
  plannedCompletionDate: string | null
}

export interface DeliveryDashboardResource {
  id: string
  displayName: string
  skills: Array<{ technology: string; proficiency: SkillProficiency }>
  dailyCapacityHours: number
  nextAvailableDate: string | null
}

export interface DeliveryDashboard {
  readyForPlanningCount: number
  assignedForDeliveryCount: number
  availableResourceCount: number
  upcomingPlannedDeliveries: DeliveryDashboardUpcoming[]
  readyForDeliveryPlanning: PlanningQueueRequest[]
  availableResources: DeliveryDashboardResource[]
  counts: {
    readyForDeliveryPlanning: number
    assignedForDelivery: number
    availableResources: number
    upcomingPlannedDeliveries: number
  }
  defaultDailyCapacityHours?: number
}

export interface ResourceCandidate {
  resourceId: string
  name: string
  skill: string
  proficiency: SkillProficiency
  dailyCapacity: number
  availableStartDate: string
  proposedCompletionDate: string
  workingDays: number
  allocatedHours: number
  workloadSummary: string
  goLiveFeasible: boolean
  recommendationBasis: string[]
}

export interface PlanningRecommendation {
  id: string
  aiGenerationStatus: AiGenerationStatus | string
  aiGenerationError: string | null
  recommendedResourceId: string | null
  recommendationExplanation: string | null
  considerations: unknown
  risksOrDependencies: unknown
  promptVersion: string | null
  model: string | null
  generatedAt: string | null
  candidateContextHash: string
}

export interface PlanningContext {
  request: {
    id: string
    publicId: string
    status: string
    approvedEstimationVersion: number | null
    approvedTotalHours: number | null
    approvedAt: string | null
    projectName: string | null
    projectCode: string | null
    expectedGoLiveDate: string | null
    expectedBusinessLogic: string | null
    requester: { id: string; name: string; email: string }
    flows: Array<{
      id: string
      flowKey: string
      name: string
      platform: string
      deliveryPlanStatus: string
      assignedResourceId: string | null
    }>
  }
  flow: {
    id: string
    flowKey: string
    name: string
    technology: string
    requestType: string
    approvedEffortHours: number
    approvedEstimationVersion: number
    deliveryPlan: {
      id: string
      status: string
      resourceId: string | null
    } | null
  }
  architectAssessment: {
    solutionApproach: string | null
    assumptions: string | null
    dependencies: string | null
    risksConstraints: string | null
  } | null
  candidates: ResourceCandidate[]
  recommendation: PlanningRecommendation | null
  selection: {
    selectedResourceId: string | null
    recommendedResourceId: string | null
    requiresJustification: boolean
    isAssigned: boolean
  }
}

export interface PlanningPreview {
  resourceId: string
  resourceName: string
  proficiency: SkillProficiency
  dailyCapacityHours: number
  plannedStartDate: string
  plannedCompletionDate: string
  workingDays: number
  allocatedHours: number
  goLiveFeasible: boolean
  targetGoLiveDate: string | null
  approvedEffortHours: number
}

export interface DeliveryResourceAssignment {
  id: string
  title: string
  startDate: string
  endDate: string
  requestId: string | null
  publicId: string | null
  flowId: string | null
  flowKey: string | null
  flowName: string | null
}

export interface DeliveryResourceSummary {
  id: string
  userId: string
  displayName: string
  isActive: boolean
  dailyCapacityHours: number
  demoKey?: string | null
  skills: Array<{ technology: string; proficiency: SkillProficiency }>
  unavailability: Array<{
    id: string
    startDate: string
    endDate: string
    reason: string
    isDemoBaseline: boolean
  }>
  availableNow: boolean
  nextAvailableDate: string | null
  currentAssignments: DeliveryResourceAssignment[]
  user?: {
    id: string
    email: string
    name: string
    role?: string
  }
}

export interface ScheduleBar {
  id: string
  kind:
    | 'BASELINE_WORKLOAD'
    | 'DELIVERY_ASSIGNMENT'
    | 'PLANNED_LEAVE'
    | 'UNAVAILABILITY'
    | 'AVAILABLE'
  title: string
  startDate: string
  endDate: string
  isBaseline: boolean
  isDemoResetEligible: boolean
  technology: string | null
  requestId: string | null
  flowId: string | null
  allocatedHours: number | null
}

export interface ScheduleResourceRow {
  id: string
  displayName: string
  dailyCapacityHours: number
  skills: Array<{ technology: string; proficiency: SkillProficiency }>
  user?: { id: string; email: string; name: string }
  bars: ScheduleBar[]
  availabilityGaps: Array<{ startDate: string; endDate: string }>
}

export interface DeliverySchedule {
  from: string
  to: string
  workingDays: string[]
  resources: ScheduleResourceRow[]
}

export interface AssignmentListItem {
  planId: string
  requestId: string
  flowId: string
  title: string
  projectTitle?: string | null
  flowName?: string | null
  platform: string
  requestType?: string | null
  publicId: string
  approvedEffortHours?: number | null
  plannedStartDate: string | null
  plannedCompletionDate: string | null
  status?: string | null
  resourceName?: string | null
  resourceUserId?: string | null
  snowNumber?: string | null
  jiraKey?: string | null
  targetGoLiveDate?: string | null
  executionStage?: FlowExecutionStage | string | null
  isBlocked?: boolean
  cycleId?: string | null
  cycleVersion?: number | null
  allowedActions?: string[]
  activeEscalation?: { id: string; status: string } | null
}

export interface ExecutionDetail {
  cycleId: string
  version: number
  stage: FlowExecutionStage | string
  status: string
  isBlocked: boolean
  interruptedStage?: FlowExecutionStage | string | null
  handedOverAt?: string | null
  developmentCompletedAt?: string | null
  productionDeployedAt?: string | null
  deliveryCompletedAt?: string | null
  operationsOwner?: { id: string; name: string; email: string } | null
  allowedDeveloperActions: string[]
  allowedOpsActions: string[]
  expectedDeveloperPrimaryAction?: string | null
  expectedDeveloperSecondaryActions?: string[]
  expectedOpsPrimaryAction?: string | null
  blockedActionReason?: string | null
  plan: {
    planId: string
    status: string
    approvedEffortHours: number
    plannedStartDate: string | null
    plannedCompletionDate: string | null
    targetGoLiveDate: string | null
  }
  flow: {
    id: string
    flowKey: string
    name: string
    platform: string
    requestType: string
    values?: Record<string, unknown>
    jiraRecord?: { id?: string; issueKey: string; status: string } | null
    assessment?: {
      status: string
      solutionApproach?: string | null
      assumptions?: unknown
      risks?: unknown
      dependencies?: unknown
    } | null
  }
  request: {
    id: string
    publicId: string
    status: string
    projectTitle: string | null
    serviceNow?: {
      id?: string | null
      number?: string | null
      snowNumber?: string | null
      status?: string | null
    } | null
  }
  resource?: {
    id: string
    displayName: string
    userId: string
  } | null
  activeEscalation?: Record<string, unknown> | null
}

export interface OpsWorkItem {
  cycleId: string
  version: number
  stage: string
  isBlocked: boolean
  planId: string
  requestId: string
  flowId: string
  publicId: string
  title: string
  projectTitle?: string | null
  flowName: string
  platform: string
  jiraKey?: string | null
  resourceName?: string | null
  allowedActions: string[]
  activeEscalation?: { id: string; status: string } | null
  handedOverAt?: string | null
}

export interface LeadEscalationItem {
  escalationId: string
  status: string
  origin: string
  interruptedStage: string
  requestId: string
  publicId: string
  title: string
  flowId: string
  flowName: string
  platform: string
  reporter: { id: string; name: string; email: string }
  assignedDeveloper?: { id: string; name: string; email: string } | null
  cycleId: string
  stage: string
  isBlocked: boolean
  updatedAt: string
}

export interface ResourceAllocationsResetPreview {
  environment: {
    nodeEnv: string
    authMode: string
    host: string
    dbName: string
  }
  confirmationPhrase: string
  counts: {
    allocationsAffected: number
    requestsAffected: number
    resourcesBecomingAvailable: number
  }
  resourcesBecomingAvailable: string[]
  requests: Array<{
    requestId: string | null
    publicId?: string
    allocationTitle: string
    resourceName: string
    startDate: string
    endDate: string
  }>
  willClear: string[]
  willPreserve: string[]
}

export function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

export function fetchDeliveryDashboard() {
  return apiRequest<{ dashboard: DeliveryDashboard }>(
    '/api/v1/delivery/dashboard',
  )
}

export function fetchPlanningQueue() {
  return apiRequest<{ items: PlanningQueueRequest[] }>(
    '/api/v1/delivery/planning-queue',
  )
}

export function fetchPlanningContext(flowId: string) {
  return apiRequest<{ planning: PlanningContext }>(
    `/api/v1/delivery/flows/${flowId}/planning`,
  )
}

export function generatePlanningAi(
  flowId: string,
  body: { forceRegenerate?: boolean } = {},
) {
  return apiRequest<{
    generation: {
      skipped?: boolean
      reason?: string
      status?: string
    }
    planning: PlanningContext
  }>(`/api/v1/delivery/flows/${flowId}/planning/ai`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function previewPlanningSchedule(
  flowId: string,
  body: { resourceId: string; plannedStartDate?: string | null },
) {
  return apiRequest<{ preview: PlanningPreview }>(
    `/api/v1/delivery/flows/${flowId}/planning/preview`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

export function confirmDeliveryAssignment(
  flowId: string,
  body: {
    resourceId: string
    plannedStartDate: string
    planningJustification?: string
    estimationVersion: number
  },
) {
  return apiRequest<{ assignment: unknown }>(
    `/api/v1/delivery/flows/${flowId}/assign`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

export function fetchDeliverySchedule(params: {
  from: string
  to: string
  technology?: string
  resourceId?: string
}) {
  const query = new URLSearchParams({
    from: params.from,
    to: params.to,
  })
  if (params.technology) query.set('technology', params.technology)
  if (params.resourceId) query.set('resourceId', params.resourceId)
  return apiRequest<{ schedule: DeliverySchedule }>(
    `/api/v1/delivery/schedule?${query.toString()}`,
  )
}

export function fetchResources(q = '') {
  const query = new URLSearchParams()
  if (q.trim()) query.set('q', q.trim())
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return apiRequest<{ resources: DeliveryResourceSummary[] }>(
    `/api/v1/resources${suffix}`,
  )
}

export function fetchResource(id: string) {
  return apiRequest<{ resource: DeliveryResourceSummary }>(
    `/api/v1/resources/${id}`,
  )
}

export function updateResource(
  id: string,
  body: {
    dailyCapacityHours?: number
    isActive?: boolean
    skills?: Array<{ technology: 'OIC' | 'OMFT'; proficiency: SkillProficiency }>
    unavailability?: Array<{
      startDate: string
      endDate: string
      reason: string
    }>
  },
) {
  return apiRequest<{ resource: DeliveryResourceSummary }>(
    `/api/v1/resources/${id}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    },
  )
}

export function fetchMyAssignments() {
  return apiRequest<{ items: AssignmentListItem[] }>(
    '/api/v1/delivery/my-assignments',
  )
}

export function fetchLeadWork() {
  return apiRequest<{ items: AssignmentListItem[] }>(
    '/api/v1/delivery/lead-work',
  )
}

export function fetchOpsWork() {
  return apiRequest<{ items: OpsWorkItem[] }>('/api/v1/delivery/ops-work')
}

export function fetchLeadEscalations() {
  return apiRequest<{ items: LeadEscalationItem[] }>(
    '/api/v1/delivery/lead-escalations',
  )
}

export function fetchExecutionDetail(cycleId: string) {
  return apiRequest<{ execution: ExecutionDetail }>(
    `/api/v1/delivery/execution/${cycleId}`,
  )
}

export function fetchEscalation(escalationId: string) {
  return apiRequest<{ escalation: Record<string, unknown> }>(
    `/api/v1/delivery/escalations/${escalationId}`,
  )
}

function postExecutionAction(
  cycleId: string,
  action: string,
  body: { expectedVersion: number; notes?: string },
) {
  return apiRequest<{ execution: unknown }>(
    `/api/v1/delivery/execution/${cycleId}/${action}`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  )
}

export function startDevelopment(cycleId: string, expectedVersion: number) {
  return postExecutionAction(cycleId, 'start-development', { expectedVersion })
}

export function startUnitTesting(cycleId: string, expectedVersion: number) {
  return postExecutionAction(cycleId, 'start-unit-testing', { expectedVersion })
}

export function returnToDevelopment(
  cycleId: string,
  expectedVersion: number,
  notes: string,
) {
  return postExecutionAction(cycleId, 'return-to-development', {
    expectedVersion,
    notes,
  })
}

export function completeDevelopment(
  cycleId: string,
  expectedVersion: number,
  notes?: string,
) {
  return postExecutionAction(cycleId, 'complete-development', {
    expectedVersion,
    notes,
  })
}

export function startSit(cycleId: string, expectedVersion: number) {
  return postExecutionAction(cycleId, 'start-sit', { expectedVersion })
}

export function completeSit(
  cycleId: string,
  expectedVersion: number,
  notes?: string,
) {
  return postExecutionAction(cycleId, 'complete-sit', {
    expectedVersion,
    notes,
  })
}

export function startUat(cycleId: string, expectedVersion: number) {
  return postExecutionAction(cycleId, 'start-uat', { expectedVersion })
}

export function completeUat(
  cycleId: string,
  expectedVersion: number,
  notes?: string,
) {
  return postExecutionAction(cycleId, 'complete-uat', {
    expectedVersion,
    notes,
  })
}

export function confirmProduction(
  cycleId: string,
  expectedVersion: number,
  notes?: string,
) {
  return postExecutionAction(cycleId, 'confirm-production', {
    expectedVersion,
    notes,
  })
}

export function completeDelivery(
  cycleId: string,
  expectedVersion: number,
  notes?: string,
) {
  return postExecutionAction(cycleId, 'complete-delivery', {
    expectedVersion,
    notes,
  })
}

export function reportBlocker(
  cycleId: string,
  technicalDescription: string,
) {
  return apiRequest<{ escalation: unknown }>(
    `/api/v1/delivery/execution/${cycleId}/report-blocker`,
    {
      method: 'POST',
      body: JSON.stringify({ technicalDescription }),
    },
  )
}

export function requestDeveloperAssistance(
  cycleId: string,
  technicalDescription: string,
) {
  return apiRequest<{ escalation: unknown }>(
    `/api/v1/delivery/execution/${cycleId}/request-assistance`,
    {
      method: 'POST',
      body: JSON.stringify({ technicalDescription }),
    },
  )
}

export function sendEscalationGuidance(
  escalationId: string,
  guidance: string,
) {
  return apiRequest<{ escalation: unknown }>(
    `/api/v1/delivery/escalations/${escalationId}/guidance`,
    {
      method: 'POST',
      body: JSON.stringify({ guidance }),
    },
  )
}

export function developerConfirmResolution(
  escalationId: string,
  notes?: string,
) {
  return apiRequest<{ escalation: unknown }>(
    `/api/v1/delivery/escalations/${escalationId}/developer-confirm`,
    {
      method: 'POST',
      body: JSON.stringify({ notes }),
    },
  )
}

export function developerStillBlocked(escalationId: string, notes: string) {
  return apiRequest<{ escalation: unknown }>(
    `/api/v1/delivery/escalations/${escalationId}/developer-still-blocked`,
    {
      method: 'POST',
      body: JSON.stringify({ notes }),
    },
  )
}

export function opsVerifyResolution(escalationId: string, notes?: string) {
  return apiRequest<{ escalation: unknown }>(
    `/api/v1/delivery/escalations/${escalationId}/ops-verify`,
    {
      method: 'POST',
      body: JSON.stringify({ notes }),
    },
  )
}

export function opsStillBlocked(escalationId: string, notes: string) {
  return apiRequest<{ escalation: unknown }>(
    `/api/v1/delivery/escalations/${escalationId}/ops-still-blocked`,
    {
      method: 'POST',
      body: JSON.stringify({ notes }),
    },
  )
}

export function fetchResourceAllocationsResetPreview() {
  return apiRequest<ResourceAllocationsResetPreview>(
    '/api/v1/admin/demo-data/resource-allocations/reset/preview',
  )
}

export function executeResourceAllocationsReset(confirmation: string) {
  return apiRequest<Record<string, unknown>>(
    '/api/v1/admin/demo-data/resource-allocations/reset',
    {
      method: 'POST',
      body: JSON.stringify({ confirmation }),
    },
  )
}

export function fetchDemoDeliveryResetPreview() {
  return apiRequest<ResourceAllocationsResetPreview>(
    '/api/v1/admin/demo-data/delivery/reset/preview',
  )
}

export function executeDemoDeliveryReset(confirmation: string) {
  return apiRequest<Record<string, unknown>>(
    '/api/v1/admin/demo-data/delivery/reset',
    {
      method: 'POST',
      body: JSON.stringify({ confirmation }),
    },
  )
}
