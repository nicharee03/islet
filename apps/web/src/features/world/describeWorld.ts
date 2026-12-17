import type { Schemas } from '../../shared/api/client'
import { designs, ground, R, reach, rim, SIZES, stretch, wet } from './terrain'
import {
  ISLAND_TIER_THRESHOLDS,
  islandDetails,
  islandTier,
  itemTier,
} from './tiers'

/** Wide screens turn the ring of Islands to run across, tall screens down. */
export type Layout = 'across' | 'down'

/** Which props a Zone view's islet gets from the Island theme, by its Stage's position. */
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
  /** How much smaller than full size the building is drawn, so it fits the ground it has. */
  scale: number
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
  /** Which terrain design its Islet's ground is: an index into `designs` (see terrain.ts). */
  design: number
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
    const design = isletDesign(tracker.id, n)
    const ground_ = designs[design]
    const plots = stagePlots(design, n)
    return {
      trackerId: tracker.id,
      name: tracker.name,
      dormant: !!tracker.archived_at,
      ...anchor,
      tier: islandTier(tracker.milestones),
      design,
      details: detailSpots(
        design,
        Math.min(islandDetails(tracker.milestones), MAX_DETAILS),
      ).map((spot) => ({
        x: anchor.x + spot.x,
        y: anchor.y + ground(ground_, spot.x, spot.z),
        z: anchor.z + spot.z,
      })),
      zones: stages.map((stage, i) => {
        const [x, z] = plots[i]
        const tier = itemTier(i, n)
        return {
          stageId: stage.id,
          name: stage.name,
          last: i === n - 1,
          tier,
          open: open.get(stage.id) ?? 0,
          scale: buildingRoom(design, plots, i) / buildingReach(tier),
          x: anchor.x + x,
          // On its plot, which is level ground at whatever height the terrain has there
          y: anchor.y + ground(ground_, x, z),
          z: anchor.z + z,
        }
      }),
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

/** Home's rim from its centre, and how far clear of an Islet's rim a trail ends. */
const HOME_RIM = 4.2
const RIM_CLEAR = 0.4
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
  islet: Spot & { design: number },
  moved: { x: number; z: number } = { x: 0, z: 0 },
): Spot[] {
  const end = { x: islet.x + moved.x, y: islet.y, z: islet.z + moved.z }
  const length = Math.hypot(end.x - home.x, end.z - home.z)
  // The Islet's rim on the side that faces Home
  const rimAt =
    isletRim(islet.design, Math.atan2(home.x - end.x, home.z - end.z)) +
    RIM_CLEAR
  const span = length - HOME_RIM - rimAt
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
 * How far a full-size Stage building reaches from its middle, extras aside: more at each
 * Item tier, as it is built up. A building is drawn as much smaller as fits its plot.
 */
export const buildingReach = (tier: number) => 1.05 + 0.18 * tier

/**
 * Which terrain design an Island's Islet takes. Its size comes from the Stage count: small
 * for 1 to 3 Stages, medium for 4 to 6, large for 7 or 8. There are two designs of each
 * size, and the Tracker picks one, so Islands of a size differ and each keeps its own.
 */
export function isletDesign(trackerId: number, stages: number) {
  const size = stages <= 3 ? 0 : stages <= 6 ? 1 : 2
  return size * 2 + (trackerId % 2)
}

/**
 * The plots an Islet's Stage buildings stand on, in Stage order: [x, z, size] from its centre.
 * A design has a plot for every Stage its size can hold. With fewer Stages the last still
 * takes the last plot, the harbour's, and the Stage before it the highest ground, the plot
 * before the harbour; the Stages before that are spread evenly over the plots on the way up.
 * shortcut: a Tracker with more than 8 Stages gets no plot past the eighth; the API allows
 * 1 to 8.
 */
export function stagePlots(design: number, stages: number) {
  const { plots } = designs[design]
  const land = plots.length - 1
  const n = Math.min(stages, plots.length)
  return [
    ...Array.from(
      { length: n - 1 },
      (_, k) => plots[Math.round(((k + 1) * land) / (n - 1)) - 1],
    ),
    ...(n > 0 ? [plots[land]] : []),
  ]
}

/** A building grows to at most this many times its plot, so none dwarfs its neighbours. */
const MAX_GROW = 1.6

/**
 * How far a Stage building may reach from the middle of its plot: at least the plot, and
 * past it for as long as the ground stays dry and inside the rim, its middle stays level,
 * and it keeps clear of the other buildings on the Islet. Fewer Stages leave more room.
 * The last Stage's dock house stands on a deck over its pond, so water does not stop it.
 */
export function buildingRoom(
  design: number,
  plots: number[][],
  i: number,
): number {
  const d = designs[design]
  const [x, z, size] = plots[i]
  const level = ground(d, x, z)
  const dock = i === plots.length - 1
  // Its share of the way to each neighbour, by plot size, less a gap
  const most = Math.min(
    MAX_GROW * SIZES[size],
    ...plots
      .filter((_, j) => j !== i)
      .map(
        ([ox, oz, os]) =>
          (Math.hypot(ox - x, oz - z) * SIZES[size]) /
            (SIZES[size] + SIZES[os]) -
          0.03,
      ),
  )
  let room = SIZES[size]
  for (let r = room + 0.02; r <= most; r += 0.02) {
    const fits = Array.from({ length: 32 }, (_, k) => (k * Math.PI) / 16).every(
      (a) => {
        const [dx, dz] = [Math.cos(a), Math.sin(a)]
        return (
          // A little bank is left between a wall and the water
          (dock || wet(d, x + dx * (r + 0.05), z + dz * (r + 0.05)) === 0) &&
          reach(d, x + dx * r, z + dz * r) <= 0.97 &&
          // The walls stand on level ground; only the eaves and extras may hang past a step
          Math.abs(ground(d, x + 0.7 * r * dx, z + 0.7 * r * dz) - level) < 0.05
        )
      },
    )
    if (!fits) break
    room = r
  }
  return room
}

/** How far an Islet's rim is from its centre, in the direction at angle `a` (0 is the front). */
export function isletRim(design: number, a: number) {
  const d = designs[design]
  const [sx, sz] = stretch(d)
  const [ux, uz] = [Math.sin(a) / sx, Math.cos(a) / sz]
  return rim(Math.atan2(ux, uz), d) / Math.hypot(ux, uz)
}

/** How far across and how deep an Islet's ground is, at its widest. */
export function isletSpan(design: number) {
  const [sx, sz] = stretch(designs[design])
  return { x: 2 * R * sx, z: 2 * R * sz }
}

/**
 * Where details stand on an Islet, from its centre: just inside the rim, round it by the
 * golden angle from the back right, on dry ground clear of every plot.
 */
function detailSpots(design: number, count: number) {
  const d = designs[design]
  const out: { x: number; z: number }[] = []
  // shortcut: gives up after this many turns round a crowded rim, with fewer details shown.
  for (let k = 0; out.length < count && k < count * 4 + 8; k++) {
    const a = 2.2 + k * 2.39996
    const far = isletRim(design, a) * 0.9
    const [x, z] = [Math.sin(a) * far, Math.cos(a) * far]
    if (
      wet(d, x, z) === 0 &&
      d.plots.every(
        ([px, pz, size]) => Math.hypot(px - x, pz - z) > SIZES[size] + 0.15,
      )
    )
      out.push({ x, z })
  }
  return out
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

/**
 * Where the one big building of an islet stands, relative to its centre: set back and to the
 * right, so the front left is open ground. On a harbour it is where the dock house stands.
 */
export const SPOTS: [number, number][] = [[0.5, -0.35]]

// shortcut: details stop showing past this many; raise it if long-lived Islands look finished.
const MAX_DETAILS = 64
