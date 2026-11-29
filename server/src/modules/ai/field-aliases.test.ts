import { describe, expect, it } from 'vitest'
import {
  normalizeExtractionFieldAliases,
  toBusinessApplyMessage,
} from './field-aliases.js'
import type { ExtractionResult } from './schemas.js'

function extraction(partial: Partial<ExtractionResult>): ExtractionResult {
  return {
    projectUpdates: [],
    flowOperations: [],
    pendingFlowDiscoveries: [],
    ambiguities: [],
    ...partial,
  }
}

describe('field alias normalization', () => {
  it('remaps requestType away from generic template fields', () => {
    const result = normalizeExtractionFieldAliases(
      extraction({
        projectUpdates: [
          {
            fieldKey: 'requestType',
            value: 'NEW',
            confidence: 'high',
            explicitCorrection: false,
          },
        ],
        flowOperations: [
          {
            operation: 'update_flow',
            flowKey: 'INT-001',
            name: null,
            platform: null,
            requestType: null,
            fieldUpdates: [
              {
                fieldKey: 'requestType',
                value: 'NEW',
                confidence: 'high',
                explicitCorrection: false,
              },
              {
                fieldKey: 'providerSystems',
                value: 'Maximo',
                confidence: 'high',
                explicitCorrection: false,
              },
            ],
          },
        ],
      }),
    )

    expect(
      result.extraction.projectUpdates.some(
        (item) => item.fieldKey === 'requestType',
      ),
    ).toBe(false)
    expect(result.extraction.flowOperations[0]?.requestType).toBe('NEW')
    expect(
      result.extraction.flowOperations[0]?.fieldUpdates.some(
        (item) => item.fieldKey === 'requestType',
      ),
    ).toBe(false)
    expect(
      result.extraction.flowOperations[0]?.fieldUpdates.some(
        (item) => item.fieldKey === 'providerSystems',
      ),
    ).toBe(true)
    expect(result.remapped.length).toBeGreaterThan(0)
  })

  it('maps legacy business-logic aliases onto expectedBusinessLogic', () => {
    const result = normalizeExtractionFieldAliases(
      extraction({
        projectUpdates: [
          {
            fieldKey: 'triggerMechanism',
            value: 'Scheduled',
            confidence: 'high',
            explicitCorrection: false,
          },
          {
            fieldKey: 'integrationLogic',
            value: 'Transform codes and sync assets',
            confidence: 'high',
            explicitCorrection: false,
          },
        ],
      }),
    )

    expect(
      result.extraction.projectUpdates.some(
        (item) =>
          item.fieldKey === 'expectedBusinessLogic' &&
          String(item.value).includes('Transform codes'),
      ),
    ).toBe(true)
    expect(result.extraction.pendingFlowDiscoveries).toHaveLength(1)
    const facts = result.extraction.pendingFlowDiscoveries[0]!.otherFacts.map(
      (fact) => fact.label,
    )
    expect(facts).toContain('triggerMechanism')
  })

  it('suppresses contradictory unknown-field apply messaging', () => {
    const message = toBusinessApplyMessage([
      'Unknown field: requestType',
      'Unknown field: platform',
    ])
    // Internal mapping defects stay in Observability — no requester-facing
    // "confirm in the summary or full form" contradiction.
    expect(message).toBeNull()
  })
})
