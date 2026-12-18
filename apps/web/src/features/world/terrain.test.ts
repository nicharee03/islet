import { describe, expect, it } from 'vitest'
import { check, designs, ground, reach, wet } from './terrain'
import { stones, yards } from './terrainMesh'

// The terrain is ported from docs/prototypes/islet-terrain. These hold the port to the
// design's own rules, so a slip in copying it shows up here.
describe('terrain', () => {
  it('has two designs for each size, with a plot for every Stage that size holds', () => {
    expect(designs.map((d) => [d.role.split(':')[0], d.plots.length])).toEqual([
      ['Small', 3],
      ['Small', 3],
      ['Medium', 6],
      ['Medium', 6],
      ['Large', 8],
      ['Large', 8],
    ])
  })

  it.each(designs.map((d) => [d.name, d] as const))(
    "passes the design's own checks: %s",
    (_, design) => {
      expect(check(design)).toEqual([])
    },
  )
})

describe('the implied path', () => {
  it('puts stepping stones only on water, clear of the rim', () => {
    for (const d of designs)
      for (const [x, z] of stones(d)) {
        expect(wet(d, x, z)).toBeGreaterThan(0.3)
        expect(reach(d, x, z)).toBeLessThan(0.9)
      }
    expect(designs.some((d) => stones(d).length > 0)).toBe(true)
  })
  it('gives every plot a yard on its own level, in front of its door', () => {
    for (const d of designs)
      yards(d).forEach((y, i) => {
        expect(y.z).toBeGreaterThan(d.plots[i][1])
        expect(y.level).toBe(ground(d, d.plots[i][0], d.plots[i][1]))
      })
  })
})
