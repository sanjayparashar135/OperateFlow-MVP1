import { describe, expect, it } from 'vitest'
import { buildRequesterActivityEvents } from './request-activity'

describe('buildRequesterActivityEvents', () => {
  it('returns only events backed by persisted timestamps', () => {
    const events = buildRequesterActivityEvents({
      publicId: 'OF-REQ-00019',
      submittedAt: '2026-03-01T10:00:00.000Z',
      requesterName: 'John Requester',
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
      'Architect estimate finalized',
    ])
    expect(events[0]?.actor).toBe('John Requester')
    expect(events[1]?.detail).toBe('FLOW-1 · Primary')
    expect(events[1]?.actor).toBeUndefined()
  })

  it('includes optional ServiceNow, Jira, and assessment-started events when timestamps exist', () => {
    const events = buildRequesterActivityEvents({
      publicId: 'OF-REQ-00021',
      submittedAt: '2026-03-01T10:00:00.000Z',
      serviceNow: {
        snowNumber: 'RITM001',
        createdAt: '2026-03-01T10:05:00.000Z',
      },
      flows: [
        {
          flowId: 'flow-1',
          flowKey: 'FLOW-1',
          name: 'Primary',
          jiraIssueKey: 'OF-101',
          jiraCreatedAt: '2026-03-01T10:10:00.000Z',
          assessmentStartedAt: '2026-03-01T14:00:00.000Z',
          finalizedAt: '2026-03-02T12:00:00.000Z',
        },
      ],
    })

    expect(events.map((event) => event.label)).toEqual([
      'Request submitted',
      'ServiceNow record created',
      'Jira record created',
      'Assessment started',
      'Architect estimate finalized',
    ])
    expect(events[1]?.detail).toBe('RITM001')
    expect(events[2]?.detail).toBe('OF-101')
  })

  it('omits invented activity when no timestamps exist', () => {
    expect(
      buildRequesterActivityEvents({
        publicId: 'OF-REQ-00020',
        submittedAt: null,
        serviceNow: { snowNumber: 'RITM001', createdAt: null },
        flows: [
          {
            flowId: 'flow-1',
            flowKey: 'FLOW-1',
            name: 'Primary',
            finalizedAt: null,
            assessmentStartedAt: null,
            jiraIssueKey: 'OF-101',
            jiraCreatedAt: null,
          },
        ],
      }),
    ).toEqual([])
  })
})
