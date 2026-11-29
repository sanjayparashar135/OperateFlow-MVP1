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
    name: 'Alex Requester',
    role: 'REQUESTER',
    title: 'Requester',
    description:
      'Create and resume private OIC/OMFT intake drafts for integration projects.',
    canAccessObservability: false,
  },
  {
    key: 'solution-architect',
    email: 'architect@demo.operateflow.local',
    name: 'Sam Architect',
    role: 'SOLUTION_ARCHITECT',
    title: 'Solution Architect',
    description:
      'Assess submitted flows and finalize delivery estimates.',
    canAccessObservability: false,
  },
  {
    key: 'project-manager',
    email: 'pm@demo.operateflow.local',
    name: 'Jordan Manager',
    role: 'PROJECT_MANAGER',
    title: 'Project Manager',
    description:
      'Coordinate project delivery status across intake and architecture.',
    canAccessObservability: false,
  },
  {
    key: 'development-lead',
    email: 'lead@demo.operateflow.local',
    name: 'Casey Lead',
    role: 'DEVELOPMENT_LEAD',
    title: 'Development Lead',
    description:
      'Oversee delivery progress across submitted requests and estimation work.',
    canAccessObservability: false,
  },
  {
    key: 'developer',
    email: 'developer@demo.operateflow.local',
    name: 'Riley Developer',
    role: 'DEVELOPER',
    title: 'Developer',
    description:
      'Delivery engineer persona for upcoming workbench capabilities.',
    canAccessObservability: false,
  },
  {
    key: 'operateflow-administrator',
    email: 'admin@demo.operateflow.local',
    name: 'Morgan Admin',
    role: 'ADMINISTRATOR',
    title: 'OperateFlow Administrator',
    description:
      'Manage AI observability, evaluations, prompts, configuration, templates, and system health.',
    canAccessObservability: true,
  },
]

export function getDemoPersonaByKey(
  key: string,
): DemoPersonaDefinition | undefined {
  return DEMO_PERSONAS.find((persona) => persona.key === key)
}
