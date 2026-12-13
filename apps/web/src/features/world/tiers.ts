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
