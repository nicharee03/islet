import { describe, expect, it } from 'vitest'
import {
  describeWorld,
  ISLAND_SPACING,
  SPOTS,
  ZONE_SPACING,
} from './describeWorld'

const tracker = (id: number, stageNames: string[], archived = false) => ({
  id,
  name: `Tracker ${id}`,
  archived_at: archived ? '2026-12-12T00:00:00Z' : null,
  stages: stageNames.map((name, position) => ({
    id: id * 100 + position,
    name,
    position,
  })),
})
const stages = (n: number) => Array.from({ length: n }, (_, i) => `Stage ${i}`)

describe('describeWorld', () => {
  it('makes one Island per Tracker and one Zone per Stage, in Stage order', () => {
    const t = tracker(1, ['Wishlist', 'Applied', 'Offer'])
    t.stages.reverse() // the API's order isn't trusted: position is

    const world = describeWorld([t, tracker(2, ['Idea', 'Done'])], [], 'across')

    expect(world.islands.map((i) => i.trackerId)).toEqual([1, 2])
    expect(world.islands[0].name).toBe('Tracker 1')
    expect(world.islands[0].zones.map((z) => z.name)).toEqual([
      'Wishlist',
      'Applied',
      'Offer',
    ])
    expect(world.islands[0].zones[0].stageId).toBe(100)
  })

  it('leaves out Archived Trackers', () => {
    const world = describeWorld(
      [tracker(1, stages(3)), tracker(2, stages(3), true)],
      [],
      'across',
    )

    expect(world.islands.map((i) => i.trackerId)).toEqual([1])
  })

  it.each([3, 4, 5, 6, 7, 8])(
    'lays %i Zones out evenly, centred, one step apart',
    (n) => {
      for (const layout of ['across', 'down'] as const) {
        const [island] = describeWorld(
          [tracker(1, stages(n))],
          [],
          layout,
        ).islands
        const along = island.zones.map((z) => (layout === 'across' ? z.x : z.z))
        const aside = island.zones.map((z) => (layout === 'across' ? z.z : z.x))

        expect(along[0]).toBeCloseTo(-along[n - 1])
        along
          .slice(1)
          .forEach((v, i) => expect(v - along[i]).toBe(ZONE_SPACING))
        aside.forEach((v) => expect(Math.abs(v)).toBeLessThan(ZONE_SPACING / 2))
      }
    },
  )

  it('stacks Islands the other way from their Zones, without overlap', () => {
    const trackers = [tracker(1, stages(3)), tracker(2, stages(8))]

    const across = describeWorld(trackers, [], 'across').islands
    const down = describeWorld(trackers, [], 'down').islands

    const rowOf = (zones: { z: number }[]) =>
      zones.reduce((s, z) => s + z.z, 0) / zones.length
    expect(rowOf(across[1].zones) - rowOf(across[0].zones)).toBeCloseTo(
      ISLAND_SPACING,
      0,
    )
    const colOf = (zones: { x: number }[]) =>
      zones.reduce((s, z) => s + z.x, 0) / zones.length
    expect(colOf(down[1].zones) - colOf(down[0].zones)).toBeCloseTo(
      ISLAND_SPACING,
      0,
    )
  })

  it('gives the first, middle and last Zones their roles, whatever the Stages are called', () => {
    const roles = (n: number) =>
      describeWorld([tracker(1, stages(n))], [], 'across').islands[0].zones.map(
        (z) => z.role,
      )

    expect(roles(3)).toEqual(['first', 'middle', 'last'])
    expect(roles(6)).toEqual(['first', null, 'middle', null, null, 'last'])
    expect(roles(2)).toEqual(['first', 'last'])
  })

  it("puts each open Item on its Stage's islet, once, and leaves closed Items out", () => {
    const t = tracker(1, ['Wishlist', 'Applied'])
    const item = (id: number, stage: number, closed = false) => ({
      id,
      title: `Item ${id}`,
      stage,
      closed_at: closed ? '2026-12-12T00:00:00Z' : null,
    })

    const [island] = describeWorld(
      [t],
      [item(3, 101), item(1, 100), item(2, 100), item(4, 100, true)],
      'across',
    ).islands

    const [wishlist, applied] = island.zones
    expect(wishlist.objects.map((o) => o.itemId)).toEqual([1, 2])
    expect(applied.objects.map((o) => o.itemId)).toEqual([3])
    expect(applied.objects[0].title).toBe('Item 3')
    for (const zone of island.zones)
      for (const o of zone.objects)
        expect(Math.hypot(o.x - zone.x, o.z - zone.z)).toBeLessThanOrEqual(2.2)
    expect(wishlist.objects[0]).not.toEqual(
      expect.objectContaining({
        x: wishlist.objects[1].x,
        z: wishlist.objects[1].z,
      }),
    )
  })

  it('gives every object its own spot until the islet is full', () => {
    expect(new Set(SPOTS.map(String)).size).toBe(SPOTS.length)
    expect(SPOTS.length).toBeGreaterThanOrEqual(25)
  })
})
