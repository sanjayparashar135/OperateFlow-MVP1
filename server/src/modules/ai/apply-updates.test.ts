import { describe, expect, it } from 'vitest'
import type { IntakeTurnResult } from './schemas.js'

/**
 * Pure duplicate-flow detection logic mirrored from apply-updates.
 * Full DB apply path is covered by live/manual validation.
 */
function wouldDuplicateFlow(
  existing: Array<{ flowKey: string; name: string }>,
  operation: IntakeTurnResult['flowOperations'][number],
) {
  return existing.some((flow) => {
    if (operation.flowKey && flow.flowKey === operation.flowKey) return true
    if (
      operation.name &&
      flow.name.trim().toLowerCase() === operation.name.trim().toLowerCase()
    ) {
      return true
    }
    return false
  })
}

describe('AI flow update guards', () => {
  it('detects duplicate flow creation intent', () => {
    const existing = [{ flowKey: 'INT-001', name: 'Asset Sync' }]
    expect(
      wouldDuplicateFlow(existing, {
        operation: 'add_flow',
        flowKey: null,
        name: 'Asset Sync',
        platform: 'OIC',
        requestType: 'NEW',
        fieldUpdates: [],
      }),
    ).toBe(true)
  })
})
