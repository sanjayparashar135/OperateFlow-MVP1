import { describe, expect, it } from 'vitest'
import { sanitizeSystemName } from './system-names.js'
import { enrichExtractionFromUserMessage } from './extraction-enrichment.js'
import type { ExtractionResult } from './schemas.js'

describe('system name sanitization', () => {
  it('strips schedule and priority fragments from system names', () => {
    expect(
      sanitizeSystemName('Oracle ERP every night. This is a high-pr'),
    ).toBe('Oracle ERP')
    expect(sanitizeSystemName('Maximo')).toBe('Maximo')
  })

  it('extracts clean source/target for different system names', () => {
    const empty: ExtractionResult = {
      projectUpdates: [],
      flowOperations: [],
      pendingFlowDiscoveries: [],
      ambiguities: [],
    }
    const result = enrichExtractionFromUserMessage(
      'Synchronize inventory from ServiceNow CMDB to SAP S4 every night. This is a high-priority requirement.',
      empty,
    )
    expect(result.pendingFlowDiscoveries[0]?.sourceSystem).toBe(
      'ServiceNow CMDB',
    )
    expect(result.pendingFlowDiscoveries[0]?.targetSystem).toBe('SAP S4')
  })

  it('does not pollute consumerSystems from LLM-like polluted values', () => {
    const result = enrichExtractionFromUserMessage('', {
      projectUpdates: [],
      flowOperations: [
        {
          operation: 'update_flow',
          flowKey: 'INT-001',
          name: null,
          platform: 'OIC',
          requestType: 'NEW',
          fieldUpdates: [
            {
              fieldKey: 'consumerSystems',
              value: 'Oracle ERP every night. This is a high-pr',
              confidence: 'high',
              explicitCorrection: false,
            },
          ],
        },
      ],
      pendingFlowDiscoveries: [],
      ambiguities: [],
    })
    expect(result.flowOperations[0]?.fieldUpdates[0]?.value).toBe('Oracle ERP')
  })
})
