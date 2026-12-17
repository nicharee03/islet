import type { Schemas } from '../../shared/api/client'
import {
  ISLAND_TIER_THRESHOLDS,
  islandDetails,
  islandTier,
  itemTier,
} from './tiers'

/** Wide screens turn the ring of Islands to run across, tall screens down. */
export type Layout = 'across' | 'down'

/** Which props an islet gets from the Island theme. An Island's Islet is always a harbour: 'last'. */
export type ZoneRole = 'first' | 'middle' | 'last' | null

/** One Stage's Zone: a Stage building on its Island's Islet. */
export type WorldZone = {
  stageId: number
  name: string
  /** The last Stage's building is the dock house, at the Islet's harbour. */
  last: boolean
  /** How built-up the Stage building is, from 0 to ITEM_TIERS - 1: by the Stage's position. */
  tier: number
  /** How many open Items the Stage holds. */
  open: number
  /** Where the building stands, in world units: x is screen right, z is screen down. */
  x: number
  y: number
  z: number
}

export type WorldIsland = {
  trackerId: number
  name: string
  /** The Tracker is archived: the Island keeps its growth but rests, unchanging. */
  dormant: boolean
  /** The Islet's centre: saved where the user moved it, or a free spot on a ring round Home. */
  x: number
  /** How high the Islet floats, so one Island never hides the next. */
  y: number
  z: number
  /** How grown the Island is, from its Milestones. */
  tier: number
  /** How much smaller than full size its Stage buildings are drawn, so they all fit. */
  scale: number
  /** Small extras earned beyond the top tier, round the Islet's rim. */
  details: { x: number; y: number; z: number }[]
  /** One per Stage, in Stage order. */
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

// How far each ring of Islands starts from the last, and the first from Home
export const ISLAND_SPACING = 14

type TrackerInput = Pick<
  Schemas['Tracker'],
  'id' | 'name' | 'archived_at' | 'stages' | 'milestones'
>
type ItemInput = Pick<Schemas['Item'], 'stage' | 'closed_at'>
type PositionInput = Schemas['IslandPosition']

export type WorldData = {
  trackers: TrackerInput[]
  items: ItemInput[]
  /** Islands the user has moved. The rest find a free spot. */
  positions?: PositionInput[]
  /** What Home grows from. Left out, Home is new. */
  home?: Schemas['Home']
}

/**
 * Turns tracking data into a render-ready World: one Island per Tracker, each one Islet with
 * a Stage building per Stage. Archived Trackers come out as Dormant Islands; deleted ones
 * simply aren't in the data.
 */
export function describeWorld(
  { trackers, items, positions = [], home = { milestones: 0 } }: WorldData,
  layout: Layout,
): World {
  const open = new Map<number | undefined, number>()
  for (const item of items)
    if (!item.closed_at) open.set(item.stage, (open.get(item.stage) ?? 0) + 1)
  const at = anchors(trackers, positions, layout)
  const islands = trackers.map((tracker) => {
    const anchor = at.get(tracker.id)!
    const stages = [...tracker.stages].sort((a, b) => a.position - b.position)
    const n = stages.length
    const spots = buildingSpots(n)
    return {
      trackerId: tracker.id,
      name: tracker.name,
      dormant: !!tracker.archived_at,
      ...anchor,
      tier: islandTier(tracker.milestones),
      scale: buildingScale(n),
      details: Array.from(
        { length: Math.min(islandDetails(tracker.milestones), MAX_DETAILS) },
        (_, k) => {
          // Round the rim by the golden angle, from the back right, clear of the buildings
          const a = 2.2 + k * 2.39996
          return {
            x: anchor.x + Math.sin(a) * DETAIL_RIM,
            y: anchor.y,
            z: anchor.z + Math.cos(a) * DETAIL_RIM,
          }
        },
      ),
      zones: stages.map((stage, i) => ({
        stageId: stage.id,
        name: stage.name,
        last: i === n - 1,
        tier: itemTier(i, n),
        open: open.get(stage.id) ?? 0,
        x: anchor.x + spots[i].x,
        // On the Islet's upper level where it stands there, so no building is sunk in it
        y: anchor.y + levelAt(tracker.id, 0, spots[i].x, spots[i].z),
        z: anchor.z + spots[i].z,
      })),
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
      stones: trailStones(HOME, island),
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
 * Where a trail's stones lie: from Home's rim to the rim of the Island's Islet, in a soft
 * bend. `moved` is how far the Island has been dragged since it was described, so the
 * trail can follow it. An Island right beside Home gets no stones.
 */
export function trailStones(
  home: Spot,
  islet: Spot,
  moved: { x: number; z: number } = { x: 0, z: 0 },
): Spot[] {
  const end = { x: islet.x + moved.x, y: islet.y, z: islet.z + moved.z }
  const length = Math.hypot(end.x - home.x, end.z - home.z)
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

// Six Islands to a ring, at these eighths of a turn, taken in opposite pairs so a few Islands
// balance around Home. They lean toward the screen's long side, so the World is wider than deep.
const RING = [0, 4, 1, 5, 3, 7]
/** Islands at the back float up to this much higher, those at the front as much lower, and each ring this much above the last, so one never hides the next. */
export const ISLAND_RISE = 3
/** The least sea between two Islands, and between an Island and Home, centre to centre. */
export const ISLAND_GAP = 10

/**
 * Islands sit in a ring round Home. An Island's place on the ring comes from its place among
 * the Trackers, so it keeps it, and its height, when moved, and a new Tracker moves no Island
 * already there. A moved Island stays where the user put it; each other one sits as close to
 * Home as leaves it clear of Home and of every Island placed before it. Six Islands make a
 * ring; the next ring starts further out and looks through the gaps of the last. The tall
 * layout turns the whole World a quarter, so the first Islands run down the screen.
 */
function anchors(
  trackers: TrackerInput[],
  positions: PositionInput[],
  layout: Layout,
) {
  const saved = new Map(positions.map((p) => [p.tracker, p]))
  type Flat = { x: number; z: number }
  const taken: Flat[] = [HOME, ...saved.values()]
  const free = (at: Flat) =>
    taken.every((b) => Math.hypot(at.x - b.x, at.z - b.z) >= ISLAND_GAP)
  const result = new Map<number, Spot>()
  trackers.forEach((t, i) => {
    const ring = Math.floor(i / RING.length)
    const angle =
      (RING[i % RING.length] / 8 +
        ring / 16 +
        (layout === 'across' ? 0 : 0.25)) *
      2 *
      Math.PI
    const y = (ring - Math.sin(angle)) * ISLAND_RISE
    const p = saved.get(t.id)
    if (p) return result.set(t.id, { x: p.x, y, z: p.z })
    for (let d = (ring + 1) * ISLAND_SPACING; ; d++) {
      const at = { x: Math.cos(angle) * d, z: Math.sin(angle) * d }
      if (free(at)) {
        taken.push(at)
        return result.set(t.id, { ...at, y })
      }
    }
  })
  return result
}

/**
 * How much smaller than full size an Islet's Stage buildings are drawn: a lone building is
 * the landmark it always was, and more of them are set smaller, so 1 to 8 all fit one Islet.
 */
export const buildingScale = (stages: number) =>
  stages <= 1 ? 1 : 1 / Math.sqrt(stages)

/**
 * How far a full-size Stage building reaches from its middle, extras aside: more at each
 * Item tier, as it is built up.
 */
export const buildingReach = (tier: number) => 1.05 + 0.18 * tier

/** Where the Islet's harbour is shrunk toward as its buildings shrink: the right rim. */
export const HARBOUR_RIM = 2.3
// The harbour pond at full size, relative to the islet's centre (see harbour in theme.ts)
const POND = { x: 0.8, r: 1.58 }

/**
 * Where an Islet's Stage buildings stand, relative to its centre, in Stage order. The last
 * Stage's dock house stands at the harbour, which keeps to the right rim and shrinks with the
 * buildings. The others run to it from the way in at the front left: across the Islet toward
 * the back, stepping aside in turn so each has ground of its own.
 */
export function buildingSpots(stages: number): { x: number; z: number }[] {
  if (stages < 1) return []
  const k = buildingScale(stages)
  const toHarbour = (x: number, z: number) => ({
    x: HARBOUR_RIM * (1 - k) + k * x,
    z: k * z,
  })
  const dock = toHarbour(...SPOTS[0])
  const m = stages - 1
  if (!m) return [dock]
  const from = { x: -1.4, z: 0.95 }
  // The land path ends short of the pond's bank
  const to = { x: toHarbour(POND.x - POND.r, 0).x - 0.65, z: -1.1 }
  const [dx, dz] = [to.x - from.x, to.z - from.z]
  const length = Math.hypot(dx, dz)
  const aside = Math.min(0.55, 0.15 * (m - 1))
  // Later Stages have bigger buildings: each step along is as long as the two it parts need
  const reach = Array.from({ length: m }, (_, i) =>
    buildingReach(itemTier(i, stages)),
  )
  const steps = reach.slice(1).map((r, i) => r + reach[i])
  const whole = steps.reduce((sum, step) => sum + step, 0)
  let along = 0
  return [
    ...reach.map((_, i) => {
      if (i) along += steps[i - 1]
      const t = m === 1 ? 0.5 : along / whole
      // The last one before the harbour steps to the back, clear of the pond
      const side = (m - 1 - i) % 2 ? 1 : -1
      return {
        x: from.x + dx * t + ((side * -dz) / length) * aside,
        z: from.z + dz * t + ((side * dx) / length) * aside,
      }
    }),
    dock,
  ]
}

// How far from the Islet's centre details stand: at its rim
const DETAIL_RIM = 2.05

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

/**
 * Where the one big building of an islet stands, relative to its centre: set back and to the
 * right, so the front left is open ground. On a harbour it is where the dock house stands,
 * and an Island's Islet shrinks that spot toward the rim with its harbour (see buildingSpots).
 */
export const SPOTS: [number, number][] = [[0.5, -0.35]]

// shortcut: details stop showing past this many; raise it if long-lived Islands look finished.
const MAX_DETAILS = 64
