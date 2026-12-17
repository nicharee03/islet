import { describe, expect, it } from 'vitest'
import {
  ISLAND_TIER_THRESHOLDS,
  islandTier,
  MILESTONES_PER_DETAIL,
} from './tiers'
import {
  CLUSTER_THRESHOLD,
  PLATFORM,
  describeWorld,
  HOME,
  ISLAND_GAP,
  isletHeight,
  landThings,
  raisedSpot,
  shelf,
  SPOTS,
  trailStones,
  ZONE_SPACING,
} from './describeWorld'

const tracker = (id: number, stageNames: string[], archived = false) => ({
  id,
  name: `Tracker ${id}`,
  milestones: 0,
  archived_at: archived ? '2026-12-12T00:00:00Z' : null,
  fields: [] as {
    id: number
    name: string
    type: 'text' | 'number'
    choices: string[]
    position: number
  }[],
  outcomes: [
    { id: 1, label: 'Offer accepted', kind: 'positive' as const, position: 0 },
    { id: 2, label: 'Rejected', kind: 'negative' as const, position: 1 },
    { id: 3, label: 'Withdrawn', kind: 'neutral' as const, position: 2 },
  ],
  stages: stageNames.map((name, position) => ({
    id: id * 100 + position,
    name,
    position,
  })),
})
const stages = (n: number) => Array.from({ length: n }, (_, i) => `Stage ${i}`)
const item = (id: number, stage: number, closed = false, outcome = 2) => ({
  id,
  title: `Item ${id}`,
  stage,
  closed_at: closed ? '2026-12-12T00:00:00Z' : null,
  outcome: closed ? outcome : null,
  values: {} as Record<string, unknown>,
})
const world = (
  trackers: ReturnType<typeof tracker>[],
  items: ReturnType<typeof item>[] = [],
  layout: 'across' | 'down' = 'across',
  tasks: { item: number; title: string; day: string }[] = [],
) => describeWorld({ trackers, items, tasks }, layout)

describe('describeWorld', () => {
  it('floats islets at different heights, with their Items and features on them', () => {
    const t = tracker(1, stages(5))

    const [island] = world(
      [t],
      [item(1, 100), item(2, 103), item(3, 103, true)],
    ).islands

    const heights = island.zones.map((z) => z.y)
    expect(new Set(heights).size).toBeGreaterThan(1)
    for (const y of heights) expect(Math.abs(y)).toBeLessThanOrEqual(1.8)
    expect(world([t]).islands[0].zones.map((z) => z.y)).toEqual(heights)
    for (const zone of island.zones)
      for (const thing of [...zone.objects, ...zone.features])
        expect([zone.y, zone.y + PLATFORM]).toContain(thing.y)
  })

  it('stands the building on the upper level on some islets and the lower on others', () => {
    const t = tracker(1, ['A', 'B', 'C', 'D', 'E', 'F'])
    const zones = world(
      [t],
      t.stages.map((s, k) => item(k + 1, s.id)),
    ).islands[0].zones
    const lifts = new Set(
      zones.map((z) => Math.round((z.objects[0].y - z.y) * 100) / 100),
    )
    expect(lifts).toEqual(new Set([0, PLATFORM]))
  })

  it('makes one Island per Tracker and one Zone per Stage, in Stage order', () => {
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

  it.each([3, 4, 5, 6, 7, 8])(
    'lays %i Zones out evenly, centred, one step apart',
    (n) => {
      for (const layout of ['across', 'down'] as const) {
        const [island] = world([tracker(1, stages(n))], [], layout).islands
        // Measured from the Island's own spot, wherever the layout put it
        const along = island.zones.map((z) =>
          layout === 'across' ? z.x - island.x : z.z - island.z,
        )
        const aside = island.zones.map((z) =>
          layout === 'across' ? z.z - island.z : z.x - island.x,
        )

        expect(along[0]).toBeCloseTo(-along[n - 1])
        along
          .slice(1)
          .forEach((v, i) => expect(v - along[i]).toBeCloseTo(ZONE_SPACING))
        aside.forEach((v) => expect(Math.abs(v)).toBeLessThan(ZONE_SPACING / 2))
      }
    },
  )

  const far = (p: { x: number; z: number }) => Math.hypot(p.x, p.z)
  /** The least distance between islets of different Islands, Home counted as one. */
  const sea = (w: ReturnType<typeof world>) => {
    const groups = [[w.home], ...w.islands.map((i) => i.zones)]
    return Math.min(
      ...groups.flatMap((g, i) =>
        groups
          .slice(i + 1)
          .flat()
          .flatMap((b) => g.map((a) => Math.hypot(a.x - b.x, a.z - b.z))),
      ),
    )
  }

  it.each(['across', 'down'] as const)(
    'points every Island away from Home, first Zone nearest, in a ring of six (%s)',
    (layout) => {
      const sizes = [5, 3, 8, 5, 2, 6, 4, 7, 5]
      const w = world(
        sizes.map((n, i) => tracker(i + 1, stages(n))),
        [],
        layout,
      )

      for (const { zones } of w.islands)
        zones
          .slice(1)
          .forEach((z, k) => expect(far(z)).toBeGreaterThan(far(zones[k])))
      expect(sea(w)).toBeGreaterThanOrEqual(ISLAND_GAP)
      // The first six each take their own direction
      const ways = w.islands
        .slice(0, 6)
        .map((i) => Math.round((Math.atan2(i.z, i.x) / Math.PI) * 4))
      expect(new Set(ways).size).toBe(6)
      // The seventh starts the next ring, further out than the first
      expect(far(w.islands[6].zones[0])).toBeGreaterThan(
        far(w.islands[0].zones[0]) + ISLAND_GAP,
      )
    },
  )

  it('floats Islands higher toward the back and ring by ring, and keeps every Island put when a Tracker is added', () => {
    const trackers = [1, 2, 3, 4, 5, 6, 7].map((id) => tracker(id, stages(4)))
    const w = world(trackers)
    const level = (i: (typeof w.islands)[number]) =>
      i.zones[0].y - isletHeight(i.zones[0].stageId)

    // The third Island points to the front and floats lower than the first; the sixth, to
    // the back, higher
    expect(level(w.islands[2])).toBeLessThan(level(w.islands[0]) - 1)
    expect(level(w.islands[5])).toBeGreaterThan(level(w.islands[0]) + 1)
    // The seventh starts the next ring, higher than its neighbour on the first
    expect(level(w.islands[6])).toBeGreaterThan(level(w.islands[0]) + 1)

    const spots = (ts: typeof trackers) =>
      world(ts).islands.map((i) => i.zones.map((z) => [z.x, z.y, z.z]))
    expect(spots(trackers).slice(0, 6)).toEqual(spots(trackers.slice(0, 6)))
  })

  it("grows Home from all the user's Milestones: a tier, then lotus lamps on its pond", () => {
    const home = (milestones: number) =>
      describeWorld(
        { trackers: [], items: [], tasks: [], home: { milestones } },
        'across',
      ).home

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
        tasks: [],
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
      const nearest = Math.min(...island.zones.map((z) => Math.hypot(z.x, z.z)))
      const reach = trail.stones.map((s) => Math.hypot(s.x, s.z))
      expect(trail.stones.length).toBeGreaterThan(0)
      // Each stone lies between Home's rim and the Island's nearest islet, further out in turn
      expect(reach).toEqual([...reach].sort((a, b) => a - b))
      expect(reach[0]).toBeGreaterThan(4)
      expect(reach.at(-1)).toBeLessThan(nearest - 2)
    }
    // The moved Island's trail heads to where it was put
    const last = w.trails[2].stones.at(-1)!
    expect(last.x).toBeGreaterThan(20)
    expect(last.z).toBeLessThan(-10)
    expect(
      describeWorld({ trackers: [], items: [], tasks: [] }, 'down').trails,
    ).toEqual([])
  })

  it('moves a trail with its Island as it is dragged, with no stones once it is beside Home', () => {
    const home = { x: 0, y: 0, z: 0 }
    const zones = [
      { x: 20, y: 1, z: 0 },
      { x: 26, y: 0, z: 0 },
    ]

    const dragged = trailStones(home, zones, { x: 0, z: 30 })
    expect(dragged.at(-1)!.z).toBeGreaterThan(15)
    expect(trailStones(home, zones, { x: -14, z: 0 })).toEqual([])
    // A far-off Island's stones spread out instead of piling up
    expect(trailStones(home, zones, { x: 900, z: 0 })).toHaveLength(24)
  })

  it('has Home at the centre, even with no Trackers', () => {
    expect(world([]).home).toMatchObject(HOME)
    expect(world([tracker(1, stages(3))], [], 'down').home).toMatchObject(HOME)
  })

  it('puts a moved Island where it was saved, with its Zones around it', () => {
    const w = describeWorld(
      {
        trackers: [tracker(1, stages(3))],
        items: [],
        tasks: [],
        positions: [{ tracker: 1, x: 40, z: -20 }],
      },
      'across',
    )

    expect([w.islands[0].x, w.islands[0].z]).toEqual([40, -20])
    expect(w.islands[0].zones.map((z) => z.x)).toEqual([
      40 - ZONE_SPACING,
      40,
      40 + ZONE_SPACING,
    ])
  })

  it('never puts a new Island over a moved one', () => {
    // Tracker 1 was moved onto the spoke Tracker 2 would take
    const w = describeWorld(
      {
        trackers: [tracker(1, stages(3)), tracker(2, stages(3))],
        items: [],
        tasks: [],
        positions: [{ tracker: 1, x: -20, z: 2 }],
      },
      'across',
    )

    expect(w.islands[0]).toMatchObject({ x: -20, z: 2 })
    expect(sea(w)).toBeGreaterThanOrEqual(ISLAND_GAP)
  })

  it('gives the first, middle and last Zones their roles, whatever the Stages are called', () => {
    const roles = (n: number) =>
      world([tracker(1, stages(n))], [], 'across').islands[0].zones.map(
        (z) => z.role,
      )

    expect(roles(3)).toEqual(['first', 'middle', 'last'])
    expect(roles(6)).toEqual(['first', null, 'middle', null, null, 'last'])
    expect(roles(2)).toEqual(['first', 'last'])
  })

  it("puts each open Item on its Stage's islet, once, and leaves closed Items out", () => {
    const t = tracker(1, ['Wishlist', 'Applied'])

    const [island] = world(
      [t],
      [item(3, 101), item(1, 100), item(2, 100), item(4, 100, true)],
      'across',
    ).islands

    const [wishlist, applied] = island.zones
    expect(wishlist.objects.map((o) => o.itemId)).toEqual([1])
    expect(wishlist.cluster?.count).toBe(1)
    expect(applied.objects.map((o) => o.itemId)).toEqual([3])
    expect(applied.objects[0].title).toBe('Item 3')
    for (const zone of island.zones)
      for (const o of zone.objects)
        expect(Math.hypot(o.x - zone.x, o.z - zone.z)).toBeLessThanOrEqual(1.7)
    expect(wishlist.objects[0]).not.toEqual(
      expect.objectContaining({
        x: wishlist.cluster!.x,
        z: wishlist.cluster!.z,
      }),
    )
  })

  it('gives every object its own spot until the islet is full', () => {
    expect(new Set(SPOTS.map(String)).size).toBe(SPOTS.length)
    expect(SPOTS.length).toBeGreaterThan(CLUSTER_THRESHOLD)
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

  it('shows every Item in a Zone at the threshold, and gathers the rest into a Cluster above it', () => {
    const t = tracker(1, ['Wishlist'])
    const items = (n: number) =>
      Array.from({ length: n }, (_, k) => item(k + 1, 100))

    const at = world([t], items(CLUSTER_THRESHOLD)).islands[0].zones[0]
    const over = world([t], items(CLUSTER_THRESHOLD + 1)).islands[0].zones[0]
    const many = world([t], items(50)).islands[0].zones[0]

    expect(at.objects).toHaveLength(CLUSTER_THRESHOLD)
    expect(at.cluster).toBeNull()
    expect(over.objects).toHaveLength(CLUSTER_THRESHOLD)
    expect(over.cluster?.count).toBe(1)
    expect(many.objects.length + many.cluster!.count).toBe(50)
    const spots = [...many.objects, many.cluster!].map((o) => `${o.x},${o.z}`)
    expect(new Set(spots).size).toBe(spots.length)
  })

  it('sums up an Item with its first filled-in Fields and its next dated Task', () => {
    const t = tracker(1, ['Wishlist'])
    t.fields = [
      { id: 3, name: 'Notes', type: 'text', choices: [], position: 2 },
      { id: 1, name: 'Company', type: 'text', choices: [], position: 0 },
      { id: 2, name: 'Salary', type: 'number', choices: [], position: 1 },
    ]
    const acme = {
      ...item(1, 100),
      values: { 1: 'Acme', 2: null, 3: 'Remote' },
    }
    const tasks = [
      { item: 1, title: 'Send CV', day: '2027-01-05' },
      { item: 1, title: 'Follow up', day: '2027-01-09' },
    ]

    const [object] = world([t], [acme, item(2, 100)], 'across', tasks)
      .islands[0].zones[0].objects

    expect(object.summary).toEqual({
      fields: [
        { name: 'Company', value: 'Acme' },
        { name: 'Notes', value: 'Remote' },
      ],
      nextTask: { title: 'Send CV', day: '2027-01-05' },
    })
  })

  it('builds each Item up by its Stage: lowest tier first, highest last', () => {
    const t = tracker(1, stages(5))
    const items = t.stages.map((stage, k) => item(k + 1, stage.id))

    const tiers = world([t], items).islands[0].zones.map(
      (z) => z.objects[0].tier,
    )

    expect(tiers).toEqual([0, 1, 2, 2, 3])
  })

  it('turns each closed Item into a feature by its Outcome, at the Stage it reached', () => {
    const t = tracker(1, ['Wishlist', 'Interview', 'Offer'])
    const items = [
      item(1, 102, true, 1), // accepted at Offer
      item(2, 101, true, 2), // rejected at Interview
      item(3, 100, true, 3), // withdrawn at Wishlist
      item(4, 101),
    ]

    const zones = world([t], items).islands[0].zones

    expect(
      zones.map((z) => z.features.map((f) => [f.itemId, f.kind, f.outcome])),
    ).toEqual([
      [[3, 'garden', 'Withdrawn']],
      [[2, 'garden', 'Rejected']],
      [[1, 'landmark', 'Offer accepted']],
    ])
    expect(zones[1].objects.map((o) => o.itemId)).toEqual([4])
    for (const zone of zones)
      for (const f of zone.features)
        for (const o of zone.objects)
          expect(Math.hypot(f.x - o.x, f.z - o.z)).toBeGreaterThan(0.1)
  })

  it('grows an Island by its Milestones, and spreads extra details over its islets', () => {
    const t = (milestones: number) => ({ ...tracker(1, stages(4)), milestones })

    const fresh = world([t(0)]).islands[0]
    const top = world([t(ISLAND_TIER_THRESHOLDS.at(-1)!)]).islands[0]
    const beyond = world([t(ISLAND_TIER_THRESHOLDS.at(-1)! + 60)]).islands[0]

    expect(fresh.tier).toBe(0)
    expect(fresh.details).toEqual([])
    expect(top.tier).toBe(ISLAND_TIER_THRESHOLDS.length - 1)
    expect(top.details).toEqual([])
    expect(beyond.details).toHaveLength(6)
    const near = (d: { x: number; z: number }) =>
      beyond.zones.findIndex((z) => Math.hypot(d.x - z.x, d.z - z.z) < 2.3)
    expect(new Set(beyond.details.map(near))).toEqual(new Set([0, 1, 2, 3]))
  })
})
