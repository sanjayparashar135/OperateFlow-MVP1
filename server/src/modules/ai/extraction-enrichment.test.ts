import { describe, expect, it } from 'vitest'
import { enrichExtractionFromUserMessage } from './extraction-enrichment.js'
import type { ExtractionResult } from './schemas.js'

function emptyExtraction(): ExtractionResult {
  return {
    projectUpdates: [],
    flowOperations: [],
    pendingFlowDiscoveries: [],
    ambiguities: [],
  }
}

describe('extraction enrichment', () => {
  it('recognizes nightly schedule language as triggerMechanism', () => {
    const result = enrichExtractionFromUserMessage(
      'It should run every night at 11 PM.',
      emptyExtraction(),
    )
    expect(result.pendingFlowDiscoveries[0]?.otherFacts).toEqual([
      {
        label: 'triggerMechanism',
        value: 'Scheduled nightly at 11 PM',
      },
    ])
  })

  it('captures source and target direction into pending discoveries', () => {
    const result = enrichExtractionFromUserMessage(
      'Source is Maximo and target is Oracle ERP.',
      emptyExtraction(),
    )
    expect(result.pendingFlowDiscoveries[0]?.sourceSystem).toBe('Maximo')
    expect(result.pendingFlowDiscoveries[0]?.targetSystem).toBe('Oracle ERP')
  })
})
