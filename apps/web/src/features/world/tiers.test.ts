import { describe, expect, it } from 'vitest'
import {
  ISLAND_TIER_THRESHOLDS,
  islandDetails,
  islandTier,
  ITEM_TIERS,
  itemTier,
  MILESTONES_PER_DETAIL,
  outcomeFeature,
} from './tiers'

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

describe('islandTier', () => {
  it('starts every Island at the lowest tier with no Milestones', () => {
    expect(islandTier(0)).toBe(0)
  })

  it('moves up exactly at each threshold, never just before', () => {
    ISLAND_TIER_THRESHOLDS.forEach((threshold, tier) => {
      expect(islandTier(threshold)).toBe(tier)
      if (threshold > 0) expect(islandTier(threshold - 1)).toBe(tier - 1)
    })
  })

  it('stays at the top tier however many Milestones there are', () => {
    expect(islandTier(10_000)).toBe(ISLAND_TIER_THRESHOLDS.length - 1)
  })
})

describe('islandDetails', () => {
  const top = ISLAND_TIER_THRESHOLDS[ISLAND_TIER_THRESHOLDS.length - 1]

  it('adds none below or at the top tier', () => {
    expect(islandDetails(0)).toBe(0)
    expect(islandDetails(top)).toBe(0)
    expect(islandDetails(top + MILESTONES_PER_DETAIL - 1)).toBe(0)
  })

  it('keeps adding details beyond the top tier', () => {
    expect(islandDetails(top + MILESTONES_PER_DETAIL)).toBe(1)
    expect(islandDetails(top + 25 * MILESTONES_PER_DETAIL)).toBe(25)
  })
})
