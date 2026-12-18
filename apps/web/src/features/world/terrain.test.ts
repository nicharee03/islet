import { describe, expect, it } from 'vitest'
import { check, designs } from './terrain'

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
