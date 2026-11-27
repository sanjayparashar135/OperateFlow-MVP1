import type { LucideIcon } from 'lucide-react'
import {
  ClipboardList,
  LayoutDashboard,
  MessageSquarePlus,
  Ruler,
  Settings,
  Activity,
} from 'lucide-react'
import type { Permissions } from '../lib/api'

export type NavModuleId =
  | 'dashboard'
  | 'intake'
  | 'requests'
  | 'architect'
  | 'observability'
  | 'administration'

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
    visible: () => true,
  },
  {
    id: 'intake',
    path: '/intake',
    label: 'Intelligent Intake',
    title: 'Intelligent Intake',
    description:
      'Guided intake for OIC and OMFT integration projects with human confirmation.',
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
      ),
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
    id: 'observability',
    path: '/observability',
    label: 'Observability',
    title: 'Observability',
    description:
      'Inspect application and AI execution traces, latency, and cost signals.',
    icon: Activity,
    available: true,
    visible: (permissions) =>
      Boolean(permissions?.canAccessObservability),
  },
  {
    id: 'administration',
    path: '/administration',
    label: 'Administration',
    title: 'Administration',
    description:
      'Configure users, roles, and intake template settings.',
    icon: Settings,
    available: true,
    visible: (permissions) =>
      Boolean(
        permissions?.canManageUsers || permissions?.canConfigureTemplates,
      ),
  },
]

export function getNavItemByPath(pathname: string): NavItem {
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
  return NAV_ITEMS[0]!
}

export function visibleNavItems(permissions: Permissions | null): NavItem[] {
  return NAV_ITEMS.filter((item) => item.visible(permissions))
}
