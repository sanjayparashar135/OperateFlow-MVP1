import { describe, expect, it } from 'vitest'
import { sanitizeExtractionAssumptions } from './assumption-guard.js'
import type { ExtractionResult } from './schemas.js'

function extraction(
  partial: Partial<ExtractionResult>,
): ExtractionResult {
  return {
    projectUpdates: [],
    flowOperations: [],
    pendingFlowDiscoveries: [],
    ambiguities: [],
    ...partial,
  }
}

describe('assumption guard', () => {
  it('does not allow add_flow when platform was not explicitly mentioned', () => {
    const result = sanitizeExtractionAssumptions(
      'This is a new integration with high priority for Asset Management.',
      extraction({
        flowOperations: [
          {
            operation: 'add_flow',
            flowKey: null,
            name: 'Asset Sync',
            platform: 'OIC',
            requestType: 'NEW',
            fieldUpdates: [],
          },
        ],
      }),
    )

    expect(result.flowOperations).toHaveLength(0)
    expect(result.pendingFlowDiscoveries).toHaveLength(1)
    expect(result.pendingFlowDiscoveries[0]?.platform).toBeNull()
    expect(result.pendingFlowDiscoveries[0]?.requestType).toBe('NEW')
  })

  it('allows add_flow when OIC and NEW are explicit', () => {
    const result = sanitizeExtractionAssumptions(
      'Please create a new OIC integration named Asset Sync from Maximo.',
      extraction({
        flowOperations: [
          {
            operation: 'add_flow',
            flowKey: null,
            name: 'Asset Sync',
            platform: 'OIC',
            requestType: 'NEW',
            fieldUpdates: [],
          },
        ],
      }),
    )

    expect(result.flowOperations).toHaveLength(1)
    expect(result.flowOperations[0]?.platform).toBe('OIC')
  })
})
