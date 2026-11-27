import { describe, expect, it } from 'vitest'
import { NAV_ITEMS } from './data/navigation'

describe('application shell navigation', () => {
  it('exposes the Build 1 module destinations', () => {
    expect(NAV_ITEMS.map((item) => item.id)).toEqual([
      'dashboard',
      'intake',
      'requests',
      'architect',
      'observability',
      'administration',
    ])
  })

  it('does not include retired demo navigation routes', () => {
    const paths = NAV_ITEMS.map((item) => item.path)
    expect(paths).not.toContain('/overview')
    expect(paths).not.toContain('/follow-ups')
    expect(paths).not.toContain('/meetings')
    expect(paths).not.toContain('/approvals-planning')
    expect(paths).not.toContain('/execution')
  })
})
