import type { UserRole } from '../../generated/prisma/client.js'

/**
 * Demo persona catalog (AUTH_MODE=demo only).
 *
 * Permission notes (Build 7):
 * - Requester: create/edit/read own intake drafts.
 * - Solution Architect / Project Manager / Development Lead / Developer:
 *   delivery personas; private drafts remain owner-scoped.
 * - OperateFlow Administrator: Administration, Observability, AI Debugger,
 *   Evaluations, Feedback, Prompt/Config management, Template Management,
 *   and System Health. Separate from business delivery personas.
 * - Development Lead retains delivery visibility (submitted requests) but no
 *   longer holds Administration or Observability demo permissions.
 */
export interface DemoPersonaDefinition {
  key: string
  email: string
  name: string
  role: UserRole
  title: string
  description: string
  canAccessObservability: boolean
}

export const DEMO_PERSONAS: DemoPersonaDefinition[] = [
  {
    key: 'requester',
    email: 'requester@demo.operateflow.local',
    name: 'John Requester',
    role: 'REQUESTER',
    title: 'Requester',
    description: 'Describe business needs and submit requests.',
    canAccessObservability: false,
  },
  {
    key: 'solution-architect',
    email: 'architect@demo.operateflow.local',
    name: 'Sanjay Architect',
    role: 'SOLUTION_ARCHITECT',
    title: 'Solution Architect',
    description: 'Assess requirements and approve effort.',
    canAccessObservability: false,
  },
  {
    key: 'project-manager',
    email: 'pm@demo.operateflow.local',
    name: 'Blake Manager',
    role: 'PROJECT_MANAGER',
    title: 'Project Manager',
    description: 'Review requests and delivery readiness.',
    canAccessObservability: false,
  },
  {
    key: 'development-lead',
    email: 'lead@demo.operateflow.local',
    name: 'Sreekanth Lead',
    role: 'DEVELOPMENT_LEAD',
    title: 'Development Lead',
    description: 'Review approved integration work.',
    canAccessObservability: false,
  },
  {
    key: 'developer',
    email: 'developer@demo.operateflow.local',
    name: 'David Developer',
    role: 'DEVELOPER',
    title: 'Developer',
    description: 'Access integration requirements.',
    canAccessObservability: false,
  },
  {
    key: 'operations-lead',
    email: 'ops@demo.operateflow.local',
    name: 'William Ops',
    role: 'OPERATIONS_LEAD',
    title: 'Operations Lead',
    description: 'Coordinate SIT, UAT, and production handover.',
    canAccessObservability: false,
  },
  {
    key: 'operateflow-administrator',
    email: 'admin@demo.operateflow.local',
    name: 'OperateFlow Admin',
    role: 'ADMINISTRATOR',
    title: 'OperateFlow Administrator',
    description: 'Manage AI operations and configuration.',
    canAccessObservability: true,
  },
]

export function getDemoPersonaByKey(
  key: string,
): DemoPersonaDefinition | undefined {
  return DEMO_PERSONAS.find((persona) => persona.key === key)
}
