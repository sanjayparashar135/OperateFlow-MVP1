import { describe, expect, it } from 'vitest'
import {
  isActiveDeveloperAssignment,
  isActiveLeadDeliveryWork,
} from './developer-assignments.js'

const baseCycle = {
  id: 'c1',
  stage: 'DEVELOPMENT_IN_PROGRESS' as const,
  version: 1,
  isBlocked: false,
  interruptedStage: null,
  status: 'ACTIVE',
  escalations: [] as Array<{ id: string; status: string; origin: string }>,
}

describe('active developer assignment filtering', () => {
  it('includes active development and unit testing work', () => {
    expect(
      isActiveDeveloperAssignment({
        planStatus: 'ASSIGNED',
        cycle: baseCycle,
      }),
    ).toBe(true)
    expect(
      isActiveDeveloperAssignment({
        planStatus: 'ASSIGNED',
        cycle: { ...baseCycle, stage: 'UNIT_TESTING_IN_PROGRESS' },
      }),
    ).toBe(true)
    expect(
      isActiveDeveloperAssignment({
        planStatus: 'ASSIGNED',
        cycle: { ...baseCycle, stage: 'ASSIGNED_FOR_DELIVERY' },
      }),
    ).toBe(true)
  })

  it('removes work after operations handover', () => {
    expect(
      isActiveDeveloperAssignment({
        planStatus: 'ASSIGNED',
        cycle: { ...baseCycle, stage: 'READY_FOR_SIT' },
      }),
    ).toBe(false)
    expect(
      isActiveDeveloperAssignment({
        planStatus: 'ASSIGNED',
        cycle: { ...baseCycle, stage: 'SIT_IN_PROGRESS' },
      }),
    ).toBe(false)
  })

  it('shows ops assistance only while awaiting developer resolution', () => {
    expect(
      isActiveDeveloperAssignment({
        planStatus: 'ASSIGNED',
        cycle: {
          ...baseCycle,
          stage: 'SIT_IN_PROGRESS',
          isBlocked: true,
          escalations: [
            {
              id: 'e1',
              status: 'AWAITING_DEVELOPER_VERIFICATION',
              origin: 'OPERATIONS_ASSISTANCE',
            },
          ],
        },
      }),
    ).toBe(true)

    expect(
      isActiveDeveloperAssignment({
        planStatus: 'ASSIGNED',
        cycle: {
          ...baseCycle,
          stage: 'SIT_IN_PROGRESS',
          isBlocked: true,
          escalations: [
            {
              id: 'e1',
              status: 'AWAITING_OPS_VERIFICATION',
              origin: 'OPERATIONS_ASSISTANCE',
            },
          ],
        },
      }),
    ).toBe(false)

    expect(
      isActiveDeveloperAssignment({
        planStatus: 'ASSIGNED',
        cycle: {
          ...baseCycle,
          stage: 'SIT_IN_PROGRESS',
          isBlocked: true,
          escalations: [
            {
              id: 'e1',
              status: 'AWAITING_LEAD_RESPONSE',
              origin: 'OPERATIONS_ASSISTANCE',
            },
          ],
        },
      }),
    ).toBe(false)
  })

  it('excludes completed delivery work and blank cycles', () => {
    expect(
      isActiveDeveloperAssignment({
        planStatus: 'COMPLETED',
        cycle: {
          ...baseCycle,
          stage: 'DELIVERY_COMPLETE',
          status: 'COMPLETED',
        },
      }),
    ).toBe(false)
    expect(
      isActiveDeveloperAssignment({
        planStatus: 'ASSIGNED',
        cycle: null,
      }),
    ).toBe(false)
  })
})

describe('active lead delivery work filtering', () => {
  it('excludes completed historical assignments', () => {
    expect(
      isActiveLeadDeliveryWork({
        planStatus: 'COMPLETED',
        cycle: {
          ...baseCycle,
          stage: 'DELIVERY_COMPLETE',
          status: 'COMPLETED',
        },
      }),
    ).toBe(false)
    expect(
      isActiveLeadDeliveryWork({
        planStatus: 'ASSIGNED',
        cycle: { ...baseCycle, stage: 'READY_FOR_SIT' },
      }),
    ).toBe(true)
  })
})
