import { describe, expect, it } from 'vitest'
import {
  ISLAND_TIER_THRESHOLDS,
  islandTier,
  ITEM_TIERS,
  MILESTONES_PER_DETAIL,
} from './tiers'
import {
  buildingReach,
  buildingScale,
  buildingSpots,
  describeWorld,
  HARBOUR_RIM,
  HOME,
  ISLAND_GAP,
  landThings,
  levelAt,
  raisedSpot,
  shelf,
  SPOTS,
  trailStones,
} from './describeWorld'

const tracker = (id: number, stageNames: string[], archived = false) => ({
  id,
  name: `Tracker ${id}`,
  milestones: 0,
  archived_at: archived ? '2026-12-12T00:00:00Z' : null,
  stages: stageNames.map((name, position) => ({
    id: id * 100 + position,
    name,
    position,
  })),
})
const stages = (n: number) => Array.from({ length: n }, (_, i) => `Stage ${i}`)
const item = (stage: number, closed = false) => ({
  stage,
  closed_at: closed ? '2026-12-12T00:00:00Z' : null,
})
const world = (
  trackers: ReturnType<typeof tracker>[],
  items: ReturnType<typeof item>[] = [],
  layout: 'across' | 'down' = 'across',
) => describeWorld({ trackers, items }, layout)

describe('describeWorld', () => {
  it('makes one Island per Tracker, one Islet each, with one Stage building per Stage in Stage order', () => {
    const t = tracker(1, ['Wishlist', 'Applied', 'Offer'])
    t.stages.reverse() // the API's order isn't trusted: position is

    const w = world([t, tracker(2, ['Idea', 'Done'])])

    expect(w.islands.map((i) => i.trackerId)).toEqual([1, 2])
    expect(w.islands[0].name).toBe('Tracker 1')
    expect(w.islands[0].zones.map((z) => z.name)).toEqual([
      'Wishlist',
      'Applied',
      'Offer',
    ])
    expect(w.islands[0].zones[0].stageId).toBe(100)
    // Every building stands on its Island's one Islet, not on an islet of its own
    for (const island of w.islands)
      for (const zone of island.zones)
        expect(Math.hypot(zone.x - island.x, zone.z - island.z)).toBeLessThan(
          2.1,
        )
  })

  it('builds each Stage building up by its Stage: lowest tier first, highest last, the last a dock house', () => {
    const zones = (n: number) => world([tracker(1, stages(n))]).islands[0].zones

    expect(zones(4).map((z) => z.tier)).toEqual([0, 1, 2, 3])
    expect(zones(8)[0].tier).toBe(0)
    expect(zones(8).at(-1)!.tier).toBe(ITEM_TIERS - 1)
    for (const n of [1, 3, 8])
      expect(zones(n).map((z) => z.last)).toEqual(
        Array.from({ length: n }, (_, i) => i === n - 1),
      )
  })

  it('counts the open Items each Stage holds, and leaves closed ones out', () => {
    const t = tracker(1, stages(3))

    const [island] = world(
      [t],
      [item(100), item(102), item(102), item(102, true), item(999)],
    ).islands

    expect(island.zones.map((z) => z.open)).toEqual([1, 0, 2])
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'fits %i Stage buildings on one Islet, none on another, set smaller as they grow in number',
    (n) => {
      const [island] = world([tracker(1, stages(n))]).islands
      const { zones, scale } = island

      expect(zones).toHaveLength(n)
      expect(scale).toBe(buildingScale(n))
      if (n > 1) expect(scale).toBeLessThan(buildingScale(n - 1))
      zones.forEach((a, i) =>
        zones.slice(i + 1).forEach((b) =>
          // Each keeps the ground its own size needs, clear of the next one's
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(
            (buildingReach(a.tier) + buildingReach(b.tier)) * scale,
          ),
        ),
      )
      // All but the dock house, which stands over its pond at the rim, keep off the edge
      for (const zone of zones.slice(0, -1))
        expect(
          Math.hypot(zone.x - island.x, zone.z - island.z) +
            buildingReach(zone.tier) * scale,
        ).toBeLessThan(2.4)
    },
  )

  it('runs the Stage buildings from the way in at the front left to the harbour at the right rim', () => {
    for (let n = 2; n <= 8; n++) {
      const spots = buildingSpots(n)
      // In at the front left
      expect(spots[0].x).toBeLessThan(-0.9)
      expect(spots[0].z).toBeGreaterThan(spots.at(-2)!.z - 0.01)
      // Stages read left to right: none steps back past the one two before it
      spots
        .slice(2)
        .forEach((spot, i) => expect(spot.x).toBeGreaterThan(spots[i].x))
      // The dock house is the furthest right, at the harbour
      expect(spots.at(-1)!.x).toBe(Math.max(...spots.map((spot) => spot.x)))
    }
  })

  it('keeps a lone Stage where the harbour always had its dock house, and shrinks the harbour to the right rim with more', () => {
    expect(buildingSpots(1)).toEqual([{ x: SPOTS[0][0], z: SPOTS[0][1] }])
    expect(buildingSpots(0)).toEqual([])
    const docks = [1, 2, 4, 8].map((n) => buildingSpots(n).at(-1)!)
    docks.slice(1).forEach((dock, i) => {
      expect(dock.x).toBeGreaterThan(docks[i].x)
      expect(dock.x).toBeLessThan(HARBOUR_RIM)
    })
  })

  it('stands a building on the upper level where the Islet has it there, never sunk in it', () => {
    for (const id of [1, 2, 3])
      for (const n of [3, 6, 8]) {
        const [island] = world([tracker(id, stages(n))]).islands
        for (const zone of island.zones)
          expect(zone.y - island.y).toBe(
            levelAt(id, 0, zone.x - island.x, zone.z - island.z),
          )
      }
  })

  it('keeps Archived Trackers as Dormant Islands, growth and all', () => {
    const archived = { ...tracker(2, stages(3), true), milestones: 40 }

    const w = world([tracker(1, stages(3)), archived])

    expect(w.islands.map((i) => [i.trackerId, i.dormant])).toEqual([
      [1, false],
      [2, true],
    ])
    expect(w.islands[1].tier).toBe(islandTier(40))
  })

  it('has no Island for a Tracker that is gone', () => {
    expect(
      world([tracker(1, stages(3))]).islands.map((i) => i.trackerId),
    ).toEqual([1])
  })

  const far = (p: { x: number; z: number }) => Math.hypot(p.x, p.z)
  /** The least distance between two Islands, Home counted as one. */
  const sea = (w: ReturnType<typeof world>) => {
    const all = [w.home, ...w.islands]
    return Math.min(
      ...all.flatMap((a, i) =>
        all.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z)),
      ),
    )
  }

  it.each(['across', 'down'] as const)(
    'rings Home with Islands, six to a ring, with no Islet on another or on Home (%s)',
    (layout) => {
      const sizes = [5, 3, 8, 5, 2, 6, 4, 7, 5, 1, 8, 8, 3]
      const w = world(
        sizes.map((n, i) => tracker(i + 1, stages(n))),
        [],
        layout,
      )

      expect(sea(w)).toBeGreaterThanOrEqual(ISLAND_GAP)
      // The first six each take their own direction, all as far from Home
      const ways = w.islands
        .slice(0, 6)
        .map((i) => Math.round((Math.atan2(i.z, i.x) / Math.PI) * 4))
      expect(new Set(ways).size).toBe(6)
      for (const island of w.islands.slice(1, 6))
        expect(far(island)).toBeCloseTo(far(w.islands[0]))
      // The seventh starts the next ring, further out, once the first is full
      for (const island of w.islands.slice(6, 12))
        expect(far(island)).toBeGreaterThan(far(w.islands[0]) + ISLAND_GAP)
      // And the thirteenth the ring after that
      expect(far(w.islands[12])).toBeGreaterThan(far(w.islands[6]) + ISLAND_GAP)
    },
  )

  it('floats Islands higher toward the back and ring by ring, and keeps every Island put when a Tracker is added', () => {
    const trackers = [1, 2, 3, 4, 5, 6, 7].map((id) => tracker(id, stages(4)))
    const w = world(trackers)
    const level = (i: (typeof w.islands)[number]) => i.y

    // The third Island sits to the front and floats lower than the first; the sixth, to
    // the back, higher
    expect(level(w.islands[2])).toBeLessThan(level(w.islands[0]) - 1)
    expect(level(w.islands[5])).toBeGreaterThan(level(w.islands[0]) + 1)
    // The seventh starts the next ring, higher than its neighbour on the first
    expect(level(w.islands[6])).toBeGreaterThan(level(w.islands[0]) + 1)

    const spots = (ts: typeof trackers) =>
      world(ts).islands.map((i) => [i.x, i.y, i.z])
    expect(spots(trackers).slice(0, 6)).toEqual(spots(trackers.slice(0, 6)))
  })

  it("grows Home from all the user's Milestones: a tier, then lotus lamps on its pond", () => {
    const home = (milestones: number) =>
      describeWorld({ trackers: [], items: [], home: { milestones } }, 'across')
        .home

    expect(world([]).home).toMatchObject({ tier: 0, details: [] })
    expect(ISLAND_TIER_THRESHOLDS.map((t) => home(t).tier)).toEqual([
      0, 1, 2, 3, 4,
    ])
    expect(home(149).details).toEqual([])
    // Three lamps at the top tier, one more per detail earned, up to what the pond holds
    expect(home(150).details).toHaveLength(3)
    expect(home(150 + 2 * MILESTONES_PER_DETAIL).details).toHaveLength(5)
    expect(home(100_000).details).toHaveLength(15)
    // Each floats on the pond, clear of the alcove in the middle and of the way in
    for (const lamp of home(100_000).details) {
      const reach = Math.hypot(lamp.x, lamp.z)
      expect(reach).toBeGreaterThan(1.8)
      expect(reach).toBeLessThan(2.7)
      expect(lamp.z > 1.2 && Math.abs(lamp.x) < 1).toBe(false)
    }
  })

  it('lays a trail of stones from Home to every Island, Dormant ones marked, following moved Islands', () => {
    const w = describeWorld(
      {
        trackers: [
          tracker(1, stages(3)),
          tracker(2, stages(3), true),
          tracker(3, stages(2)),
        ],
        items: [],
        positions: [{ tracker: 3, x: 40, z: -25 }],
      },
      'across',
    )

    expect(w.trails.map((t) => [t.trackerId, t.dormant])).toEqual([
      [1, false],
      [2, true],
      [3, false],
    ])
    for (const trail of w.trails) {
      const island = w.islands.find((i) => i.trackerId === trail.trackerId)!
      const reach = trail.stones.map((s) => Math.hypot(s.x, s.z))
      expect(trail.stones.length).toBeGreaterThan(0)
      // Each stone lies between Home's rim and the Island's Islet, further out in turn
      expect(reach).toEqual([...reach].sort((a, b) => a - b))
      expect(reach[0]).toBeGreaterThan(4)
      expect(reach.at(-1)).toBeLessThan(far(island) - 2)
    }
    // The moved Island's trail heads to where it was put
    const last = w.trails[2].stones.at(-1)!
    expect(last.x).toBeGreaterThan(20)
    expect(last.z).toBeLessThan(-10)
    expect(describeWorld({ trackers: [], items: [] }, 'down').trails).toEqual(
      [],
    )
  })

  it('moves a trail with its Island as it is dragged, with no stones once it is beside Home', () => {
    const home = { x: 0, y: 0, z: 0 }
    const islet = { x: 20, y: 1, z: 0 }

    const dragged = trailStones(home, islet, { x: 0, z: 30 })
    expect(dragged.at(-1)!.z).toBeGreaterThan(15)
    expect(trailStones(home, islet, { x: -14, z: 0 })).toEqual([])
    // A far-off Island's stones spread out instead of piling up
    expect(trailStones(home, islet, { x: 900, z: 0 })).toHaveLength(24)
  })

  it('has Home at the centre, even with no Trackers', () => {
    expect(world([]).home).toMatchObject(HOME)
    expect(world([tracker(1, stages(3))], [], 'down').home).toMatchObject(HOME)
  })

  it('puts a moved Island where it was saved, with its Stage buildings on it', () => {
    const at = (positions: { tracker: number; x: number; z: number }[]) =>
      describeWorld(
        { trackers: [tracker(1, stages(3))], items: [], positions },
        'across',
      ).islands[0]
    const [moved, free] = [at([{ tracker: 1, x: 40, z: -20 }]), at([])]

    expect([moved.x, moved.z]).toEqual([40, -20])
    // The buildings keep their places on the Islet, wherever it is
    moved.zones.forEach((zone, i) => {
      expect(zone.x - moved.x).toBeCloseTo(free.zones[i].x - free.x)
      expect(zone.z - moved.z).toBeCloseTo(free.zones[i].z - free.z)
    })
  })

  it('never puts a new Island over a moved one', () => {
    // Tracker 1 was moved onto the place on the ring Tracker 2 would take
    const w = describeWorld(
      {
        trackers: [tracker(1, stages(3)), tracker(2, stages(3))],
        items: [],
        positions: [{ tracker: 1, x: -14, z: 2 }],
      },
      'across',
    )

    expect(w.islands[0]).toMatchObject({ x: -14, z: 2 })
    expect(sea(w)).toBeGreaterThanOrEqual(ISLAND_GAP)
  })

  it('varies the pond shelf from islet to islet, the same each time', () => {
    const shelves = Array.from({ length: 40 }, (_, id) => shelf(id + 1, 1))
    expect(shelves).toEqual(shelves.map((_, id) => shelf(id + 1, 1)))
    expect(new Set(shelves.map((s) => s.pond)).size).toBe(2)
    expect(new Set(shelves.map((s) => s.a)).size).toBeGreaterThan(2)
    // Never on the right, where the way out is
    expect(shelves.every((s) => s.x < 0)).toBe(true)
  })

  it('keeps the last islet flat, as a harbour: its building is never on an upper level', () => {
    const ids = Array.from({ length: 40 }, (_, id) => id + 1)
    // Elsewhere, about half the islets with a building raise it
    expect(
      ids.some((id) => raisedSpot(id, landThings('middle', 1)) === 0),
    ).toBe(true)
    expect(ids.every((id) => raisedSpot(id, landThings('last', 1)) < 0)).toBe(
      true,
    )
  })

  it("grows an Island by its Milestones, and stands extra details round its Islet's rim", () => {
    const t = (milestones: number) => ({ ...tracker(1, stages(4)), milestones })

    const fresh = world([t(0)]).islands[0]
    const top = world([t(ISLAND_TIER_THRESHOLDS.at(-1)!)]).islands[0]
    const beyond = world([t(ISLAND_TIER_THRESHOLDS.at(-1)! + 60)]).islands[0]

    expect(fresh.tier).toBe(0)
    expect(fresh.details).toEqual([])
    expect(top.tier).toBe(ISLAND_TIER_THRESHOLDS.length - 1)
    expect(top.details).toEqual([])
    expect(beyond.details).toHaveLength(6)
    for (const detail of beyond.details)
      expect(Math.hypot(detail.x - beyond.x, detail.z - beyond.z)).toBeCloseTo(
        2.05,
      )
    // Each at a place of its own
    expect(
      new Set(beyond.details.map((d) => `${d.x.toFixed(1)} ${d.z.toFixed(1)}`))
        .size,
    ).toBe(6)
  })
})
