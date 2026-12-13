import { describe, expect, it } from 'vitest'
import { ITEM_TIERS, itemTier, outcomeFeature } from './tiers'

describe('itemTier', () => {
  it.each([3, 4, 5, 6, 7, 8])(
    'with %i Stages, starts at the lowest tier, ends at the highest, and never goes down',
    (n) => {
      const tiers = Array.from({ length: n }, (_, i) => itemTier(i, n))

      expect(tiers[0]).toBe(0)
      expect(tiers[n - 1]).toBe(ITEM_TIERS - 1)
      tiers
        .slice(1)
        .forEach((t, i) => expect(t).toBeGreaterThanOrEqual(tiers[i]))
      tiers.forEach((t) => expect(Number.isInteger(t)).toBe(true))
    },
  )

  it('re-tiers cleanly when a Stage is inserted', () => {
    // Applied was 2nd of 3; a Stage inserted before it makes it 3rd of 4.
    expect(itemTier(1, 3)).toBe(2)
    expect(itemTier(2, 4)).toBe(2)
    expect(itemTier(3, 4)).toBe(ITEM_TIERS - 1)
  })

  it('keeps a lone Stage at the lowest tier', () => {
    expect(itemTier(0, 1)).toBe(0)
  })
})

describe('outcomeFeature', () => {
  it('makes a landmark of a positive Outcome and a garden of the rest', () => {
    expect(outcomeFeature('positive')).toBe('landmark')
    expect(outcomeFeature('negative')).toBe('garden')
    expect(outcomeFeature('neutral')).toBe('garden')
  })
})
