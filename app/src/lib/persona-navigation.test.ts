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
  canExecuteDelivery: false,
  canHandleEscalations: false,
  canExecuteOperations: false,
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

  it('sends developers to My Assignments instead of arbitrary request detail', () => {
    expect(
      resolvePostPersonaPath(
        '/architect/req_123',
        {
          ...empty,
          canReadSubmitted: true,
          canExecuteDelivery: true,
        },
        'DEVELOPER',
      ),
    ).toBe('/my-assignments')
  })

  it('sends operations lead to Operations Work', () => {
    expect(
      resolvePostPersonaPath(
        '/requests/req_123',
        {
          ...empty,
          canReadSubmitted: true,
          canExecuteOperations: true,
        },
        'OPERATIONS_LEAD',
      ),
    ).toBe('/operations-work')
  })

  it('falls back to request detail for delivery readers', () => {
    expect(
      resolvePostPersonaPath('/architect/req_123', {
        ...empty,
        canReadSubmitted: true,
      }),
    ).toBe('/requests/req_123')
  })

  it('sends unauthorized destinations to the persona home', () => {
    expect(
      resolvePostPersonaPath('/admin/observability', {
        ...empty,
        canReadSubmitted: true,
      }),
    ).toBe('/dashboard')
  })

  it('keeps planning context for planners', () => {
    expect(
      resolvePostPersonaPath(
        '/delivery-planning/flow_1',
        { ...empty, canPlanDelivery: true, canReadSubmitted: true },
      ),
    ).toBe('/delivery-planning/flow_1')
  })
})
