import { describe, expect, it } from 'vitest'
import { buildRequesterActivityEvents } from './request-activity'

describe('buildRequesterActivityEvents', () => {
  it('returns only events backed by persisted timestamps', () => {
    const events = buildRequesterActivityEvents({
      publicId: 'OF-REQ-00019',
      submittedAt: '2026-03-01T10:00:00.000Z',
      flows: [
        {
          flowId: 'flow-1',
          flowKey: 'FLOW-1',
          name: 'Primary',
          finalizedAt: '2026-03-02T12:00:00.000Z',
        },
        {
          flowId: 'flow-2',
          flowKey: 'FLOW-2',
          name: 'Secondary',
          finalizedAt: null,
        },
      ],
    })

    expect(events.map((event) => event.label)).toEqual([
      'Request submitted',
      'Effort approved',
    ])
    expect(events[1]?.detail).toBe('FLOW-1 · Primary')
  })

  it('omits invented activity when no timestamps exist', () => {
    expect(
      buildRequesterActivityEvents({
        publicId: 'OF-REQ-00020',
        submittedAt: null,
        flows: [
          {
            flowId: 'flow-1',
            flowKey: 'FLOW-1',
            name: 'Primary',
            finalizedAt: null,
          },
        ],
      }),
    ).toEqual([])
  })
})
