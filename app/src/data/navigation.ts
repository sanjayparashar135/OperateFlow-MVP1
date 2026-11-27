import type { LucideIcon } from 'lucide-react'
import {
  ClipboardList,
  LayoutDashboard,
  MessageSquarePlus,
  Ruler,
  Settings,
  Activity,
} from 'lucide-react'

/** Stable module ids for future RBAC mapping. */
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
  /** When false, page shows an explicit not-yet-implemented state. */
  available: boolean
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
  },
  {
    id: 'intake',
    path: '/intake',
    label: 'Intelligent Intake',
    title: 'Intelligent Intake',
    description:
      'Guided intake for OIC and OMFT integration projects with human confirmation.',
    icon: MessageSquarePlus,
    available: false,
  },
  {
    id: 'requests',
    path: '/requests',
    label: 'Requests',
    title: 'Requests',
    description:
      'Browse project-level delivery requests and linked integration flows.',
    icon: ClipboardList,
    available: false,
  },
  {
    id: 'architect',
    path: '/architect',
    label: 'Architect Workbench',
    title: 'Architect Workbench',
    description:
      'Flow-level assessment and estimation with architect-owned decisions.',
    icon: Ruler,
    available: false,
  },
  {
    id: 'observability',
    path: '/observability',
    label: 'Observability',
    title: 'Observability',
    description:
      'Inspect application and AI execution traces, latency, and cost signals.',
    icon: Activity,
    available: false,
  },
  {
    id: 'administration',
    path: '/administration',
    label: 'Administration',
    title: 'Administration',
    description:
      'Configure templates, integrations, and workspace settings.',
    icon: Settings,
    available: false,
  },
]

export function getNavItemByPath(pathname: string): NavItem {
  const exact = NAV_ITEMS.find((item) => item.path === pathname)
  if (exact) {
    return exact
  }

  return NAV_ITEMS[0]!
}
