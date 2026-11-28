import { describe, expect, it } from 'vitest'
import { NAV_ITEMS } from './data/navigation'

describe('application shell navigation', () => {
  it('exposes the module destinations', () => {
    expect(NAV_ITEMS.map((item) => item.id)).toEqual([
      'dashboard',
      'intake',
      'requests',
      'architect',
      'observability',
      'administration',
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
    expect(
      NAV_ITEMS.find((item) => item.id === 'administration')?.available,
    ).toBe(true)
  })

  it('keeps Architect Workbench gated to assessors', () => {
    const architect = NAV_ITEMS.find((item) => item.id === 'architect')!
    expect(
      architect.visible({
        canCreateDraft: false,
        canEditOwnDraft: false,
        canReadOwnDraft: false,
        canReadAllDrafts: false,
        canSubmitOwnRequest: false,
        canReadSubmitted: true,
        canAssessRequests: true,
        canManageUsers: false,
        canConfigureTemplates: false,
        canAccessObservability: false,
      }),
    ).toBe(true)
    expect(
      architect.visible({
        canCreateDraft: true,
        canEditOwnDraft: true,
        canReadOwnDraft: true,
        canReadAllDrafts: false,
        canSubmitOwnRequest: true,
        canReadSubmitted: false,
        canAssessRequests: false,
        canManageUsers: false,
        canConfigureTemplates: false,
        canAccessObservability: false,
      }),
    ).toBe(false)
  })
})

