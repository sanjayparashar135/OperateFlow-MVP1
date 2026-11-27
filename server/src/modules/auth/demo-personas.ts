import type { UserRole } from '../../generated/prisma/client.js'

/**
 * Demo persona catalog (AUTH_MODE=demo only).
 *
 * Permission notes (documented for MVP1 demo):
 * - Requester: create/edit/read own intake drafts.
 * - Solution Architect / Project Manager: elevated delivery personas;
 *   private drafts remain owner-scoped in Build 2.
 * - Development Lead: Administration (users + templates) and Observability
 *   visibility so those modules can be demonstrated without a separate
 *   Administrator persona in the picker. Existing ADMINISTRATOR role and
 *   local password auth remain available outside Demo Mode.
 * - Developer: delivery-oriented persona for future workbench features;
 *   no draft ownership or admin rights in Build 2.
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
      'Review delivery context ahead of assessment and estimation work.',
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
      'Administer users and intake templates; inspect observability access.',
    canAccessObservability: true,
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
]

export function getDemoPersonaByKey(
  key: string,
): DemoPersonaDefinition | undefined {
  return DEMO_PERSONAS.find((persona) => persona.key === key)
}
