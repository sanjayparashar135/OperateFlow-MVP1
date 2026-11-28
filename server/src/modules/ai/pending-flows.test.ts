import { describe, expect, it } from 'vitest'
import {
  loadPendingFlowDiscoveries,
  materializePendingToFieldUpdates,
  mergePendingFlowDiscoveries,
} from './pending-flows.js'
import type { PendingFlowDiscovery } from './schemas.js'

function pending(
  partial: Partial<PendingFlowDiscovery> & { provisionalKey: string },
): PendingFlowDiscovery {
  return {
    name: null,
    sourceSystem: null,
    targetSystem: null,
    businessProblem: null,
    notes: null,
    platform: null,
    requestType: null,
    otherFacts: [],
    ...partial,
  }
}

describe('pending flow discoveries', () => {
  it('retains source/target without platform (scenario B)', () => {
    const merged = mergePendingFlowDiscoveries(
      [],
      [
        pending({
          provisionalKey: 'asset-sync',
          name: 'Asset sync',
          sourceSystem: 'Maximo',
          targetSystem: 'Oracle ERP',
          businessProblem: 'Manual synchronization causes discrepancies.',
        }),
      ],
    )

    expect(merged).toHaveLength(1)
    expect(merged[0]?.sourceSystem).toBe('Maximo')
    expect(merged[0]?.targetSystem).toBe('Oracle ERP')
    expect(merged[0]?.platform).toBeNull()
  })

  it('merges later platform confirmation onto the same provisional flow', () => {
    const first = [
      pending({
        provisionalKey: 'asset-sync',
        sourceSystem: 'Maximo',
        targetSystem: 'Oracle ERP',
      }),
    ]
    const merged = mergePendingFlowDiscoveries(first, [
      pending({
        provisionalKey: 'asset-sync',
        platform: 'OIC',
        requestType: 'NEW',
      }),
    ])

    expect(merged).toHaveLength(1)
    expect(merged[0]?.sourceSystem).toBe('Maximo')
    expect(merged[0]?.platform).toBe('OIC')
    expect(merged[0]?.requestType).toBe('NEW')
  })

  it('coalesces platform confirmation even when provisionalKey changes', () => {
    const merged = mergePendingFlowDiscoveries(
      [
        pending({
          provisionalKey: 'flow-001',
          sourceSystem: 'Maximo',
          targetSystem: 'Oracle ERP',
          businessProblem: 'Manual synchronization causes discrepancies.',
        }),
      ],
      [
        pending({
          provisionalKey: '0',
          platform: 'OIC',
          requestType: 'NEW',
          name: 'Asset Sync',
        }),
      ],
    )

    expect(merged).toHaveLength(1)
    expect(merged[0]?.sourceSystem).toBe('Maximo')
    expect(merged[0]?.platform).toBe('OIC')
    expect(merged[0]?.name).toBe('Asset Sync')
  })

  it('maps pending OIC NEW facts onto template field keys', () => {
    const updates = materializePendingToFieldUpdates(
      pending({
        provisionalKey: 'asset-sync',
        sourceSystem: 'Maximo',
        targetSystem: 'Oracle ERP',
        businessProblem: 'Manual synchronization causes discrepancies.',
        platform: 'OIC',
        requestType: 'NEW',
        otherFacts: [
          { label: 'sourcesystem', value: 'Ignored alias duplicate' },
          { label: 'notARealField', value: 'must be dropped' },
        ],
      }),
    )

    expect(updates.find((item) => item.fieldKey === 'providerSystems')?.value).toBe(
      'Maximo',
    )
    expect(updates.find((item) => item.fieldKey === 'consumerSystems')?.value).toBe(
      'Oracle ERP',
    )
    expect(
      updates.find((item) => item.fieldKey === 'businessProcessContext')?.value,
    ).toContain('discrepancies')
    expect(
      updates.find((item) => item.fieldKey === 'acceptanceCriteria')?.value,
    ).toContain('Maximo')
    expect(updates.some((item) => item.fieldKey === 'notARealField')).toBe(false)
  })

  it('keeps multiple pending integrations distinguishable (scenario I)', () => {
    const merged = mergePendingFlowDiscoveries(
      [
        pending({
          provisionalKey: 'flow-a',
          name: 'HR Sync',
          sourceSystem: 'Workday',
        }),
      ],
      [
        pending({
          provisionalKey: 'flow-b',
          name: 'Asset Sync',
          sourceSystem: 'Maximo',
        }),
      ],
    )

    expect(merged).toHaveLength(2)
    expect(merged.map((item) => item.provisionalKey).sort()).toEqual([
      'flow-a',
      'flow-b',
    ])
  })

  it('loads newest pending metadata from conversation messages', () => {
    const loaded = loadPendingFlowDiscoveries([
      {
        metadata: {
          pendingFlowDiscoveries: [
            pending({ provisionalKey: 'newest', sourceSystem: 'Maximo' }),
          ],
        },
      },
      {
        metadata: {
          pendingFlowDiscoveries: [
            pending({ provisionalKey: 'oldest', sourceSystem: 'Legacy' }),
          ],
        },
      },
    ])

    expect(loaded[0]?.provisionalKey).toBe('newest')
  })
})
