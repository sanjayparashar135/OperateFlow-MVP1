import { describe, expect, it } from 'vitest'
import {
  ADMIN_NAV_SECTIONS,
  NAV_ITEMS,
  isAdminWorkspaceUser,
  visibleNavItems,
} from './data/navigation'
import { getHomePath } from './lib/home-path'

const emptyPerms = {
  canCreateDraft: false,
  canEditOwnDraft: false,
  canReadOwnDraft: false,
  canReadAllDrafts: false,
  canSubmitOwnRequest: false,
  canReadSubmitted: false,
  canAssessRequests: false,
  canDecideOwnEstimate: false,
  canPlanDelivery: false,
  canExecuteDelivery: false,
  canHandleEscalations: false,
  canExecuteOperations: false,
  canManageUsers: false,
  canConfigureTemplates: false,
  canAccessObservability: false,
  canManageAiAdministration: false,
  canAccessAdminWorkspace: false,
}

describe('application shell navigation', () => {
  it('exposes the module destinations', () => {
    expect(NAV_ITEMS.map((item) => item.id)).toEqual([
      'dashboard',
      'intake',
      'requests',
      'architect',
      'delivery-planning',
      'resources',
      'delivery-schedule',
      'my-assignments',
      'delivery-work',
      'escalations',
      'operations-work',
      'admin',
    ])
  })

  it('marks implemented modules as available', () => {
    expect(NAV_ITEMS.find((item) => item.id === 'intake')?.available).toBe(true)
    expect(NAV_ITEMS.find((item) => item.id === 'requests')?.available).toBe(
      true,
    )
    expect(NAV_ITEMS.find((item) => item.id === 'architect')?.available).toBe(
      true,
    )
    expect(NAV_ITEMS.find((item) => item.id === 'admin')?.available).toBe(true)
  })

  it('keeps Architect Workbench gated to assessors', () => {
    const architect = NAV_ITEMS.find((item) => item.id === 'architect')!
    expect(
      architect.visible({
        ...emptyPerms,
        canReadSubmitted: true,
        canAssessRequests: true,
      }),
    ).toBe(true)
    expect(
      architect.visible({
        ...emptyPerms,
        canCreateDraft: true,
        canEditOwnDraft: true,
        canReadOwnDraft: true,
        canSubmitOwnRequest: true,
      }),
    ).toBe(false)
  })

  it('uses a dedicated admin sidebar instead of a nested AI Administration link', () => {
    const adminPerms = {
      ...emptyPerms,
      canAccessAdminWorkspace: true,
      canManageAiAdministration: true,
    }
    expect(isAdminWorkspaceUser(adminPerms)).toBe(true)
    expect(visibleNavItems(adminPerms).map((item) => item.id)).toEqual([])
    expect(getHomePath(adminPerms)).toBe('/admin')
    expect(ADMIN_NAV_SECTIONS.map((section) => section.id)).toEqual([
      'overview',
      'operations',
      'improvement',
      'administration',
    ])
    expect(
      ADMIN_NAV_SECTIONS.flatMap((section) =>
        section.items.map((item) => item.path),
      ),
    ).toEqual([
      '/admin',
      '/admin/observability',
      '/admin/debugger',
      '/admin/evaluations',
      '/admin/feedback',
      '/admin/prompts',
      '/admin/config',
      '/admin/templates',
      '/admin/users',
      '/admin/backend-data',
      '/admin/health',
    ])
  })

  it('keeps business personas on the delivery workspace', () => {
    const requester = {
      ...emptyPerms,
      canCreateDraft: true,
      canEditOwnDraft: true,
      canReadOwnDraft: true,
      canSubmitOwnRequest: true,
    }
    expect(getHomePath(requester)).toBe('/dashboard')
    expect(visibleNavItems(requester).map((item) => item.id)).toEqual([
      'dashboard',
      'intake',
      'requests',
    ])
  })

  it('exposes Project Manager delivery planning surfaces', () => {
    const pm = {
      ...emptyPerms,
      canReadSubmitted: true,
      canPlanDelivery: true,
    }
    expect(
      visibleNavItems(pm, {
        id: 'pm',
        email: 'pm@demo',
        name: 'Jordan',
        role: 'PROJECT_MANAGER',
        isActive: true,
        canAccessObservability: false,
      }).map((item) => item.id),
    ).toEqual([
      'dashboard',
      'requests',
      'delivery-planning',
      'resources',
      'delivery-schedule',
    ])
  })

  it('exposes Developer and Development Lead assignment surfaces', () => {
    expect(
      visibleNavItems(
        {
          ...emptyPerms,
          canReadSubmitted: true,
          canExecuteDelivery: true,
        },
        {
          id: 'dev',
          email: 'dev@demo',
          name: 'David',
          role: 'DEVELOPER',
          isActive: true,
          canAccessObservability: false,
        },
      ).map((item) => item.id),
    ).toEqual(['dashboard', 'requests', 'my-assignments'])
    expect(
      visibleNavItems(
        {
          ...emptyPerms,
          canReadSubmitted: true,
          canHandleEscalations: true,
        },
        {
          id: 'lead',
          email: 'lead@demo',
          name: 'Sreekanth',
          role: 'DEVELOPMENT_LEAD',
          isActive: true,
          canAccessObservability: false,
        },
      ).map((item) => item.id),
    ).toEqual(['dashboard', 'requests', 'delivery-work', 'escalations'])
    expect(
      visibleNavItems(
        {
          ...emptyPerms,
          canReadSubmitted: true,
          canExecuteOperations: true,
        },
        {
          id: 'ops',
          email: 'ops@demo',
          name: 'Taylor',
          role: 'OPERATIONS_LEAD',
          isActive: true,
          canAccessObservability: false,
        },
      ).map((item) => item.id),
    ).toEqual(['dashboard', 'requests', 'operations-work'])
  })
})
