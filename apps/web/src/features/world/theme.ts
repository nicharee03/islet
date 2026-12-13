import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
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
  cloud: '--world-cloud',
  tech: '--world-tech',
} as const
type Palette = Record<keyof typeof TOKENS, THREE.Color>
export type Part = { geometry: THREE.BufferGeometry; material: THREE.Material }
/** How an Island's buildings look: grown from nature, or built from bright tech. */
export type BuildingStyle = 'nature' | 'tech'

/** Each Island keeps one building style, picked from its Tracker so it never changes. */
export function buildingStyle(trackerId: number): BuildingStyle {
  return trackerId % 2 ? 'nature' : 'tech'
}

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

  /**
   * One Zone's floating islet, in layers: grass, soil, rock and a long tip, with bushes, flowers
   * and hanging vines, the props its role gets and what its Island tier has grown. Every islet's
   * shape and extras come from its seed, so it looks the same on every visit.
   */
  function islet(role: ZoneRole, seed: number, tier = 0): THREE.Group {
    const g = new THREE.Group()
    const r = 2.8
    const rnd = (slot: number) => rand(seed, slot)
    // The land, stretched, turned and deepened per islet. Never narrower, so Items stay on it.
    const base = new THREE.Group()
    base.scale.set(1 + 0.06 * rnd(2), 0.8 + 0.7 * rnd(3), 1)
    base.rotation.y = rnd(5) * Math.PI * 2
    base.add(
      mesh(
        wobbly(new THREE.CylinderGeometry(r, r * 0.97, 0.35, 28), seed),
        mat('grass'),
        [0, -0.175, 0],
      ),
      mesh(
        wobbly(new THREE.CylinderGeometry(r * 0.985, r * 0.96, 0.3, 28), seed),
        mat('wood'),
        [0, -0.48, 0],
      ),
      mesh(
        wobbly(
          new THREE.CylinderGeometry(r * 0.96, r * 0.55, 1.4, 14, 2),
          seed,
        ),
        mat('rock'),
        [0, -1.3, 0],
      ),
      mesh(
        wobbly(
          new THREE.ConeGeometry(r * 0.55, 1.6 + 1.2 * rnd(6), 10, 2).rotateX(
            Math.PI,
          ),
          seed,
        ),
        mat('rockDark'),
        [0, -2.8 - 0.6 * rnd(6), 0],
      ),
    )
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      const k = edge(a, seed)
      const tuft = mesh(
        new THREE.IcosahedronGeometry(0.22, 0),
        mat(i % 3 ? 'grassDark' : 'grass'),
        [Math.sin(a) * r * k, -0.3, Math.cos(a) * r * k],
      )
      tuft.scale.y = 1.6
      base.add(tuft)
    }
    // Vines hanging over the rock, some ending in a leafy tuft
    for (let i = 0; i < 7; i++) {
      const a = rnd(10 + i) * Math.PI * 2
      const k = edge(a, seed) * 0.97 * r + 0.05
      const long = 0.5 + 1.4 * rnd(20 + i)
      const [x, z] = [Math.sin(a) * k, Math.cos(a) * k]
      base.add(
        mesh(new THREE.BoxGeometry(0.07, long, 0.07), mat('grassDark'), [
          x,
          -0.3 - long / 2,
          z,
        ]),
      )
      if (i % 2)
        base.add(
          mesh(new THREE.IcosahedronGeometry(0.14, 0), mat('grass'), [
            x,
            -0.3 - long,
            z,
          ]),
        )
    }
    g.add(base)

    // A lower ledge at the back, on most islets
    if (rnd(7) < 0.6) {
      const a = Math.PI + (rnd(8) - 0.5) * 1.6
      const [x, z] = [Math.sin(a) * r * 0.95, Math.cos(a) * r * 0.95]
      g.add(
        mesh(new THREE.CylinderGeometry(0.85, 0.8, 0.25, 10), mat('grass'), [
          x,
          -1.1,
          z,
        ]),
        mesh(
          new THREE.ConeGeometry(0.8, 1.3, 8).rotateX(Math.PI),
          mat('rock'),
          [x, -1.88, z],
        ),
        mesh(new THREE.IcosahedronGeometry(0.3, 0), mat('grassDark'), [
          x + 0.2,
          -0.85,
          z - 0.1,
        ]),
      )
    }
    // Rocks floating below, as if broken off
    for (let i = 0; i < 2; i++) {
      const a = rnd(30 + i) * Math.PI * 2
      const size = 0.22 + 0.25 * rnd(32 + i)
      g.add(
        mesh(new THREE.DodecahedronGeometry(size, 0), mat('rockDark'), [
          Math.sin(a) * (r + 0.2),
          -2.2 - 1.2 * rnd(34 + i),
          Math.cos(a) * (r + 0.2),
        ]),
      )
    }
    // Land features above shrink with the land; what stands on it is drawn larger, below.
    const decor: THREE.Object3D[] = []
    // Two bushes along the back, a few flowers in the grass
    for (let i = 0; i < 2; i++) {
      const a = Math.PI + (i - 0.5) * 1.6 + (rnd(40 + i) - 0.5) * 0.3
      const d = 2.15 + 0.25 * rnd(44 + i)
      const size = 0.28 + 0.18 * rnd(48 + i)
      decor.push(
        mesh(
          new THREE.IcosahedronGeometry(size, 0),
          mat(i % 2 ? 'grassDark' : 'grass'),
          [Math.sin(a) * d, size * 0.6, Math.cos(a) * d],
        ),
      )
    }
    for (let i = 0; i < 5; i++) {
      const a = rnd(60 + i) * Math.PI * 2
      const d = 1.6 + 0.8 * rnd(70 + i)
      decor.push(
        mesh(
          new THREE.SphereGeometry(0.075, 6, 4),
          mat(i % 3 ? 'cream' : 'flower'),
          [Math.sin(a) * d, 0.07, Math.cos(a) * d],
        ),
      )
    }
    // A waterfall off one side into a lily pond floating below, on some islets
    if (rnd(80) < 0.4) {
      const side = rnd(81) < 0.5 ? -1 : 1
      const [x, z] = [side * (r * 0.92), 0.6]
      const fall = mesh(new THREE.BoxGeometry(0.06, 3.2, 0.4), mat('water'), [
        x + side * 0.08,
        -1.6,
        z,
      ])
      fall.castShadow = false
      g.add(
        fall,
        mesh(new THREE.CylinderGeometry(0.85, 0.75, 0.12, 16), mat('water'), [
          x + side * 0.5,
          -3.25,
          z,
        ]),
        mesh(new THREE.CylinderGeometry(0.9, 0.5, 0.35, 12), mat('rock'), [
          x + side * 0.5,
          -3.45,
          z,
        ]),
        mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 10), mat('grassDark'), [
          x + side * 0.75,
          -3.17,
          z + 0.3,
        ]),
        mesh(new THREE.SphereGeometry(0.11, 8, 6), mat('flower'), [
          x + side * 0.3,
          -3.1,
          z - 0.35,
        ]),
      )
    }
    decor.push(
      ...whimsy(rnd),
      ...tree(-1.5, -1.2),
      ...props(role),
      ...growth(tier),
    )
    // Smaller land, larger things on it, so each islet reads as a few big, different pieces
    base.scale.x *= LAND
    base.scale.z *= LAND
    for (const o of g.children)
      if (o !== base)
        o.position.set(o.position.x * LAND, o.position.y, o.position.z * LAND)
    for (const o of decor) {
      o.position.set(
        o.position.x * LAND,
        o.position.y * DECOR,
        o.position.z * LAND,
      )
      o.scale.multiplyScalar(DECOR)
    }
    g.add(...decor)
    return bake(g)
  }

  const rodGeo = (h: number) => new THREE.CylinderGeometry(0.012, 0.012, h, 4)
  const hemisphere = (r: number) =>
    new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)

  /**
   * Three different extras per islet, picked from a pool, so no islet repeats one thing:
   * a giant flower, mushrooms, a bunny, a bird, butterflies, crystals or a snail.
   */
  function whimsy(rnd: (slot: number) => number): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    const around = (slot: number, spread: number, d: number) => {
      const a = Math.PI + (rnd(slot) - 0.5) * spread
      return [Math.sin(a) * d, Math.cos(a) * d] as const
    }
    const pool: (() => void)[] = []
    pool.push(() => {
      // A giant flower standing at the back
      const [x, z] = around(101, 2, 1.95)
      const tall = 1.3 + 0.9 * rnd(102)
      const petal = rnd(103) < 0.5 ? 'flower' : 'gold'
      out.push(
        mesh(
          new THREE.CylinderGeometry(0.04, 0.06, tall, 6),
          mat('grassDark'),
          [x, tall / 2, z],
        ),
        mesh(
          new THREE.SphereGeometry(0.22, 8, 6).scale(1.4, 0.25, 0.7),
          mat('grass'),
          [x + 0.2, tall * 0.4, z],
        ),
      )
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2
        out.push(
          mesh(
            new THREE.SphereGeometry(0.2, 8, 6).scale(1.2, 0.3, 0.75),
            mat(petal),
            [x + Math.cos(a) * 0.24, tall, z + Math.sin(a) * 0.24],
          ),
        )
        out[out.length - 1].rotation.y = -a
      }
      out.push(
        mesh(
          new THREE.SphereGeometry(0.12, 8, 6),
          mat(petal === 'gold' ? 'roof' : 'gold'),
          [x, tall + 0.04, z],
        ),
      )
    })
    pool.push(() => {
      // Spotted mushrooms around the edge
      for (let i = 0; i < 1 + Math.floor(rnd(110) * 2); i++) {
        const [x, z] = around(111 + i, 4, 2.2 + 0.2 * rnd(115 + i))
        const size = 0.12 + 0.1 * rnd(118 + i)
        out.push(
          mesh(
            new THREE.CylinderGeometry(size * 0.35, size * 0.45, size * 1.4, 6),
            mat('cream'),
            [x, size * 0.7, z],
          ),
          mesh(hemisphere(size), mat('flower'), [x, size * 1.3, z]),
          mesh(new THREE.SphereGeometry(size * 0.18, 5, 4), mat('cream'), [
            x + size * 0.4,
            size * 1.55,
            z,
          ]),
          mesh(new THREE.SphereGeometry(size * 0.15, 5, 4), mat('cream'), [
            x - size * 0.3,
            size * 1.62,
            z + size * 0.3,
          ]),
        )
      }
    })
    pool.push(() => {
      // A bunny sitting near the back
      const [x, z] = around(121, 3, 1.75)
      out.push(
        mesh(
          new THREE.SphereGeometry(0.16, 10, 8).scale(1, 0.85, 1.2),
          mat('cream'),
          [x, 0.14, z],
        ),
        mesh(new THREE.SphereGeometry(0.11, 10, 8), mat('cream'), [
          x,
          0.3,
          z + 0.13,
        ]),
        mesh(new THREE.BoxGeometry(0.04, 0.2, 0.03), mat('cream'), [
          x - 0.05,
          0.47,
          z + 0.1,
        ]),
        mesh(new THREE.BoxGeometry(0.04, 0.2, 0.03), mat('cream'), [
          x + 0.05,
          0.47,
          z + 0.1,
        ]),
        mesh(new THREE.SphereGeometry(0.025, 5, 4), mat('flower'), [
          x,
          0.3,
          z + 0.24,
        ]),
        mesh(new THREE.SphereGeometry(0.05, 6, 4), mat('cream'), [
          x,
          0.16,
          z - 0.2,
        ]),
      )
    })
    pool.push(() =>
      // A little bird on the tree
      out.push(
        mesh(
          new THREE.SphereGeometry(0.1, 8, 6).scale(1, 0.9, 1.2),
          mat('gold'),
          [-1.35, 2.32, -1.0],
        ),
        mesh(
          new THREE.ConeGeometry(0.03, 0.08, 5).rotateX(Math.PI / 2),
          mat('roof'),
          [-1.35, 2.34, -0.86],
        ),
      ),
    )
    pool.push(() => {
      // Butterflies drifting above the grass
      for (let i = 0; i < 2; i++) {
        const a = rnd(141 + i) * Math.PI * 2
        const d = 0.8 + 1.4 * rnd(144 + i)
        const [x, y, z] = [
          Math.sin(a) * d,
          0.8 + 0.7 * rnd(147 + i),
          Math.cos(a) * d,
        ]
        const colour = i % 2 ? 'flower' : 'gold'
        for (const side of [-1, 1]) {
          const wing = mesh(
            new THREE.BoxGeometry(0.12, 0.01, 0.1),
            mat(colour),
            [x + side * 0.06, y, z],
          )
          wing.rotation.z = side * 0.6
          out.push(wing)
        }
      }
    })
    pool.push(() => {
      // Glowing crystals growing from the grass
      const [x, z] = around(150, 3, 1.85)
      out.push(
        mesh(
          new THREE.OctahedronGeometry(0.16, 0).scale(1, 1.8, 1),
          mat('water', true),
          [x, 0.26, z],
        ),
        mesh(
          new THREE.OctahedronGeometry(0.1, 0).scale(1, 1.6, 1),
          mat('water', true),
          [x + 0.18, 0.15, z + 0.08],
        ),
      )
    })
    pool.push(() => {
      // A snail on its slow way round
      const [x, z] = around(160, 4, 1.8)
      out.push(
        mesh(new THREE.BoxGeometry(0.26, 0.05, 0.08), mat('cream'), [
          x,
          0.03,
          z,
        ]),
        mesh(new THREE.TorusGeometry(0.08, 0.045, 6, 12), mat('roof'), [
          x - 0.03,
          0.13,
          z,
        ]),
        mesh(rodGeo(0.1), mat('cream'), [x + 0.11, 0.1, z - 0.02]),
        mesh(rodGeo(0.1), mat('cream'), [x + 0.11, 0.1, z + 0.02]),
      )
    })
    // Shuffle by seed, then take three
    pool
      .map((add, i) => ({ add, key: rnd(200 + i) }))
      .sort((a, b) => a.key - b.key)
      .slice(0, 3)
      .forEach(({ add }) => add())
    return out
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

  const ball = (r: number, sy = 1) =>
    new THREE.SphereGeometry(r, 12, 10).scale(1, sy, 1)
  const disc = (r: number) =>
    new THREE.CylinderGeometry(r, r, 0.02, 14).rotateX(Math.PI / 2)
  const ring = (r: number, t: number) => new THREE.TorusGeometry(r, t, 6, 18)
  const rod = (h: number) => new THREE.CylinderGeometry(0.015, 0.015, h, 5)
  const dome = (r: number) => hemisphere(r)

  /**
   * Item objects by building style and Item tier, smallest first. Each fits its spot (see SPOTS).
   * Nature grows from a mushroom to a tower of seed pods; tech from a capsule to a domed tower.
   */
  const first: Record<BuildingStyle, Part[][]> = {
    nature: [
      [
        part(
          new THREE.CylinderGeometry(0.07, 0.09, 0.25, 8),
          'cream',
          [0, 0.125, 0],
        ),
        part(dome(0.22), 'flower', [0, 0.24, 0]),
        part(ball(0.035), 'cream', [0.1, 0.4, 0.06]),
        part(ball(0.03), 'cream', [-0.08, 0.38, 0.1]),
      ],
      [
        part(
          new THREE.CylinderGeometry(0.17, 0.2, 0.42, 10),
          'cream',
          [0, 0.21, 0],
        ),
        part(box(0.1, 0.16, 0.02), 'wood', [0, 0.08, 0.19]),
        part(disc(0.05), 'glow', [0.09, 0.27, 0.17], true),
        part(dome(0.3).scale(1, 0.75, 1), 'flower', [0, 0.4, 0]),
        part(ball(0.045), 'cream', [0.14, 0.56, 0.1]),
        part(ball(0.04), 'cream', [-0.12, 0.55, 0.14]),
      ],
      [
        part(ball(0.26, 1.35), 'grass', [0, 0.35, 0]),
        part(new THREE.ConeGeometry(0.32, 0.24, 7), 'grassDark', [0, 0.76, 0]),
        part(disc(0.07), 'glow', [0, 0.45, 0.25], true),
        part(box(0.1, 0.17, 0.02), 'wood', [0, 0.09, 0.24]),
        part(ball(0.05), 'flower', [0, 0.92, 0]),
      ],
      [
        part(ball(0.27, 1.2), 'grass', [0, 0.32, 0]),
        part(new THREE.ConeGeometry(0.31, 0.16, 7), 'grassDark', [0, 0.64, 0]),
        part(ball(0.2, 1.2), 'grass', [0, 0.86, 0]),
        part(new THREE.ConeGeometry(0.25, 0.2, 7), 'grassDark', [0, 1.12, 0]),
        part(disc(0.06), 'glow', [0, 0.36, 0.27], true),
        part(disc(0.05), 'glow', [0.05, 0.88, 0.2], true),
        part(box(0.1, 0.17, 0.02), 'wood', [0, 0.09, 0.26]),
        part(ball(0.07), 'gold', [0, 1.27, 0]),
      ],
    ],
    tech: [
      [
        part(ball(0.2), 'cream', [0, 0.22, 0]),
        part(disc(0.08), 'water', [0, 0.24, 0.19], true),
        part(rod(0.3), 'rockDark', [0.08, 0.5, 0]),
      ],
      [
        part(
          new THREE.CylinderGeometry(0.28, 0.28, 0.12, 14),
          'tech',
          [0, 0.06, 0],
        ),
        part(dome(0.26), 'cream', [0, 0.12, 0]),
        part(ring(0.26, 0.03).rotateX(Math.PI / 2), 'tech', [0, 0.14, 0]),
        part(disc(0.07), 'water', [0, 0.26, 0.22], true),
        part(rod(0.35), 'rockDark', [-0.1, 0.5, 0]),
        part(ball(0.035), 'glow', [-0.1, 0.68, 0], true),
      ],
      [
        part(box(0.5, 0.14, 0.45), 'tech', [0, 0.07, 0]),
        part(ball(0.27), 'cream', [0, 0.42, 0]),
        part(ring(0.14, 0.035), 'tech', [0, 0.42, 0.25]),
        part(disc(0.13), 'water', [0, 0.42, 0.25], true),
        part(
          new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10),
          'tech',
          [0, 0.71, 0],
        ),
        part(
          new THREE.ConeGeometry(0.1, 0.06, 10).rotateX(Math.PI),
          'cream',
          [0.18, 0.66, -0.08],
        ),
      ],
      [
        part(
          new THREE.CylinderGeometry(0.22, 0.25, 0.9, 14),
          'cream',
          [0, 0.45, 0],
        ),
        part(ring(0.235, 0.03).rotateX(Math.PI / 2), 'tech', [0, 0.3, 0]),
        part(ring(0.225, 0.03).rotateX(Math.PI / 2), 'tech', [0, 0.66, 0]),
        part(dome(0.21), 'water', [0, 0.9, 0], true),
        part(box(0.08, 0.32, 0.02), 'glow', [0, 0.48, 0.23], true),
        part(rod(0.5), 'rockDark', [0, 1.3, 0]),
        part(ball(0.04), 'glow', [0, 1.56, 0], true),
        part(box(0.3, 0.02, 0.18).rotateX(-0.5), 'water', [0.25, 0.75, -0.1]),
      ],
    ],
  }

  /** A second design for every tier, so Items on one islet don't all look alike. */
  const second: Record<BuildingStyle, Part[][]> = {
    nature: [
      // A sprout pod
      [
        part(ball(0.17, 1.1), 'grass', [0, 0.18, 0]),
        part(
          new THREE.SphereGeometry(0.12, 8, 6).scale(1.3, 0.25, 0.6),
          'grassDark',
          [0.08, 0.4, 0],
        ),
        part(disc(0.045), 'glow', [0, 0.2, 0.16], true),
      ],
      // A tree-stump house with a mossy top
      [
        part(
          new THREE.CylinderGeometry(0.22, 0.25, 0.42, 10),
          'wood',
          [0, 0.21, 0],
        ),
        part(
          new THREE.CylinderGeometry(0.24, 0.23, 0.08, 10),
          'grassDark',
          [0, 0.46, 0],
        ),
        part(box(0.1, 0.17, 0.02), 'cream', [0, 0.09, 0.24]),
        part(disc(0.05), 'glow', [0.11, 0.3, 0.21], true),
        part(ball(0.06), 'flower', [-0.1, 0.53, 0.05]),
      ],
      // An acorn house
      [
        part(ball(0.25, 1.15), 'wood', [0, 0.3, 0]),
        part(dome(0.29).scale(1, 0.6, 1), 'roof', [0, 0.48, 0]),
        part(
          new THREE.CylinderGeometry(0.03, 0.03, 0.14, 5),
          'wood',
          [0, 0.7, 0],
        ),
        part(disc(0.07), 'glow', [0, 0.3, 0.25], true),
        part(box(0.1, 0.16, 0.02), 'cream', [0, 0.08, 0.24]),
      ],
      // A tall mushroom tower
      [
        part(
          new THREE.CylinderGeometry(0.13, 0.18, 1.0, 10),
          'cream',
          [0, 0.5, 0],
        ),
        part(dome(0.3).scale(1, 0.6, 1), 'flower', [0, 0.55, 0]),
        part(dome(0.24).scale(1, 0.7, 1), 'flower', [0, 1.0, 0]),
        part(disc(0.05), 'glow', [0, 0.3, 0.17], true),
        part(disc(0.045), 'glow', [0, 0.82, 0.14], true),
        part(ball(0.05), 'cream', [0.12, 1.14, 0.08]),
        part(ball(0.05), 'cream', [-0.15, 0.7, 0.14]),
      ],
    ],
    tech: [
      // A little cube bot
      [
        part(box(0.3, 0.3, 0.3), 'cream', [0, 0.15, 0]),
        part(box(0.2, 0.08, 0.02), 'water', [0, 0.2, 0.16], true),
        part(rod(0.25), 'rockDark', [0, 0.42, 0]),
        part(ball(0.03), 'tech', [0, 0.55, 0]),
      ],
      // A capsule on legs
      [
        part(ball(0.22).scale(1.4, 0.9, 1), 'cream', [0, 0.36, 0]),
        part(ring(0.2, 0.025).rotateY(Math.PI / 2), 'tech', [0, 0.36, 0]),
        part(disc(0.07), 'water', [0.12, 0.4, 0.19], true),
        part(rod(0.24).scale(2, 1, 2), 'rockDark', [-0.18, 0.12, 0]),
        part(rod(0.24).scale(2, 1, 2), 'rockDark', [0.18, 0.12, 0]),
      ],
      // Twin domes joined by a tube
      [
        part(dome(0.2), 'cream', [-0.15, 0.04, 0]),
        part(dome(0.16), 'cream', [0.2, 0.04, 0.05]),
        part(
          new THREE.CylinderGeometry(0.06, 0.06, 0.3, 8).rotateZ(Math.PI / 2),
          'tech',
          [0.03, 0.1, 0.02],
        ),
        part(disc(0.07), 'water', [-0.15, 0.13, 0.18], true),
        part(
          new THREE.CylinderGeometry(0.21, 0.21, 0.04, 14),
          'tech',
          [-0.15, 0.04, 0],
        ),
        part(ball(0.04), 'glow', [0.2, 0.22, 0.05], true),
      ],
      // A beacon tower
      [
        part(
          new THREE.CylinderGeometry(0.16, 0.26, 0.6, 10),
          'tech',
          [0, 0.3, 0],
        ),
        part(
          new THREE.CylinderGeometry(0.12, 0.16, 0.45, 10),
          'cream',
          [0, 0.82, 0],
        ),
        part(
          new THREE.CylinderGeometry(0.15, 0.15, 0.12, 12),
          'water',
          [0, 1.1, 0],
          true,
        ),
        part(new THREE.ConeGeometry(0.17, 0.2, 12), 'tech', [0, 1.26, 0]),
        part(box(0.08, 0.2, 0.02), 'glow', [0, 0.35, 0.22], true),
      ],
    ],
  }

  /** Item objects by building style, Item tier and design. */
  const buildings = Object.fromEntries(
    (['nature', 'tech'] as const).map((style) => [
      style,
      first[style].map((design, tier) => [design, second[style][tier]]),
    ]),
  ) as Record<BuildingStyle, Part[][][]>
  // Drawn larger than their 0.55-wide design, to fill a 0.75-wide spot
  for (const tiers of Object.values(buildings))
    for (const { geometry } of tiers.flat(2)) geometry.scale(1.3, 1.3, 1.3)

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
    if (tier >= 1)
      // A bench to sit and look out
      out.push(
        mesh(
          new THREE.BoxGeometry(0.6, 0.05, 0.2),
          mat('wood'),
          [1.7, 0.25, -0.7],
        ),
        mesh(
          new THREE.BoxGeometry(0.6, 0.2, 0.04),
          mat('wood'),
          [1.7, 0.4, -0.8],
        ),
        mesh(
          new THREE.BoxGeometry(0.05, 0.25, 0.18),
          mat('wood'),
          [1.45, 0.12, -0.7],
        ),
        mesh(
          new THREE.BoxGeometry(0.05, 0.25, 0.18),
          mat('wood'),
          [1.95, 0.12, -0.7],
        ),
      )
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

  /** Soft clouds drifting around and below the Islands, as one mesh. */
  function clouds(around: THREE.Box3): THREE.Group {
    const g = new THREE.Group()
    const size = around.getSize(new THREE.Vector3())
    const count = Math.round(4 + (size.x * size.z) / 70)
    for (let i = 0; i < count; i++) {
      const x = around.min.x - 4 + rand(i, 1) * (size.x + 8)
      const z = around.min.z - 4 + rand(i, 2) * (size.z + 8)
      // Below the Islands, so they never cover one
      const y = -6 - 2 * rand(i, 4)
      for (let k = 0; k < 4; k++) {
        const puff = mesh(
          new THREE.IcosahedronGeometry(0.4 + 0.35 * rand(i, 10 + k), 1),
          mat('cloud'),
          [
            x + (k - 1.5) * 0.55,
            y + 0.3 * rand(i, 20 + k),
            z + 0.4 * rand(i, 30 + k),
          ],
        )
        puff.scale.y = 0.6
        puff.castShadow = false
        g.add(puff)
      }
    }
    return bake(g)
  }

  const dispose = () => mats.forEach((m) => m.dispose())

  return {
    islet,
    clouds,
    growth,
    stone,
    buildings,
    landmark,
    garden,
    cluster,
    detail,
    dispose,
  }
}

/** How much an islet's land shrinks, and how much the things standing on it grow. */
const LAND = 0.85
const DECOR = 1.25

/** Merges an islet into one mesh per material, so a richer islet costs no more draw calls. */
function bake(g: THREE.Group): THREE.Group {
  g.updateMatrixWorld(true)
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>()
  const noShadow = new Set<THREE.Material>()
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const geo = (
      o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
    ).applyMatrix4(o.matrixWorld)
    geo.deleteAttribute('uv')
    o.geometry.dispose()
    const m = o.material as THREE.Material
    if (!o.castShadow) noShadow.add(m)
    byMaterial.set(m, [...(byMaterial.get(m) ?? []), geo])
  })
  const out = new THREE.Group()
  for (const [m, geos] of byMaterial) {
    const merged = new THREE.Mesh(mergeGeometries(geos)!, m)
    merged.castShadow = !noShadow.has(m)
    merged.receiveShadow = true
    out.add(merged)
    geos.forEach((geo) => geo.dispose())
  }
  return out
}

/** A number from 0 to 1 that's always the same for the same seed and slot. */
function rand(seed: number, slot: number) {
  const r = Math.sin(seed * 12.9898 + slot * 78.233) * 43758.5453
  return r - Math.floor(r)
}

/** How far out an islet's edge reaches at angle a, as a share of its radius. */
function edge(a: number, seed: number) {
  return (
    1 +
    0.07 * Math.sin(a * 3 + seed) +
    0.05 * Math.sin(a * 5 + seed * 2.3) +
    0.03 * Math.sin(a * 9 + seed * 0.7)
  )
}

/** Gives a round shape an uneven, hand-made edge. The same seed always gives the same edge. */
function wobbly(geo: THREE.BufferGeometry, seed: number) {
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const z = p.getZ(i)
    const k = edge(Math.atan2(x, z), seed)
    p.setXYZ(i, x * k, p.getY(i), z * k)
  }
  geo.computeVertexNormals()
  return geo
}
