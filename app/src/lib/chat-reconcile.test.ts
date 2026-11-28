import { describe, expect, it } from 'vitest'

type Msg = { id: string; role: string; content: string }

function messageKey(message: Pick<Msg, 'role' | 'content'>) {
  return `${message.role}:${message.content}`
}

function reconcileMessages(serverMessages: Msg[], localExtras: Msg[]): Msg[] {
  const serverKeys = new Set(serverMessages.map(messageKey))
  const extras = localExtras.filter(
    (message) =>
      message.id.startsWith('local') && !serverKeys.has(messageKey(message)),
  )
  return [...extras, ...serverMessages]
}

describe('optimistic chat reconciliation', () => {
  it('keeps optimistic user visible until server message arrives without duplicates', () => {
    const optimistic = {
      id: 'local-user-1',
      role: 'USER',
      content: 'Asset Management Modernization',
    }
    const server = [
      {
        id: 'server-user-1',
        role: 'USER',
        content: 'Asset Management Modernization',
      },
      {
        id: 'server-assistant-1',
        role: 'ASSISTANT',
        content: 'Is this OIC or OMFT?',
      },
    ]

    const reconciled = reconcileMessages(server, [optimistic])
    expect(reconciled.filter((m) => m.role === 'USER')).toHaveLength(1)
    expect(reconciled[0]?.id).toBe('server-user-1')
  })

  it('preserves local greeting extras that are not on the server', () => {
    const extras = [
      { id: 'local-1', role: 'USER', content: 'Hi' },
      {
        id: 'local-greeting-1',
        role: 'ASSISTANT',
        content: 'Hi! What would you like the team to work on?',
      },
    ]
    const server = [
      {
        id: 'server-1',
        role: 'USER',
        content: 'Asset Management Modernization',
      },
    ]
    const reconciled = reconcileMessages(server, extras)
    expect(reconciled).toHaveLength(3)
    expect(reconciled[0]?.content).toBe('Hi')
  })
})
