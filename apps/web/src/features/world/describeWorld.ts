import type { Schemas } from '../../shared/api/client'
import { formatValue } from '../../shared/formatValue'
import {
  ISLAND_TIER_THRESHOLDS,
  islandDetails,
  islandTier,
  itemTier,
  outcomeFeature,
  type OutcomeFeature,
} from './tiers'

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
  /** How high the islet floats, so an Island's islets sit at different heights. */
  y: number
  z: number
  objects: WorldObject[]
  /** The Items that don't fit, shown as one object with their count. */
  cluster: { count: number; x: number; y: number; z: number } | null
  /** Closed Items that reached this Stage, kept as permanent features. */
  features: WorldFeature[]
}

/** A closed Item, drawn as a lasting feature where it ended up. */
export type WorldFeature = {
  itemId: number
  title: string
  outcome: string
  kind: OutcomeFeature
  x: number
  y: number
  z: number
}

/** One open Item, drawn as an object on its Stage's islet. */
export type WorldObject = {
  itemId: number
  title: string
  /** How built-up it looks, from 0 to ITEM_TIERS - 1. */
  tier: number
  x: number
  y: number
  z: number
  summary: Summary
}

/** What hovering or focusing an object shows. */
export type Summary = {
  fields: { name: string; value: string }[]
  nextTask: { title: string; day: string } | null
}

export type WorldIsland = {
  trackerId: number
  name: string
  /** The Tracker is archived: the Island keeps its growth but rests, unchanging. */
  dormant: boolean
  /** Where the Island sits: saved where the user moved it, or a free spot. Zones are placed around it. */
  x: number
  z: number
  /** How grown the Island is, from its Milestones. */
  tier: number
  /** Small extras earned beyond the top tier, spread over the islets. */
  details: { x: number; y: number; z: number }[]
  zones: WorldZone[]
}

/** The Home Island: the user's own, fixed at the World's centre, there even with no Trackers. */
export type WorldHome = {
  x: number
  y: number
  z: number
  /** How grown Home is, from every Milestone the user has earned. */
  tier: number
  /** Lotus lamps afloat on Home's pond: three at the top tier, one more per detail earned. */
  details: { x: number; y: number; z: number }[]
}

/** The stepping stones from Home to one Island. */
export type Trail = {
  trackerId: number
  /** Its Island is Dormant: the trail stays, drawn faded. */
  dormant: boolean
  stones: Spot[]
}
type Spot = { x: number; y: number; z: number }

export type World = {
  layout: Layout
  home: WorldHome
  islands: WorldIsland[]
  /** One per Island, Dormant ones included. */
  trails: Trail[]
}

export const HOME = { x: 0, y: 0, z: 0 }

export const ZONE_SPACING = 6.8
/** An islet shows this many open Items as buildings; a Zone with more gets a Cluster for the rest. */
export const CLUSTER_THRESHOLD = 1
const KEY_FIELDS = 2
// How far each ring of Islands starts from the last, and the first from Home
export const ISLAND_SPACING = 14
const ZIG = 0.9

type TrackerInput = Pick<
  Schemas['Tracker'],
  | 'id'
  | 'name'
  | 'archived_at'
  | 'stages'
  | 'fields'
  | 'outcomes'
  | 'milestones'
>
type ItemInput = Pick<
  Schemas['Item'],
  'id' | 'title' | 'stage' | 'closed_at' | 'values' | 'outcome'
>
type TaskInput = Pick<Schemas['UpcomingTask'], 'item' | 'title' | 'day'>
type PositionInput = Schemas['IslandPosition']

export type WorldData = {
  trackers: TrackerInput[]
  items: ItemInput[]
  /** Open dated Tasks, soonest first, as the Upcoming endpoint gives them. */
  tasks: TaskInput[]
  /** Islands the user has moved. The rest find a free spot. */
  positions?: PositionInput[]
  /** What Home grows from. Left out, Home is new. */
  home?: Schemas['Home']
}

/**
 * Turns tracking data into a render-ready World: one Island per Tracker, one islet per Stage.
 * Archived Trackers come out as Dormant Islands; deleted ones simply aren't in the data.
 */
export function describeWorld(
  {
    trackers,
    items,
    tasks,
    positions = [],
    home = { milestones: 0 },
  }: WorldData,
  layout: Layout,
): World {
  const open = new Map<number | undefined, ItemInput[]>()
  const closed = new Map<number | undefined, ItemInput[]>()
  for (const item of [...items].sort((a, b) => a.id - b.id)) {
    const into = item.closed_at ? closed : open
    into.set(item.stage, [...(into.get(item.stage) ?? []), item])
  }
  const nextTask = new Map<number, TaskInput>()
  for (const task of tasks)
    if (!nextTask.has(task.item)) nextTask.set(task.item, task)
  const at = anchors(trackers, positions, layout)
  const islands = trackers.map((tracker) => {
    const anchor = at.get(tracker.id)!
    const fields = [...tracker.fields].sort((a, b) => a.position - b.position)
    const summarise = (item: ItemInput): Summary => {
      const task = nextTask.get(item.id)
      return {
        fields: fields
          .map((f) => ({
            name: f.name,
            value: formatValue(f, item.values?.[f.id]),
          }))
          .filter((f) => f.value)
          .slice(0, KEY_FIELDS),
        nextTask: task ? { title: task.title, day: task.day } : null,
      }
    }
    const stages = [...tracker.stages].sort((a, b) => a.position - b.position)
    const n = stages.length
    const outcomes = new Map(tracker.outcomes.map((o) => [o.id, o]))
    const zones = stages.map((stage, i) => {
      const y = isletHeight(stage.id) + anchor.level
      const things = landThings(roleOf(i, n), (open.get(stage.id) ?? []).length)
      const centre = { ...anchor.spots[i], y }
      return {
        stageId: stage.id,
        name: stage.name,
        role: roleOf(i, n),
        ...centre,
        ...place(
          open.get(stage.id) ?? [],
          centre,
          stage.id,
          things,
          itemTier(i, n),
          summarise,
        ),
        features: (closed.get(stage.id) ?? []).map((item, k) => {
          const outcome = outcomes.get(item.outcome ?? -1)
          const [dx, dz] = RIM[k % RIM.length]
          return {
            itemId: item.id,
            title: item.title,
            outcome: outcome?.label ?? 'Closed',
            kind: outcomeFeature(outcome?.kind ?? 'neutral'),
            x: centre.x + dx,
            y: y + levelAt(stage.id, things, dx, dz),
            z: centre.z + dz,
          }
        }),
      }
    })
    return {
      trackerId: tracker.id,
      name: tracker.name,
      dormant: !!tracker.archived_at,
      x: anchor.x,
      z: anchor.z,
      tier: islandTier(tracker.milestones),
      // Dealt out islet by islet, so growth spreads over the whole Island
      details: Array.from(
        { length: Math.min(islandDetails(tracker.milestones), MAX_DETAILS) },
        (_, k) => {
          const zone = zones[k % zones.length]
          const [dx, dz] = NOOKS[Math.floor(k / zones.length) % NOOKS.length]
          return {
            x: zone.x + dx,
            y:
              zone.y +
              levelAt(
                zone.stageId,
                landThings(
                  zone.role,
                  zone.objects.length + (zone.cluster ? 1 : 0),
                ),
                dx,
                dz,
              ),
            z: zone.z + dz,
          }
        },
      ),
      zones,
    }
  })
  const tier = islandTier(home.milestones)
  const top = tier === ISLAND_TIER_THRESHOLDS.length - 1
  return {
    layout,
    home: {
      ...HOME,
      tier,
      details: Array.from(
        {
          length: top
            ? Math.min(3 + islandDetails(home.milestones), MAX_HOME_LAMPS)
            : 0,
        },
        (_, k) => {
          // Round the pond by the golden angle, leaving the way in at the front clear
          const a = 0.7 + ((k * 0.618) % 1) * (Math.PI * 2 - 1.4)
          const reach = 1.9 + (k % 3) * 0.35
          return {
            x: HOME.x + Math.sin(a) * reach,
            y: HOME.y + 0.12,
            z: HOME.z + Math.cos(a) * reach,
          }
        },
      ),
    },
    islands,
    trails: islands.map((island) => ({
      trackerId: island.trackerId,
      dormant: island.dormant,
      stones: trailStones(HOME, island.zones),
    })),
  }
}

/** Home's rim, and an islet's, from its centre: a trail starts and ends clear of both. */
const HOME_RIM = 4.2
const ISLET_RIM = 2.7
const STONE_GAP = 1.7
// shortcut: a far-off Island's stones spread out past this many instead of adding more;
// fine while Islands sit within a screen or two of Home.
const MAX_STONES = 24

/**
 * Where a trail's stones lie: from Home's rim to the rim of the Island's nearest islet, in a
 * soft bend. `moved` is how far the Island has been dragged since it was described, so the
 * trail can follow it. An Island right beside Home gets no stones.
 */
export function trailStones(
  home: Spot,
  zones: Spot[],
  moved: { x: number; z: number } = { x: 0, z: 0 },
): Spot[] {
  const ends = zones.map((zone) => ({
    x: zone.x + moved.x,
    y: zone.y,
    z: zone.z + moved.z,
  }))
  const far = (p: Spot) => Math.hypot(p.x - home.x, p.z - home.z)
  const end = ends.reduce<Spot | null>(
    (best, p) => (!best || far(p) < far(best) ? p : best),
    null,
  )
  if (!end) return []
  const length = far(end)
  const span = length - HOME_RIM - ISLET_RIM
  if (span < STONE_GAP) return []
  const [ux, uz] = [(end.x - home.x) / length, (end.z - home.z) / length]
  const n = Math.min(Math.round(span / STONE_GAP), MAX_STONES)
  return Array.from({ length: n }, (_, k) => {
    const t = (k + 0.5) / n
    const along = HOME_RIM + span * t
    const bend = 0.5 * Math.sin(Math.PI * t)
    return {
      x: home.x + ux * along - uz * bend,
      y: home.y + (end.y - home.y) * (along / length) - 0.25,
      z: home.z + uz * along + ux * bend,
    }
  })
}

// shortcut: Home's pond holds this many lamps before it looks crowded; past it, growth
// stops showing. Give Home a new kind of detail when users get there.
const MAX_HOME_LAMPS = 15

// Six spokes to a ring, in turns, taken in opposite pairs so a few Islands balance around
// Home. They lean toward the screen's long side, so the World is wider than it is deep.
const SPOKES = [0, 4, 1, 5, 3, 7]
/** Islands at the back float up to this much higher, those at the front as much lower, and each ring this much above the last, so one never hides the next. */
export const ISLAND_RISE = 3
/** The least sea between islets of different Islands, and between an Island and Home, centre to centre. */
export const ISLAND_GAP = 10

/**
 * Islands are spokes around Home: each points away from it, its first Zone nearest Home and
 * its last at the far end. An Island's direction comes from its place among the Trackers, so
 * it keeps it, and its height, when moved, and a new Tracker moves no Island already there. A moved Island stays where the user put it; each other one sits as
 * close to Home as leaves it clear of Home and of every Island placed before it. Six Islands
 * make a ring; the next ring starts further out and looks through the gaps of the last.
 * The tall layout turns the whole World a quarter, so the first Islands run down the screen.
 */
function anchors(
  trackers: TrackerInput[],
  positions: PositionInput[],
  layout: Layout,
) {
  const saved = new Map(positions.map((p) => [p.tracker, p]))
  type Spot2 = { x: number; z: number }
  const spoke = (i: number) => {
    const ring = Math.floor(i / SPOKES.length)
    const angle =
      (SPOKES[i % SPOKES.length] / 8 +
        ring / 16 +
        (layout === 'across' ? 0 : 0.25)) *
      2 *
      Math.PI
    return {
      ring,
      ux: Math.cos(angle),
      uz: Math.sin(angle),
      level: (ring - Math.sin(angle)) * ISLAND_RISE,
    }
  }
  const spots = (
    n: number,
    at: Spot2,
    { ux, uz }: { ux: number; uz: number },
  ) =>
    Array.from({ length: n }, (_, k) => {
      const along = (k - (n - 1) / 2) * ZONE_SPACING
      // Every other islet steps a little aside, so an Island reads as a winding line
      const aside = k % 2 ? -ZIG : ZIG
      return {
        x: at.x + ux * along - uz * aside,
        z: at.z + uz * along + ux * aside,
      }
    })
  const taken: Spot2[] = [
    HOME,
    ...trackers.flatMap((t, i) => {
      const p = saved.get(t.id)
      return p ? spots(t.stages.length, p, spoke(i)) : []
    }),
  ]
  const free = (zones: Spot2[]) =>
    zones.every((a) =>
      taken.every((b) => Math.hypot(a.x - b.x, a.z - b.z) >= ISLAND_GAP),
    )
  const result = new Map<number, Spot2 & { level: number; spots: Spot2[] }>()
  trackers.forEach((t, i) => {
    const n = t.stages.length
    const dir = spoke(i)
    const p = saved.get(t.id)
    if (p)
      return result.set(t.id, {
        x: p.x,
        z: p.z,
        level: dir.level,
        spots: spots(n, p, dir),
      })
    const half = ((n - 1) / 2) * ZONE_SPACING
    for (let d = (dir.ring + 1) * ISLAND_SPACING + half; ; d++) {
      const at = { x: dir.ux * d, z: dir.uz * d }
      const zones = spots(n, at, dir)
      if (free(zones)) {
        taken.push(...zones)
        return result.set(t.id, { ...at, level: dir.level, spots: zones })
      }
    }
  })
  return result
}

function place(
  items: ItemInput[],
  centre: { x: number; y: number; z: number },
  stageId: number,
  /** What the land is shaped for (see landThings). */
  things: number,
  tier: number,
  summarise: (item: ItemInput) => Summary,
) {
  const crowded = items.length > CLUSTER_THRESHOLD
  const shown = crowded ? items.slice(0, CLUSTER_THRESHOLD) : items
  const at = (k: number) => {
    const [dx, dz] = SPOTS[k]
    return {
      x: centre.x + dx,
      y: centre.y + levelAt(stageId, things, dx, dz),
      z: centre.z + dz,
    }
  }
  return {
    objects: shown.map((item, k) => ({
      itemId: item.id,
      title: item.title,
      tier,
      ...at(k),
      summary: summarise(item),
    })),
    cluster: crowded
      ? { count: items.length - shown.length, ...at(shown.length) }
      : null,
  }
}

/**
 * How many things an islet's land is shaped for. The last Stage's islet is a harbour: its
 * building stands on a deck over a pond, so its land is shaped as if empty: flat where the
 * pond is, with no upper level under the building and no stream.
 */
export const landThings = (role: ZoneRole, things: number) =>
  role === 'last' ? 0 : things

/** How high an islet's upper level stands above its lower one. */
export const PLATFORM = 0.36

/**
 * The upper level of an islet: a round of land one step up, relative to the islet's centre.
 * Every islet has one, so the land is terraced. It takes in the building when that is raised
 * (see raisedSpot), and otherwise sits at the back left, clear of the building.
 */
export function upperLevel(stageId: number, things: number) {
  return raisedSpot(stageId, things) < 0
    ? { x: -1.0, z: -1.0, r: 0.85 }
    : { x: 0.25, z: -0.85, r: 1.2 }
}

/** How high the land is at a place on an islet: PLATFORM on its upper level, 0 elsewhere. */
export function levelAt(
  stageId: number,
  things: number,
  dx: number,
  dz: number,
) {
  const u = upperLevel(stageId, things)
  return Math.hypot(dx - u.x, dz - u.z) < u.r ? PLATFORM : 0
}

/**
 * Which spot on an islet stands on its upper level, so islets differ: an index into SPOTS, or
 * -1 for none. The building is raised on half the islets that have one. The same Stage always
 * answers the same, so the theme can draw the land under it.
 */
export function raisedSpot(stageId: number, things: number) {
  const r = Math.sin(stageId * 4.1414) * 9631.7
  return things > 0 && r - Math.floor(r) < 0.5 ? 0 : -1
}

/**
 * The small shelf that hangs under an islet's rim, relative to the islet's centre, and whether
 * it is there at all: islets differ, so it is on most, not all, at its own place on the left
 * or front rim and its own depth. `a` is its angle round the rim. It holds a pond, and it is
 * the way in: a stream falls from the islet to it, and lily pads arrive here. The same Stage always answers
 * the same.
 */
export function shelf(stageId: number, things: number) {
  const stream = raisedSpot(stageId, things) === 0
  const r = (k: number) => {
    const v = Math.sin(stageId * k) * 6151.3
    return v - Math.floor(v)
  }
  // A stream needs the open ground at the front left; a still pond can sit further round
  const spots = stream ? [0.54, 0.8, 1.05] : [0.3, 0.54, 1.05, 1.6]
  const a = spots[Math.floor(r(7.77) * spots.length)]
  return {
    a,
    x: -Math.sin(a) * 2.51,
    z: Math.cos(a) * 2.51,
    // A stream always ends in a pond
    pond: stream || r(3.31) >= 0.35,
    // How far below the rim it hangs: tucked under it, or lower where a stream falls to it
    drop: stream ? 0.9 + 1.1 * r(5.53) : 0,
  }
}

/** How high an islet floats, from -1 to 1. The same Stage always floats at the same height. */
export function isletHeight(stageId: number) {
  const r = Math.sin(stageId * 12.9898) * 43758.5453
  return (r - Math.floor(r) - 0.5) * 2
}

function roleOf(i: number, n: number): ZoneRole {
  if (i === 0) return 'first'
  if (i === n - 1) return 'last'
  return i === Math.floor((n - 1) / 2) ? 'middle' : null
}

/**
 * The line every islet is laid out along, relative to its centre: in at the front left, at
 * the pond shelf where there is one (see shelf), up to the building, out at the right rim. No path is paved along it. Water and open
 * ground mark it, and what stands on the islet keeps to its sides. An Island's lily pads run
 * from one islet's way out to the next one's way in, so the eye walks the whole Island.
 */
export const WAY_IN: [number, number] = [-2.0, 1.55]
export const WAY_OUT: [number, number] = [1.8, 0.85]

/**
 * Where objects stand on an islet, relative to its centre: one big building set back and to
 * the right, so the front left is open ground for the eye to cross, and the Cluster, when
 * there is one, at the right, back from the front edge and clear of the way in and out.
 */
export const SPOTS: [number, number][] = [
  [0.5, -0.35],
  [1.0, 1.62],
]

/**
 * Where Outcome features stand. The first five stand together at the front right of the rim,
 * clear of the open ground, the stream and the way in, which are all to the front left. The
 * rest go round the back of the rim, inside the edge.
 * shortcut: past these spots features share places; fine until an Island has years of history.
 */
export const RIM: [number, number][] = [
  [0.5, 1.94],
  [0.16, 2.0],
  [0.8, 1.84],
  [0.26, 1.62],
  [0.6, 1.54],
  ...Array.from({ length: 12 }, (_, k): [number, number] => {
    const a = Math.PI + (k % 2 ? 1 : -1) * Math.ceil((k + 1) / 2) * 0.24
    return [1.95 * Math.sin(a), 1.95 * Math.cos(a)]
  }),
]

/** Where details stand: as gateposts, a pair either side of the way in and a pair at the way out. */
const NOOKS: [number, number][] = [
  [-2.05, 0.8],
  [1.6, 1.4],
  [-0.65, 2.1],
  [1.95, 0.4],
]
// shortcut: details stop showing past this many; raise it if long-lived Islands look finished.
const MAX_DETAILS = 64
