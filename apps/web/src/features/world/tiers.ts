import type { Schemas } from '../../shared/api/client'

/** How many Item tiers there are: 0 is the lowest, ITEM_TIERS - 1 the highest. */
export const ITEM_TIERS = 4

/**
 * An Item's tier, from how far through its Tracker's Stages it has got. The first Stage is always
 * the lowest tier and the last Stage the highest, whatever the Stage count.
 */
export function itemTier(stageIndex: number, stageCount: number): number {
  if (stageCount <= 1) return 0
  return Math.round((stageIndex / (stageCount - 1)) * (ITEM_TIERS - 1))
}

/** What a closed Item becomes: a landmark for a positive Outcome, a small garden otherwise. */
export type OutcomeFeature = 'landmark' | 'garden'

export function outcomeFeature(
  kind: Schemas['Outcome']['kind'],
): OutcomeFeature {
  return kind === 'positive' ? 'landmark' : 'garden'
}

/**
 * Milestones needed for each Island tier, lowest first. The one place to tune growth.
 * Tier 0 needs none, so a new Island already looks complete.
 */
export const ISLAND_TIER_THRESHOLDS = [0, 10, 30, 70, 150]
/** Beyond the top tier, every this many more Milestones adds one small detail. */
export const MILESTONES_PER_DETAIL = 10

export function islandTier(milestones: number): number {
  return ISLAND_TIER_THRESHOLDS.findLastIndex((t) => milestones >= t)
}

/** How many small details an Island has earned beyond its top tier. Never stops growing. */
export function islandDetails(milestones: number): number {
  const top = ISLAND_TIER_THRESHOLDS[ISLAND_TIER_THRESHOLDS.length - 1]
  return Math.max(0, Math.floor((milestones - top) / MILESTONES_PER_DETAIL))
}
