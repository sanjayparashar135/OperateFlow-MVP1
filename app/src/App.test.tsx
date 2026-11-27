import { describe, expect, it } from 'vitest'
import { NAV_ITEMS } from './data/navigation'

describe('application shell navigation', () => {
  it('exposes the Build 2 module destinations', () => {
    expect(NAV_ITEMS.map((item) => item.id)).toEqual([
      'dashboard',
      'intake',
      'requests',
      'architect',
      'observability',
      'administration',
    ])
  })

  it('marks implemented modules as available', () => {
    expect(NAV_ITEMS.find((item) => item.id === 'intake')?.available).toBe(true)
    expect(NAV_ITEMS.find((item) => item.id === 'requests')?.available).toBe(
      true,
    )
    expect(NAV_ITEMS.find((item) => item.id === 'architect')?.available).toBe(
      true,
    )
    expect(
      NAV_ITEMS.find((item) => item.id === 'administration')?.available,
    ).toBe(true)
  })
})
