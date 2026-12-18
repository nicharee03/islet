import { describe, expect, it } from 'vitest'
import {
  ISLAND_TIER_THRESHOLDS,
  islandTier,
  ITEM_TIERS,
  MILESTONES_PER_DETAIL,
} from './tiers'
import {
  buildingReach,
  describeWorld,
  HOME,
  ISLAND_GAP,
  isletDesign,
  isletRim,
  landThings,
  raisedSpot,
  shelf,
  stagePlots,
  trailStones,
} from './describeWorld'
import { designs, ground, SIZES, wet } from './terrain'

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
      for (const zone of island.zones) {
        const [dx, dz] = [zone.x - island.x, zone.z - island.z]
        expect(Math.hypot(dx, dz)).toBeLessThan(
          isletRim(island.design, Math.atan2(dx, dz)),
        )
      }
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

  it('gives an Island the terrain for its number of Stages, one of the two for that size', () => {
    const role = (id: number, n: number) => designs[isletDesign(id, n)].role
    for (const id of [1, 2]) {
      for (const n of [1, 2, 3]) expect(role(id, n)).toMatch(/^Small/)
      for (const n of [4, 5, 6]) expect(role(id, n)).toMatch(/^Medium/)
      for (const n of [7, 8]) expect(role(id, n)).toMatch(/^Large/)
    }
    for (const n of [2, 5, 8])
      expect(isletDesign(1, n)).not.toBe(isletDesign(2, n))
    expect(world([tracker(7, stages(5))]).islands[0].design).toBe(
      isletDesign(7, 5),
    )
  })

  describe.each([1, 2])('on the terrain of Tracker %i', (id) => {
    it.each([1, 2, 3, 4, 5, 6, 7, 8])(
      'stands %i Stage buildings each on a plot of its own, on dry ground, as big as its ground allows',
      (n) => {
        const [island] = world([tracker(id, stages(n))]).islands
        const design = designs[island.design]
        const plots = stagePlots(island.design, n)

        expect(island.zones).toHaveLength(n)
        expect(new Set(plots).size).toBe(n)
        island.zones.forEach((zone, i) => {
          const [x, z, size] = plots[i]
          expect(zone.x - island.x).toBeCloseTo(x)
          expect(zone.z - island.z).toBeCloseTo(z)
          expect(zone.y - island.y).toBeCloseTo(ground(design, x, z))
          expect(wet(design, x, z)).toBe(0)
          // The building fills its plot at least, and grows past it only on dry ground
          const far = buildingReach(zone.tier) * zone.scale
          expect(far).toBeGreaterThanOrEqual(SIZES[size] - 1e-9)
          expect(far).toBeLessThanOrEqual(1.6 * SIZES[size] + 1e-9)
          // The dock house alone may reach over its pond, on a deck
          if (i === n - 1) return
          for (let a = 0; a < 6.28; a += 0.4)
            expect(
              wet(design, x + Math.cos(a) * far, z + Math.sin(a) * far),
            ).toBe(0)
        })
        island.zones.forEach((a, i) =>
          island.zones
            .slice(i + 1)
            .forEach((b) =>
              expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(
                buildingReach(a.tier) * a.scale +
                  buildingReach(b.tier) * b.scale,
              ),
            ),
        )
      },
    )

    it('takes plots in the order the path climbs them, the dock house always at the harbour', () => {
      for (let n = 1; n <= 8; n++) {
        const design = isletDesign(id, n)
        const all = designs[design].plots
        const at = stagePlots(design, n).map((plot) => all.indexOf(plot))

        expect(at).toEqual([...at].sort((a, b) => a - b))
        expect(at.at(-1)).toBe(all.length - 1)
        // With more than one Stage, the one before the last has the summit
        if (n > 1) expect(at.at(-2)).toBe(all.length - 2)
      }
      expect(stagePlots(isletDesign(id, 8), 0)).toEqual([])
    })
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
      expect(reach.at(-1)).toBeLessThan(far(island) - 1.5)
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
    const islet = { x: 20, y: 1, z: 0, design: 0 }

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
    for (const detail of beyond.details) {
      const [dx, dz] = [detail.x - beyond.x, detail.z - beyond.z]
      // On dry land just inside the rim
      expect(Math.hypot(dx, dz)).toBeCloseTo(
        isletRim(beyond.design, Math.atan2(dx, dz)) * 0.9,
      )
      expect(wet(designs[beyond.design], dx, dz)).toBe(0)
    }
    // Each at a place of its own
    expect(
      new Set(beyond.details.map((d) => `${d.x.toFixed(1)} ${d.z.toFixed(1)}`))
        .size,
    ).toBe(6)
  })
})
