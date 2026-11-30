import { describe, expect, it } from 'vitest'
import { resolvePostPersonaPath } from './persona-navigation'
import type { Permissions } from './api'

const empty: Permissions = {
  canCreateDraft: false,
  canEditOwnDraft: false,
  canReadOwnDraft: false,
  canReadAllDrafts: false,
  canSubmitOwnRequest: false,
  canReadSubmitted: false,
  canAssessRequests: false,
  canDecideOwnEstimate: false,
  canPlanDelivery: false,
  canManageUsers: false,
  canConfigureTemplates: false,
  canAccessObservability: false,
  canManageAiAdministration: false,
  canAccessAdminWorkspace: false,
}

describe('resolvePostPersonaPath', () => {
  it('moves a request detail into architect workbench for assessors', () => {
    expect(
      resolvePostPersonaPath('/requests/req_123', {
        ...empty,
        canAssessRequests: true,
        canReadSubmitted: true,
      }),
    ).toBe('/architect/req_123')
  })

  it('keeps architect request context for assessors', () => {
    expect(
      resolvePostPersonaPath('/architect/req_123', {
        ...empty,
        canAssessRequests: true,
        canReadSubmitted: true,
      }),
    ).toBe('/architect/req_123')
  })

  it('falls back to request detail for delivery readers', () => {
    expect(
      resolvePostPersonaPath('/architect/req_123', {
        ...empty,
        canReadSubmitted: true,
      }),
    ).toBe('/requests/req_123')
  })

  it('keeps intake drafts for requesters', () => {
    expect(
      resolvePostPersonaPath('/intake/req_123', {
        ...empty,
        canCreateDraft: true,
        canEditOwnDraft: true,
        canReadOwnDraft: true,
      }),
    ).toBe('/intake/req_123')
  })

  it('sends unauthorized destinations to the persona home', () => {
    expect(
      resolvePostPersonaPath('/architect/req_123', {
        ...empty,
        canAccessAdminWorkspace: true,
      }),
    ).toBe('/admin')
  })

  it('preserves admin surfaces for administrators', () => {
    expect(
      resolvePostPersonaPath('/admin/prompts', {
        ...empty,
        canAccessAdminWorkspace: true,
      }),
    ).toBe('/admin/prompts')
  })
})
