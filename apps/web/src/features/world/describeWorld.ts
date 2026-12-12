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
  objects: WorldObject[]
}

/** One open Item, drawn as an object on its Stage's islet. */
export type WorldObject = {
  itemId: number
  title: string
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
type ItemInput = Pick<Schemas['Item'], 'id' | 'title' | 'stage' | 'closed_at'>

/** Turns tracking data into a render-ready World: one Island per Tracker, one islet per Stage. */
export function describeWorld(
  trackers: TrackerInput[],
  items: ItemInput[],
  layout: Layout,
): World {
  const live = trackers.filter((t) => !t.archived_at)
  const byStage = new Map<number | undefined, ItemInput[]>()
  for (const item of [...items].sort((a, b) => a.id - b.id))
    if (!item.closed_at)
      byStage.set(item.stage, [...(byStage.get(item.stage) ?? []), item])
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
        const centre =
          layout === 'across' ? { x: along, z: aside } : { x: aside, z: along }
        return {
          stageId: stage.id,
          name: stage.name,
          role: roleOf(i, n),
          ...centre,
          objects: (byStage.get(stage.id) ?? []).map((item, k) => ({
            itemId: item.id,
            title: item.title,
            x: centre.x + SPOTS[k % SPOTS.length][0],
            z: centre.z + SPOTS[k % SPOTS.length][1],
          })),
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

/**
 * Where objects stand on an islet, relative to its centre, front first. The back is left to the
 * theme's props.
 * shortcut: past these spots objects share places, until Clusters gather crowded Zones.
 */
export const SPOTS: [number, number][] = (() => {
  const spots: [number, number][] = []
  for (let x = -2.1; x <= 2.11; x += 0.6)
    for (let z = -2.1; z <= 2.11; z += 0.6)
      if (Math.hypot(x, z) <= 2.2 && z > -0.6) spots.push([x, z])
  return spots.sort((a, b) => b[1] - a[1] || Math.abs(a[0]) - Math.abs(b[0]))
})()
