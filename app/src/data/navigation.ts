import type { LucideIcon } from 'lucide-react'
import {
  Activity,
  Bug,
  ClipboardList,
  Database,
  FileStack,
  FlaskConical,
  HeartPulse,
  LayoutDashboard,
  MessageSquarePlus,
  MessagesSquare,
  Ruler,
  Settings2,
  Shield,
  Users,
} from 'lucide-react'
import type { Permissions } from '../lib/api'

export type NavModuleId =
  | 'dashboard'
  | 'intake'
  | 'requests'
  | 'architect'
  | 'admin'

export interface NavItem {
  id: NavModuleId
  path: string
  label: string
  title: string
  description: string
  icon: LucideIcon
  available: boolean
  visible: (permissions: Permissions | null) => boolean
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    path: '/dashboard',
    label: 'Dashboard',
    title: 'Dashboard',
    description:
      'Delivery overview and system status for OperateFlow coordination work.',
    icon: LayoutDashboard,
    available: true,
    visible: (permissions) => !permissions?.canAccessAdminWorkspace,
  },
  {
    id: 'intake',
    path: '/intake',
    label: 'Intelligent Intake',
    title: 'Intelligent Intake',
    description:
      'Guided conversational intake for integration delivery requests.',
    icon: MessageSquarePlus,
    available: true,
    visible: (permissions) => Boolean(permissions?.canCreateDraft),
  },
  {
    id: 'requests',
    path: '/requests',
    label: 'Requests',
    title: 'Requests',
    description:
      'Browse project-level delivery requests and linked integration flows.',
    icon: ClipboardList,
    available: true,
    visible: (permissions) =>
      Boolean(
        permissions?.canReadOwnDraft ||
          permissions?.canReadAllDrafts ||
          permissions?.canReadSubmitted,
      ) && !permissions?.canAccessAdminWorkspace,
  },
  {
    id: 'architect',
    path: '/architect',
    label: 'Architect Workbench',
    title: 'Architect Workbench',
    description:
      'Flow-level assessment and estimation with architect-owned decisions.',
    icon: Ruler,
    available: true,
    visible: (permissions) => Boolean(permissions?.canAssessRequests),
  },
  {
    id: 'admin',
    path: '/admin',
    label: 'AI Administration',
    title: 'AI Administration',
    description:
      'Observability, debugger, evaluations, prompts, and continuous improvement.',
    icon: Shield,
    available: true,
    // Administrators use the dedicated admin sidebar instead of a single link.
    visible: () => false,
  },
]

export interface AdminNavItem {
  path: string
  label: string
  title: string
  description: string
  icon: LucideIcon
}

export interface AdminNavSection {
  id: string
  label: string
  items: AdminNavItem[]
}

export const ADMIN_NAV_SECTIONS: AdminNavSection[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      {
        path: '/admin',
        label: 'Dashboard',
        title: 'Administrator Dashboard',
        description:
          'AI execution health, active configuration, and improvement signals.',
        icon: LayoutDashboard,
      },
    ],
  },
  {
    id: 'operations',
    label: 'AI Operations',
    items: [
      {
        path: '/admin/observability',
        label: 'Observability',
        title: 'Observability',
        description: 'Browse AI traces, latency, tokens, and estimated CAD cost.',
        icon: Activity,
      },
      {
        path: '/admin/debugger',
        label: 'AI Debugger',
        title: 'AI Debugger',
        description:
          'Inspect captured model requests, responses, validation, and persistence.',
        icon: Bug,
      },
      {
        path: '/admin/evaluations',
        label: 'AI Evaluations',
        title: 'AI Evaluations',
        description: 'Run and review isolated intake evaluation scenarios.',
        icon: FlaskConical,
      },
    ],
  },
  {
    id: 'improvement',
    label: 'AI Improvement',
    items: [
      {
        path: '/admin/feedback',
        label: 'Feedback & Improvement',
        title: 'Feedback & Improvement',
        description: 'Triage requester feedback and continuous improvement items.',
        icon: MessagesSquare,
      },
      {
        path: '/admin/prompts',
        label: 'Prompt Management',
        title: 'Prompt Management',
        description: 'Version, publish, and roll back agent system prompts.',
        icon: FileStack,
      },
      {
        path: '/admin/config',
        label: 'AI Configuration',
        title: 'AI Configuration',
        description: 'Manage model settings, reasoning effort, and token limits.',
        icon: Settings2,
      },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    items: [
      {
        path: '/admin/templates',
        label: 'Template Management',
        title: 'Template Management',
        description:
          'Review the five-area intake template and publish guidance updates.',
        icon: ClipboardList,
      },
      {
        path: '/admin/users',
        label: 'User Management',
        title: 'User Management',
        description: 'Create and activate local OperateFlow users.',
        icon: Users,
      },
      {
        path: '/admin/backend-data',
        label: 'Backend Data Management',
        title: 'Backend Data Management',
        description:
          'Inspect and safely manage local demo database records.',
        icon: Database,
      },
      {
        path: '/admin/health',
        label: 'System Health',
        title: 'System Health',
        description: 'Check API, database, and OpenAI configuration status.',
        icon: HeartPulse,
      },
    ],
  },
]

/** Flat admin nav for lookups (includes evaluation detail under Evaluations). */
export const ADMIN_NAV_ITEMS: AdminNavItem[] = ADMIN_NAV_SECTIONS.flatMap(
  (section) => section.items,
)

export function getAdminNavItemByPath(pathname: string): AdminNavItem {
  const exact = ADMIN_NAV_ITEMS.find((item) => item.path === pathname)
  if (exact) return exact
  if (pathname.startsWith('/admin/evaluations/')) {
    return ADMIN_NAV_ITEMS.find((item) => item.path === '/admin/evaluations')!
  }
  return ADMIN_NAV_ITEMS[0]!
}

export function getNavItemByPath(pathname: string): NavItem {
  if (pathname.startsWith('/admin')) {
    const admin = getAdminNavItemByPath(pathname)
    return {
      id: 'admin',
      path: admin.path,
      label: admin.label,
      title: admin.title,
      description: admin.description,
      icon: admin.icon,
      available: true,
      visible: () => true,
    }
  }
  const exact = NAV_ITEMS.find((item) => item.path === pathname)
  if (exact) return exact
  if (pathname.startsWith('/intake/')) {
    return NAV_ITEMS.find((item) => item.id === 'intake')!
  }
  if (pathname.startsWith('/requests/')) {
    return NAV_ITEMS.find((item) => item.id === 'requests')!
  }
  if (pathname.startsWith('/architect/')) {
    return NAV_ITEMS.find((item) => item.id === 'architect')!
  }
  return {
    id: 'dashboard',
    path: pathname,
    label: 'Workspace',
    title: 'Page not found',
    description: 'This path is not part of the OperateFlow workspace.',
    icon: LayoutDashboard,
    available: true,
    visible: () => true,
  }
}

export function visibleNavItems(permissions: Permissions | null): NavItem[] {
  return NAV_ITEMS.filter((item) => item.visible(permissions))
}

export function isAdminWorkspaceUser(
  permissions: Permissions | null | undefined,
): boolean {
  return Boolean(permissions?.canAccessAdminWorkspace)
}
