import type { Schemas } from '../../shared/api/client'

/** Wide screens lay each Island's islets out across, tall screens down. */
export type Layout = 'across' | 'down'

/** Which props a Zone's islet gets from the Island theme, set by its position, so any Stage has one. */
export type ZoneRole = 'first' | 'middle' | 'last' | null

export type WorldZone = {
  stageId: number
  name: string
  role: ZoneRole
  /** Islet centre on the ground plane, in world units: x is screen right, z is screen down. */
  x: number
  z: number
}

export type WorldIsland = {
  trackerId: number
  name: string
  zones: WorldZone[]
}

export type World = { layout: Layout; islands: WorldIsland[] }

export const ZONE_SPACING = 7
export const ISLAND_SPACING = 9
// Every other islet steps a little aside, so an Island reads as a path, not a ruler.
const ZIG = 0.9

type TrackerInput = Pick<
  Schemas['Tracker'],
  'id' | 'name' | 'archived_at' | 'stages'
>

/** Turns tracking data into a render-ready World: one Island per Tracker, one islet per Stage. */
export function describeWorld(trackers: TrackerInput[], layout: Layout): World {
  const live = trackers.filter((t) => !t.archived_at)
  const islands = live.map((tracker, row) => {
    const stages = [...tracker.stages].sort((a, b) => a.position - b.position)
    const n = stages.length
    return {
      trackerId: tracker.id,
      name: tracker.name,
      zones: stages.map((stage, i) => {
        const along = (i - (n - 1) / 2) * ZONE_SPACING
        const aside =
          (row - (live.length - 1) / 2) * ISLAND_SPACING + (i % 2 ? -ZIG : ZIG)
        return {
          stageId: stage.id,
          name: stage.name,
          role: roleOf(i, n),
          ...(layout === 'across'
            ? { x: along, z: aside }
            : { x: aside, z: along }),
        }
      }),
    }
  })
  return { layout, islands }
}

function roleOf(i: number, n: number): ZoneRole {
  if (i === 0) return 'first'
  if (i === n - 1) return 'last'
  return i === Math.floor((n - 1) / 2) ? 'middle' : null
}
