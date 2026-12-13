import * as THREE from 'three'
import type { ZoneRole } from './describeWorld'

/** The MVP's one Island theme: a moss garden, built in code from shapes and the design tokens (ADR-0006). */
const TOKENS = {
  grass: '--world-grass',
  grassDark: '--world-grass-dark',
  rock: '--world-rock',
  rockDark: '--world-rock-dark',
  wood: '--world-wood',
  cream: '--world-cream',
  roof: '--world-roof',
  water: '--world-water',
  glow: '--world-glow',
  path: '--world-path',
  gold: '--world-gold',
  flower: '--world-flower',
} as const
type Palette = Record<keyof typeof TOKENS, THREE.Color>
export type Part = { geometry: THREE.BufferGeometry; material: THREE.Material }

export function readPalette(el: Element = document.documentElement): Palette {
  const css = getComputedStyle(el)
  return Object.fromEntries(
    Object.entries(TOKENS).map(([key, token]) => [
      key,
      new THREE.Color(css.getPropertyValue(token).trim() || '#ff00ff'),
    ]),
  ) as Palette
}

// Cel shading: four flat tones instead of smooth light.
const ramp = new THREE.DataTexture(
  new Uint8Array([95, 150, 200, 235]),
  4,
  1,
  THREE.RedFormat,
)
ramp.minFilter = ramp.magFilter = THREE.NearestFilter
ramp.needsUpdate = true

export function createTheme(palette: Palette) {
  const mats = new Map<string, THREE.Material>()
  const mat = (key: keyof Palette, glow = false) => {
    const id = key + glow
    if (!mats.has(id))
      mats.set(
        id,
        new THREE.MeshToonMaterial(
          glow
            ? { color: 0x223636, emissive: palette[key], gradientMap: ramp }
            : { color: palette[key], gradientMap: ramp },
        ),
      )
    return mats.get(id)!
  }
  const mesh = (
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    [x, y, z]: [number, number, number],
  ) => {
    const m = new THREE.Mesh(geo, material)
    m.position.set(x, y, z)
    m.castShadow = m.receiveShadow = true
    return m
  }

  /** One Zone's floating islet, with the props its role gets. */
  function islet(role: ZoneRole, seed: number): THREE.Group {
    const g = new THREE.Group()
    const r = 2.8
    g.add(
      mesh(
        wobbly(new THREE.CylinderGeometry(r, r * 0.97, 0.35, 28), seed),
        mat('grass'),
        [0, -0.175, 0],
      ),
      mesh(
        wobbly(
          new THREE.CylinderGeometry(r * 0.97, r * 0.55, 1.4, 14, 2),
          seed,
        ),
        mat('rock'),
        [0, -1.05, 0],
      ),
      mesh(
        wobbly(
          new THREE.ConeGeometry(r * 0.55, 1.9, 10, 2).rotateX(Math.PI),
          seed,
        ),
        mat('rockDark'),
        [0, -2.7, 0],
      ),
    )
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      const tuft = mesh(
        new THREE.IcosahedronGeometry(0.22, 0),
        mat(i % 3 ? 'grassDark' : 'grass'),
        [Math.sin(a) * r, -0.3, Math.cos(a) * r],
      )
      tuft.scale.y = 1.6
      g.add(tuft)
    }
    g.add(...tree(-1.5, -1.2), ...props(role))
    return g
  }

  function tree(x: number, z: number) {
    return [
      mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.3, 8), mat('wood'), [
        x,
        0.65,
        z,
      ]),
      mesh(new THREE.IcosahedronGeometry(0.75, 0), mat('grass'), [x, 1.6, z]),
      mesh(new THREE.IcosahedronGeometry(0.55, 0), mat('grassDark'), [
        x + 0.5,
        1.4,
        z + 0.2,
      ]),
    ]
  }

  function props(role: ZoneRole): THREE.Object3D[] {
    if (role === 'first')
      // A notice board: where things start
      return [
        mesh(
          new THREE.BoxGeometry(0.08, 1.2, 0.08),
          mat('wood'),
          [0.2, 0.6, -1.6],
        ),
        mesh(
          new THREE.BoxGeometry(0.08, 1.2, 0.08),
          mat('wood'),
          [1.1, 0.6, -1.6],
        ),
        mesh(
          new THREE.BoxGeometry(1.05, 0.7, 0.08),
          mat('cream'),
          [0.65, 0.85, -1.6],
        ),
      ]
    if (role === 'middle')
      // A pond with a glowing lamp
      return [
        mesh(
          new THREE.CylinderGeometry(0.7, 0.7, 0.06, 20),
          mat('water'),
          [0.7, 0.02, -1.3],
        ),
        mesh(
          new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6),
          mat('rockDark'),
          [1.6, 0.6, -1.6],
        ),
        mesh(
          new THREE.SphereGeometry(0.12, 10, 8),
          mat('glow', true),
          [1.6, 1.25, -1.6],
        ),
      ]
    if (role === 'last')
      // A water tower: where things end up
      return [
        ...[
          [-0.3, -0.3],
          [0.3, -0.3],
          [-0.3, 0.3],
          [0.3, 0.3],
        ].map(([x, z]) =>
          mesh(new THREE.BoxGeometry(0.06, 1.2, 0.06), mat('wood'), [
            0.8 + x,
            0.6,
            -1.5 + z,
          ]),
        ),
        mesh(
          new THREE.CylinderGeometry(0.5, 0.5, 0.8, 14),
          mat('roof'),
          [0.8, 1.6, -1.5],
        ),
        mesh(
          new THREE.ConeGeometry(0.55, 0.3, 14),
          mat('wood'),
          [0.8, 2.15, -1.5],
        ),
      ]
    return []
  }

  const stone = () =>
    mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 0.16, 10),
      mat('path'),
      [0, -0.25, 0],
    )

  /** One piece of an instanced shape: drawn once per object, in one draw call. */
  const part = (
    geo: THREE.BufferGeometry,
    key: keyof Palette,
    [x, y, z]: [number, number, number],
    glow = false,
  ): Part => ({ geometry: geo.translate(x, y, z), material: mat(key, glow) })
  const box = (w: number, h: number, d: number) =>
    new THREE.BoxGeometry(w, h, d)
  const roof = (r: number, h: number) =>
    new THREE.ConeGeometry(r, h, 4).rotateY(Math.PI / 4)

  /** Item objects by Item tier, from a tent to a tower. */
  const tiers: Part[][] = [
    [part(roof(0.28, 0.55), 'cream', [0, 0.275, 0])],
    [
      part(box(0.5, 0.4, 0.5), 'cream', [0, 0.2, 0]),
      part(roof(0.42, 0.32), 'roof', [0, 0.56, 0]),
    ],
    [
      part(box(0.6, 0.8, 0.55), 'cream', [0, 0.4, 0]),
      part(box(0.68, 0.08, 0.62), 'rockDark', [0, 0.84, 0]),
      part(box(0.2, 0.25, 0.02), 'glow', [0, 0.45, 0.28], true),
    ],
    [
      part(box(0.6, 1.5, 0.6), 'cream', [0, 0.75, 0]),
      part(box(0.7, 0.1, 0.7), 'rockDark', [0, 1.55, 0]),
      part(box(0.18, 0.9, 0.02), 'glow', [0, 0.9, 0.31], true),
      part(
        new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6),
        'wood',
        [0.2, 1.85, -0.2],
      ),
    ],
  ]

  /** A closed Item with a positive Outcome: a golden obelisk on a plinth. */
  const landmark: Part[] = [
    part(box(0.6, 0.2, 0.6), 'rock', [0, 0.1, 0]),
    part(roof(0.22, 1.2), 'gold', [0, 0.8, 0]),
  ]

  /** A closed Item with any other Outcome: a small flower bed. */
  const garden: Part[] = [
    part(
      new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12),
      'grassDark',
      [0, 0.05, 0],
    ),
    ...[
      [-0.1, -0.08],
      [0.12, -0.05],
      [0, 0.12],
    ].map(([x, z]) =>
      part(new THREE.SphereGeometry(0.08, 8, 6), 'flower', [x, 0.15, z]),
    ),
  ]

  /** What an islet gains as its Island tier rises. Tier 0 is the plain, lived-in islet. */
  function growth(tier: number): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    if (tier >= 1) out.push(...tree(1.85, -0.75))
    if (tier >= 2)
      for (const [x, z] of [
        [-0.5, -1.9],
        [-0.2, -2.05],
        [0.15, -1.95],
      ])
        out.push(
          mesh(new THREE.SphereGeometry(0.1, 8, 6), mat('flower'), [
            x,
            0.08,
            z,
          ]),
        )
    if (tier >= 3)
      for (const x of [-2.2, 2.2]) {
        out.push(
          mesh(
            new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6),
            mat('rockDark'),
            [x, 0.45, -0.55],
          ),
        )
        out.push(
          mesh(new THREE.SphereGeometry(0.09, 8, 6), mat('glow', true), [
            x,
            0.95,
            -0.55,
          ]),
        )
      }
    if (tier >= 4) {
      // A waterfall spilling over the front edge
      const fall = mesh(
        new THREE.BoxGeometry(0.4, 3.2, 0.06),
        mat('water'),
        [-1.2, -1.6, 2.45],
      )
      fall.castShadow = false
      out.push(fall)
    }
    return out
  }

  /** A detail earned beyond the top tier: a small glowing mushroom. */
  const detail: Part[] = [
    part(new THREE.CylinderGeometry(0.04, 0.05, 0.2, 6), 'cream', [0, 0.1, 0]),
    part(
      new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      'water',
      [0, 0.18, 0],
      true,
    ),
  ]

  /** A Cluster: a stack of crates standing for the Items that don't fit. */
  const cluster: Part[] = [part(box(0.5, 0.7, 0.5), 'wood', [0, 0.35, 0])]

  const dispose = () => mats.forEach((m) => m.dispose())

  return {
    islet,
    growth,
    stone,
    tiers,
    landmark,
    garden,
    cluster,
    detail,
    dispose,
  }
}

/** Gives a round shape an uneven, hand-made edge. The same seed always gives the same edge. */
function wobbly(geo: THREE.BufferGeometry, seed: number) {
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const z = p.getZ(i)
    const a = Math.atan2(x, z)
    const k =
      1 +
      0.07 * Math.sin(a * 3 + seed) +
      0.05 * Math.sin(a * 5 + seed * 2.3) +
      0.03 * Math.sin(a * 9 + seed * 0.7)
    p.setXYZ(i, x * k, p.getY(i), z * k)
  }
  geo.computeVertexNormals()
  return geo
}
