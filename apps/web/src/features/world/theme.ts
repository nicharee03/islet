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
  moss: '--world-moss',
  leaf: '--world-leaf',
  lime: '--world-lime',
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

/** The greens, mixed through all the growth so no two clumps match. */
const GREENS = ['grass', 'moss', 'lime', 'leaf', 'grassDark'] as const

// Cel shading: four flat tones instead of smooth light.
const ramp = new THREE.DataTexture(
  new Uint8Array([95, 150, 200, 235]),
  4,
  1,
  THREE.RedFormat,
)
ramp.minFilter = ramp.magFilter = THREE.NearestFilter
ramp.needsUpdate = true

const WHITE = new THREE.Color(0xffffff)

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
  // Lotus petals carry their own colours, and glow a little so they read as lamps
  const petals = new THREE.MeshToonMaterial({
    vertexColors: true,
    emissive: palette.flower,
    emissiveIntensity: 0.35,
    gradientMap: ramp,
  })
  mats.set('petals', petals)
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
    // A thick lip of moss all round the edge
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2
      const k = edge(a, seed)
      const tuft = mesh(
        new THREE.IcosahedronGeometry(0.32, 0),
        mat(GREENS[(i * 2) % 5]),
        [Math.sin(a) * r * k, -0.3, Math.cos(a) * r * k],
      )
      tuft.scale.y = 1.6
      base.add(tuft)
    }
    // Vines hanging thick over the rock, each ending in a leafy tuft
    for (let i = 0; i < 6; i++) {
      const a = rnd(10 + i) * Math.PI * 2
      const k = edge(a, seed) * 0.97 * r + 0.05
      const long = 0.5 + 1.4 * rnd(20 + i)
      const [x, z] = [Math.sin(a) * k, Math.cos(a) * k]
      base.add(
        mesh(new THREE.BoxGeometry(0.11, long, 0.11), mat('moss'), [
          x,
          -0.3 - long / 2,
          z,
        ]),
      )
      base.add(
        mesh(new THREE.IcosahedronGeometry(0.2, 0), mat('lime'), [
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
    // Two plant clusters of different kinds, out on the rim each side and behind the buildings,
    // so they frame the buildings without covering them
    const kind = Math.floor(rnd(40) * 3)
    decor.push(
      ...grove(-2.55, -0.65, 0.6, kind, rnd, 41),
      ...grove(
        2.55,
        -0.45,
        0.5,
        (kind + 1 + Math.floor(rnd(50) * 2)) % 3,
        rnd,
        51,
      ),
    )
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
        ...lotus(x + side * 0.3, -3.2, z - 0.35, 0.5),
      )
    }
    // The tree keeps its own size; only its place moves in with the land
    const tall = tree(-1.5, -1.45, rnd)
    g.add(...tall)
    decor.push(...whimsy(rnd), ...props(role), ...growth(tier))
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
    for (const o of tall) o.position.y += TERRACE
    g.add(...terrain(rnd), ...ground(rnd))
    return bake(g)
  }

  /**
   * Height and depth on an islet, in its final size: a raised terrace at the back left with
   * steps up to it, a cliff of rounded rock pillars along the back with a waterfall into a
   * pool, and a low shelf with a pond off the front.
   */
  function terrain(rnd: (slot: number) => number): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    // The terrace the tall plant stands on
    const [tx, tz] = [-1.05, -1.0]
    out.push(
      mesh(new THREE.CylinderGeometry(0.72, 0.8, TERRACE, 9), mat('rock'), [
        tx,
        TERRACE / 2,
        tz,
      ]),
      mesh(new THREE.CylinderGeometry(0.76, 0.72, 0.1, 9), mat('grass'), [
        tx,
        TERRACE,
        tz,
      ]),
    )
    for (let k = 0; k < 3; k++)
      out.push(
        mesh(new THREE.BoxGeometry(0.42, 0.12, 0.24), mat('path'), [
          tx + 0.5 + k * 0.17,
          TERRACE * (1 - (k + 0.5) / 3) - 0.04,
          tz + 0.5 + k * 0.17,
        ]),
      )
    // The cliff: pillars of different heights, tallest near the middle of the back
    const count = 4 + Math.floor(rnd(140) * 2)
    let peak = { x: 0, z: 0, tall: 0, wide: 0 }
    for (let k = 0; k < count; k++) {
      const a =
        Math.PI - 0.25 + (k / (count - 1)) * 1.35 + (rnd(141 + k) - 0.5) * 0.12
      const d = 1.55 + 0.15 * rnd(147 + k)
      const wide = 0.3 + 0.2 * rnd(153 + k)
      const tall = (k === 1 ? 2.3 : 0.9) + 1.1 * rnd(159 + k)
      const [x, z] = [Math.sin(a) * d, Math.cos(a) * d]
      if (tall > peak.tall) peak = { x, z, tall, wide }
      out.push(
        mesh(
          new THREE.CylinderGeometry(wide, wide * 1.15, tall, 7),
          mat('path'),
          [x, tall / 2 - 0.1, z],
        ),
        mesh(new THREE.SphereGeometry(wide, 7, 4), mat('path'), [
          x,
          tall - 0.1,
          z,
        ]),
        // Moss on the top and at the foot
        mesh(
          new THREE.SphereGeometry(
            wide * 0.9,
            6,
            3,
            0,
            Math.PI * 2,
            0,
            Math.PI / 2,
          ),
          mat(GREENS[k % 5]),
          [x, tall + wide * 0.25 - 0.1, z],
        ),
        mesh(
          new THREE.IcosahedronGeometry(wide * 0.6, 0),
          mat(GREENS[(k + 3) % 5]),
          [x + wide * 0.5, 0.12, z + wide * 0.7],
        ),
      )
    }
    // On half the islets, water falls down the tallest pillar into a pool at its foot
    if (rnd(170) < 0.5) {
      const fall = mesh(
        new THREE.BoxGeometry(0.22, peak.tall, 0.05),
        mat('water', true),
        [peak.x, peak.tall / 2 - 0.1, peak.z + peak.wide * 1.1],
      )
      fall.castShadow = false
      out.push(
        fall,
        mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 12), mat('water'), [
          peak.x,
          0.02,
          peak.z + peak.wide + 0.45,
        ]),
      )
    }
    // A low shelf off the front, one side or the other, with a pond and a step down to it
    const side = rnd(171) < 0.5 ? -1 : 1
    const [sx, sz] = [side * 1.45, 1.6]
    out.push(
      mesh(new THREE.CylinderGeometry(0.7, 0.66, 0.22, 9), mat('grass'), [
        sx,
        -0.62,
        sz,
      ]),
      mesh(new THREE.ConeGeometry(0.66, 1.1, 8).rotateX(Math.PI), mat('rock'), [
        sx,
        -1.28,
        sz,
      ]),
      mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 10), mat('water'), [
        sx + side * 0.1,
        -0.5,
        sz,
      ]),
      mesh(new THREE.BoxGeometry(0.4, 0.1, 0.26), mat('path'), [
        sx - side * 0.5,
        -0.3,
        sz - 0.35,
      ]),
      ...pad(sx + side * 0.15, -0.44, sz + 0.05, 0.22, 'lime'),
    )
    return out
  }

  /**
   * Detail on the grass, in the islet's final size: patches of darker and lighter grass, a
   * stone path in from the front, tufts of blades and a few pebbles.
   */
  function ground(rnd: (slot: number) => number): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    const flat = (
      x: number,
      z: number,
      r: number,
      key: keyof Palette,
      y = 0.01,
    ) => {
      const m = mesh(new THREE.CylinderGeometry(r, r, 0.02, 9), mat(key), [
        x,
        y,
        z,
      ])
      m.castShadow = false
      out.push(m)
    }
    flat(-0.9 + 0.4 * rnd(180), 0.9, 0.55, 'grassDark')
    flat(1.0, -0.2 + 0.5 * rnd(181), 0.5, 'lime')
    flat(0.2, -0.9, 0.45, 'grassDark')
    // The path: flat stones winding in from the front edge
    for (let k = 0; k < 4; k++)
      flat(
        (rnd(182 + k) - 0.5) * 0.3,
        1.75 - k * 0.32,
        0.13 + 0.04 * rnd(186 + k),
        'path',
        0.025,
      )
    // Tufts of three blades, kept off the middle where the buildings stand
    for (let k = 0; k < 10; k++) {
      const a = rnd(190 + k) * Math.PI * 2
      const d = 1.0 + 0.75 * rnd(200 + k)
      const [x, z] = [Math.sin(a) * d, Math.cos(a) * d * 0.95]
      if (Math.abs(x) < 1.3 && Math.abs(z - 0.15) < 0.6) continue
      for (let b = 0; b < 3; b++) {
        const blade = mesh(
          new THREE.ConeGeometry(0.035, 0.2 + 0.1 * rnd(210 + k + b), 4),
          mat(GREENS[(k + b) % 5]),
          [x + (b - 1) * 0.06, 0.1, z + (b % 2) * 0.05],
        )
        blade.rotation.z = (b - 1) * 0.35
        blade.castShadow = false
        out.push(blade)
      }
    }
    for (let k = 0; k < 3; k++) {
      const a = rnd(220 + k) * Math.PI * 2
      out.push(
        mesh(
          new THREE.DodecahedronGeometry(0.06 + 0.04 * rnd(223 + k), 0),
          mat('rock'),
          [Math.sin(a) * 1.5, 0.04, Math.cos(a) * 1.5],
        ),
      )
    }
    return out
  }

  const hemisphere = (r: number) =>
    new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)

  /**
   * One extra per islet, picked from a pool, so islets differ:
   * a giant flower, mushrooms, a bunny, a bird or crystals.
   */
  function whimsy(rnd: (slot: number) => number): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    const around = (slot: number, spread: number, d: number) => {
      const a = Math.PI + (rnd(slot) - 0.5) * spread
      return [Math.sin(a) * d, Math.cos(a) * d] as const
    }
    const pool: (() => void)[] = []
    pool.push(() => {
      // A giant lotus on a tall stem, with one broad leaf
      const [x, z] = around(101, 2, 1.95)
      const tall = 1.2 + 0.7 * rnd(102)
      out.push(
        mesh(new THREE.CylinderGeometry(0.04, 0.06, tall, 6), mat('moss'), [
          x,
          tall / 2,
          z,
        ]),
        ...pad(x + 0.35, tall * 0.45, z + 0.1, 0.5),
        ...lotus(
          x,
          tall,
          z,
          1.7,
          rnd(103) < 0.6 ? 'flower' : 'cream',
          [1, 0.5, 0.1][Math.floor(rnd(104) * 3)],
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
          [-1.5, (2.38 + TERRACE) / DECOR, -1.45],
        ),
        mesh(
          new THREE.ConeGeometry(0.03, 0.08, 5).rotateX(Math.PI / 2),
          mat('roof'),
          [-1.5, (2.4 + TERRACE) / DECOR, -1.36],
        ),
      ),
    )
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
    // Shuffle by seed, then take three
    pool
      .map((add, i) => ({ add, key: rnd(200 + i) }))
      .sort((a, b) => a.key - b.key)
      .slice(0, 1)
      .forEach(({ add }) => add())
    return out
  }

  /**
   * A lotus: three rings of soft, rounded petals round a golden heart, glowing like a lamp. `open` runs
   * from 0, a closed bud, to 1, fully open.
   */
  function lotus(
    x: number,
    y: number,
    z: number,
    size: number,
    colour: 'flower' | 'cream' = 'flower',
    open = 1,
  ): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    // Petals fade from a pale base to a blushing tip; inner rings blush deeper
    const base = palette.cream.clone().lerp(WHITE, 0.7)
    const tip =
      colour === 'flower'
        ? palette.flower.clone().offsetHSL(-0.02, 0.15, -0.12)
        : palette.flower.clone().lerp(WHITE, 0.35)
    const shade = new THREE.Color()
    let ring = 0
    for (const [count, tilt, long] of [
      [8, 1.15, 1],
      [7, 0.75, 0.95],
      [5, 0.35, 0.85],
    ]) {
      const lean = tilt * (0.15 + 0.85 * open)
      const blush = 0.75 + 0.25 * ring++
      const geo = new THREE.SphereGeometry(1, 6, 4).scale(
        0.17 * size,
        0.34 * size * long,
        0.07 * size,
      )
      const at = geo.attributes.position
      const colours = new Float32Array(at.count * 3)
      for (let i = 0; i < at.count; i++) {
        // 0 at the petal's foot, 1 at its tip
        const t = (at.getY(i) / (0.34 * size * long) + 1) / 2
        shade.copy(base).lerp(tip, Math.min(1, t ** 1.8 * blush * 1.3))
        shade.toArray(colours, i * 3)
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colours, 3))
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + tilt
        const reach = Math.sin(lean) * 0.28 * size
        const petal = mesh(
          // A soft, rounded petal: a flattened egg
          k ? geo.clone() : geo,
          petals,
          [
            x + Math.sin(a) * reach,
            y + 0.3 * size * long * Math.cos(lean),
            z + Math.cos(a) * reach,
          ],
        )
        // Lean each petal out from the heart
        petal.rotation.set(lean, a, 0, 'YXZ')
        petal.castShadow = false
        out.push(petal)
      }
    }
    // Only an open flower shows its heart
    if (open > 0.6)
      out.push(
        mesh(
          new THREE.CylinderGeometry(0.12 * size, 0.07 * size, 0.14 * size, 8),
          mat('gold', true),
          [x, y + 0.12 * size, z],
        ),
      )
    return out
  }

  /**
   * A lotus leaf: a thin leaf that dips to its middle and curls in slow waves at the edge, with
   * a few drops of dew. Each one waves its own way.
   */
  function pad(
    x: number,
    y: number,
    z: number,
    r: number,
    key: 'leaf' | 'lime' | 'moss' = 'moss',
  ): THREE.Object3D[] {
    const turn = x * 7 + z * 13 + r * 5
    // How high the leaf's surface sits at a point, above its middle
    const lift = (a: number, t: number) =>
      r * (0.26 * t * t + 0.1 * Math.sin(3 * a + turn) * t * t)
    const geo = new THREE.CylinderGeometry(r, r, r * 0.05, 18, 2)
    const at = geo.attributes.position
    for (let i = 0; i < at.count; i++) {
      const [px, pz] = [at.getX(i), at.getZ(i)]
      const a = Math.atan2(px, pz)
      const t = Math.hypot(px, pz) / r
      // A wavy outline, not a perfect circle
      const wide = 1 + 0.08 * Math.sin(5 * a + turn * 2) * t
      at.setXYZ(i, px * wide, at.getY(i) + lift(a, t), pz * wide)
    }
    geo.computeVertexNormals()
    const out: THREE.Object3D[] = [mesh(geo, mat(key), [x, y, z])]
    for (const [a, d, size] of [
      [turn + 1.6, 0.5, 0.07],
      [turn + 2.1, 0.68, 0.045],
      [turn + 4.2, 0.35, 0.055],
    ]) {
      const drop = mesh(
        new THREE.SphereGeometry(r * size, 5, 3).scale(1, 0.6, 1),
        mat('water', true),
        [
          x + Math.sin(a) * r * d,
          y + r * 0.04 + lift(a, d),
          z + Math.cos(a) * r * d,
        ],
      )
      drop.castShadow = false
      out.push(drop)
    }
    return out
  }

  /**
   * A cluster of plants growing from one spot, so greenery reads as a few bunches, not a scatter.
   * Three kinds: a tall stack of lily pads under white lotuses, a low pink lotus bunch round a
   * golden pad, or reeds with cattails over small pads.
   */
  function grove(
    x: number,
    z: number,
    scale: number,
    kind: number,
    rnd: (slot: number) => number,
    slot: number,
  ): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    const stem = (dx: number, tall: number, dz: number, lean = 0) => {
      const m = mesh(
        new THREE.CylinderGeometry(0.03, 0.045, tall, 5),
        mat('moss'),
        [dx, tall / 2, dz],
      )
      m.rotation.z = lean
      out.push(m)
    }
    // A pad on its stem; pads overlap at different heights like a stack of plates
    const leaf = (
      dx: number,
      tall: number,
      dz: number,
      r: number,
      key: Parameters<typeof pad>[4],
    ) => {
      stem(dx, tall, dz)
      out.push(...pad(dx, tall, dz, r, key))
    }
    const bloom = (
      dx: number,
      tall: number,
      dz: number,
      size: number,
      colour: 'flower' | 'cream',
      open = 1,
    ) => {
      stem(dx, tall, dz)
      out.push(...lotus(dx, tall, dz, size, colour, open))
    }
    const bud = (
      dx: number,
      tall: number,
      dz: number,
      colour: 'flower' | 'cream',
    ) => {
      stem(dx, tall, dz)
      out.push(
        mesh(
          new THREE.SphereGeometry(0.11, 6, 5).scale(1, 1.7, 1),
          mat(colour, true),
          [dx, tall + 0.12, dz],
        ),
      )
    }
    const j = (k: number) => (rnd(slot + k) - 0.5) * 0.2
    if (kind === 0) {
      leaf(0.1 + j(1), 1.55, -0.1, 0.62, 'moss')
      leaf(-0.45, 0.95 + j(2), 0.1, 0.5, 'lime')
      leaf(0.5, 0.65, 0.2 + j(3), 0.55, 'leaf')
      leaf(-0.1, 0.3, 0.45, 0.42, 'moss')
      bloom(0.05, 2.3, 0.05, 0.85, 'cream')
      bloom(-0.3, 1.5, 0.35, 0.6, 'cream', 0.45)
      bud(-0.6, 1.9 + j(4), -0.15, 'cream')
    } else if (kind === 1) {
      leaf(0, 0.45, 0, 0.6, 'leaf')
      leaf(-0.55, 0.3 + j(1), 0.25, 0.45, 'leaf')
      leaf(0.5, 0.7, -0.15 + j(2), 0.5, 'moss')
      leaf(0.25, 0.2, 0.5, 0.35, 'lime')
      bloom(-0.15, 1.15, 0.1, 0.8, 'flower')
      bloom(0.45, 1.3 + j(3), 0.25, 0.55, 'flower', 0.4)
      bud(-0.5, 0.95, -0.2, 'flower')
      bloom(0.1, 1.6, -0.25, 0.45, 'flower', 0)
    } else {
      for (let k = 0; k < 7; k++) {
        const [dx, dz] = [
          (rnd(slot + 10 + k) - 0.5) * 0.8,
          (rnd(slot + 20 + k) - 0.5) * 0.6,
        ]
        const tall = 1.0 + 1.1 * rnd(slot + 30 + k)
        stem(dx, tall, dz, (rnd(slot + 40 + k) - 0.5) * 0.25)
        // Every other reed carries a cattail
        if (k % 2 === 0)
          out.push(
            mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.34, 6), mat('wood'), [
              dx,
              tall,
              dz,
            ]),
          )
      }
      leaf(-0.4, 0.25, 0.4, 0.42, 'lime')
      leaf(0.4, 0.4, 0.3, 0.36, 'leaf')
      bloom(0.05, 0.55, 0.5, 0.5, rnd(slot + 5) < 0.5 ? 'cream' : 'flower')
    }
    const g = new THREE.Group()
    g.add(...out)
    g.position.set(x, 0, z)
    g.scale.setScalar(scale)
    // Turn each cluster its own way
    g.rotation.y = (rnd(slot + 6) - 0.5) * 1.2
    return [g]
  }

  /**
   * The tall plant at the back of an islet, slim so it covers nothing: a lily pad held up like
   * a parasol, a lotus seed head beside a tall bud, or a stand of bulrushes.
   */
  function tree(x: number, z: number, rnd: (slot: number) => number) {
    const kind = Math.floor(rnd(90) * 3)
    const stalk = (dx: number, tall: number, dz: number, thick = 0.06) =>
      mesh(
        new THREE.CylinderGeometry(thick * 0.7, thick, tall, 6),
        mat('moss'),
        [x + dx, tall / 2, z + dz],
      )
    if (kind === 0)
      return [
        stalk(0, 2.25, 0, 0.08),
        ...pad(x, 2.25, z, 0.85, 'leaf'),
        stalk(0.45, 1.3, 0.3),
        ...pad(x + 0.45, 1.3, z + 0.3, 0.5, 'lime'),
        ...(rnd(95) < 0.5
          ? lotus(x - 0.5, 2.3, z + 0.35, 0.5, 'flower', 0.8)
          : []),
      ]
    if (kind === 1) {
      // A seed head: a flat-topped cup dotted with seeds
      const out: THREE.Object3D[] = [
        stalk(0, 2.0, 0, 0.07),
        mesh(new THREE.CylinderGeometry(0.42, 0.14, 0.4, 10), mat('lime'), [
          x,
          2.15,
          z,
        ]),
        stalk(0.4, 1.5, 0.25),
        ...lotus(x + 0.4, 1.5, z + 0.25, 0.7, 'cream', 0),
        stalk(-0.35, 0.8, 0.3),
        ...pad(x - 0.35, 0.8, z + 0.3, 0.45),
      ]
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2
        out.push(
          mesh(new THREE.SphereGeometry(0.06, 6, 5), mat('moss'), [
            x + Math.sin(a) * 0.24,
            2.36,
            z + Math.cos(a) * 0.24,
          ]),
        )
      }
      return out
    }
    const out: THREE.Object3D[] = []
    for (let k = 0; k < 6; k++) {
      const [dx, dz] = [(rnd(91 + k) - 0.5) * 0.7, (rnd(97 + k) - 0.5) * 0.5]
      const tall = k ? 1.2 + 1.0 * rnd(103 + k) : 2.2
      out.push(stalk(k ? dx : 0, tall, k ? dz : 0))
      if (k % 2 === 0)
        out.push(
          mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.4, 6), mat('wood'), [
            x + (k ? dx : 0),
            tall,
            z + (k ? dz : 0),
          ]),
        )
    }
    out.push(stalk(0.4, 0.5, 0.35), ...pad(x + 0.4, 0.5, z + 0.35, 0.4, 'lime'))
    return out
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
    if (role === 'last') {
      // A finish gate with a neon ring: where things end up
      const ring = mesh(
        new THREE.TorusGeometry(0.42, 0.07, 8, 20),
        mat('flower', true),
        [0.8, 1.05, -1.55],
      )
      return [
        mesh(
          new THREE.BoxGeometry(0.12, 0.6, 0.12),
          mat('cream'),
          [0.8, 0.3, -1.55],
        ),
        ring,
        mesh(
          new THREE.SphereGeometry(0.1, 8, 6),
          mat('gold', true),
          [0.8, 1.05, -1.55],
        ),
      ]
    }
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
  // Nature has grown over every building, which is drawn big: a few per islet, each a landmark
  for (const tiers of Object.values(buildings))
    for (const design of tiers.flat()) {
      design.push(...overgrow(design))
      for (const { geometry } of design) geometry.scale(2.3, 2.3, 2.3)
    }

  /** Moss on the roof, leafy clumps at the foot and a vine down the front of a building. */
  function overgrow(design: Part[]): Part[] {
    const bounds = new THREE.Box3()
    for (const { geometry } of design) {
      geometry.computeBoundingBox()
      bounds.union(geometry.boundingBox!)
    }
    const size = bounds.getSize(new THREE.Vector3())
    const w = Math.max(size.x, size.z)
    const top = bounds.max.y
    return [
      part(new THREE.IcosahedronGeometry(w * 0.3, 0).scale(1, 0.3, 1), 'moss', [
        w * 0.08,
        top - w * 0.04,
        0,
      ]),
      part(new THREE.IcosahedronGeometry(w * 0.2, 0), 'leaf', [
        -w * 0.5,
        w * 0.14,
        w * 0.25,
      ]),
      // A bud on the moss, a doorstep, a lantern on a post, and vines down the front
      part(
        new THREE.ConeGeometry(w * 0.07, w * 0.2, 5),
        'flower',
        [w * 0.08, top + w * 0.12, 0],
        true,
      ),
      part(new THREE.CylinderGeometry(w * 0.22, w * 0.25, 0.03, 10), 'path', [
        0,
        0.015,
        bounds.max.z + w * 0.16,
      ]),
      part(new THREE.CylinderGeometry(0.012, 0.012, top * 0.6, 5), 'rockDark', [
        w * 0.55,
        top * 0.3,
        bounds.max.z,
      ]),
      part(
        new THREE.SphereGeometry(w * 0.07, 8, 6),
        'glow',
        [w * 0.55, top * 0.62, bounds.max.z],
        true,
      ),
      part(new THREE.BoxGeometry(0.025, top * 0.5, 0.025), 'moss', [
        -w * 0.25,
        top * 0.72,
        bounds.max.z * 0.9,
      ]),
      part(new THREE.IcosahedronGeometry(w * 0.06, 0), 'lime', [
        -w * 0.25,
        top * 0.45,
        bounds.max.z * 0.9,
      ]),
      part(new THREE.BoxGeometry(0.025, top * 0.3, 0.025), 'lime', [
        w * 0.3,
        top * 0.82,
        bounds.max.z * 0.9,
      ]),
    ]
  }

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
      part(new THREE.SphereGeometry(0.08, 8, 6), 'flower', [x, 0.15, z], true),
    ),
  ]

  /** What an islet gains as its Island tier rises. Tier 0 is the plain, lived-in islet. */
  function growth(tier: number): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    if (tier >= 1)
      // A big fern unfurling at the back
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2
        const leaf = mesh(
          new THREE.SphereGeometry(0.3, 6, 4).scale(1.4, 0.12, 0.45),
          mat(k % 2 ? 'leaf' : 'lime'),
          [1.55 + Math.cos(a) * 0.3, 0.25, -1.0 + Math.sin(a) * 0.3],
        )
        leaf.rotation.set(0, -a, 0.5)
        out.push(leaf)
      }
    if (tier >= 2)
      for (const [x, z] of [
        [-0.5, -1.9],
        [-0.2, -2.05],
        [0.15, -1.95],
      ])
        out.push(...lotus(x, 0.02, z, 0.4, x < -0.3 ? 'cream' : 'flower'))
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

  /** A koi that flies round an islet, nose towards +x. Each one gets its own colours. */
  function koi(seed: number): THREE.Group {
    const [body, patch] = (
      [
        ['cream', 'tech'],
        ['tech', 'cream'],
        ['gold', 'flower'],
      ] as const
    )[Math.floor(rand(seed, 70) * 3)]
    const g = new THREE.Group()
    const fin = (
      x: number,
      y: number,
      z: number,
      long: number,
      turn: number,
    ) => {
      const f = mesh(
        new THREE.ConeGeometry(0.16, long, 4).scale(1, 1, 0.2),
        mat(patch),
        [x, y, z],
      )
      f.rotation.z = turn
      return f
    }
    g.add(
      mesh(
        new THREE.SphereGeometry(0.5, 10, 8).scale(1, 0.5, 0.42),
        mat(body),
        [0, 0, 0],
      ),
      // Patches on the back
      mesh(
        new THREE.SphereGeometry(0.2, 8, 6).scale(1, 0.5, 0.9),
        mat(patch),
        [0.15, 0.17, 0],
      ),
      mesh(
        new THREE.SphereGeometry(0.14, 8, 6).scale(1, 0.5, 0.9),
        mat(patch),
        [-0.2, 0.15, 0.03],
      ),
      mesh(
        new THREE.SphereGeometry(0.04, 6, 5),
        mat('wood'),
        [0.4, 0.06, 0.11],
      ),
      mesh(
        new THREE.SphereGeometry(0.04, 6, 5),
        mat('wood'),
        [0.4, 0.06, -0.11],
      ),
      // A long forked tail, then the back fin
      fin(-0.72, 0.16, 0, 0.7, -2.2),
      fin(-0.72, -0.16, 0, 0.7, -0.95),
      fin(0, 0.3, 0, 0.3, 0.3),
    )
    for (const side of [-1, 1]) {
      const f = fin(0.15, -0.1, side * 0.24, 0.4, -2.4)
      f.rotation.x = side * 0.9
      g.add(f)
    }
    g.traverse((o) => (o.castShadow = false))
    const baked = bake(g)
    baked.scale.setScalar(0.8)
    return baked
  }

  /**
   * The Home building, standing in the middle of the Home Island: a rounded cream and teal house
   * with neon signs, lit rooms, a roof tank, a solar panel and a dish, half taken back by plants.
   */
  function home(): THREE.Group {
    const g = new THREE.Group()
    const b = (
      w: number,
      h: number,
      d: number,
      key: keyof Palette,
      at: [number, number, number],
      glow = false,
    ) => mesh(new THREE.BoxGeometry(w, h, d), mat(key, glow), at)
    const turned = (o: THREE.Mesh, x: number, y: number, z: number) => {
      o.rotation.set(x, y, z)
      return o
    }
    g.add(
      // Ground floor, the teal wing and the upper room with its rounded roof
      b(1.5, 0.8, 1.1, 'cream', [-0.2, 0.4, 0]),
      b(0.7, 1.5, 1.0, 'water', [0.85, 0.75, 0]),
      b(1.0, 0.6, 0.9, 'cream', [-0.3, 1.1, -0.05]),
      turned(
        mesh(
          new THREE.CylinderGeometry(0.45, 0.45, 1.0, 12, 1, false, 0, Math.PI),
          mat('cream'),
          [-0.3, 1.4, -0.05],
        ),
        0,
        0,
        Math.PI / 2,
      ),
      // Lit rooms, a door and a pink awning
      b(0.5, 0.36, 0.04, 'glow', [-0.5, 0.45, 0.56], true),
      b(0.6, 0.3, 0.04, 'glow', [-0.3, 1.12, 0.41], true),
      b(0.26, 0.5, 0.04, 'wood', [0.15, 0.25, 0.56]),
      turned(b(0.7, 0.04, 0.45, 'flower', [-0.55, 0.78, 0.72]), 0.35, 0, 0),
      // Neon: a ring window on the teal wing, bars over the door, steps up to it
      mesh(
        new THREE.TorusGeometry(0.2, 0.045, 8, 20),
        mat('flower', true),
        [0.85, 1.0, 0.52],
      ),
      mesh(
        new THREE.CylinderGeometry(0.15, 0.15, 0.03, 16).rotateX(Math.PI / 2),
        mat('glow', true),
        [0.85, 1.0, 0.51],
      ),
      b(0.4, 0.06, 0.04, 'flower', [0.15, 0.62, 0.57], true),
      b(0.4, 0.07, 0.3, 'flower', [0.15, 0.04, 0.85], true),
      b(0.4, 0.07, 0.3, 'flower', [0.15, 0.1, 0.72], true),
      // Roof: tank on legs, tilted solar panel, mast and dish
      mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 0.34, 12),
        mat('roof'),
        [0.85, 1.92, -0.15],
      ),
      mesh(
        new THREE.ConeGeometry(0.24, 0.12, 12),
        mat('wood'),
        [0.85, 2.15, -0.15],
      ),
      b(0.3, 0.25, 0.3, 'rockDark', [0.85, 1.62, -0.15]),
      turned(b(0.5, 0.04, 0.36, 'rockDark', [0.15, 0.86, 0.2]), 0.5, 0, 0),
      b(0.04, 0.7, 0.04, 'rockDark', [-0.7, 2.0, -0.2]),
      mesh(
        new THREE.SphereGeometry(0.06, 8, 6),
        mat('flower', true),
        [-0.7, 2.38, -0.2],
      ),
      turned(
        mesh(
          new THREE.SphereGeometry(0.24, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
          mat('cream'),
          [0.9, 1.6, 0.3],
        ),
        2.2,
        0,
        -0.4,
      ),
      // Taken back by plants: moss on the roofs, vines down the front, a lotus by the door
      mesh(
        new THREE.IcosahedronGeometry(0.3, 0).scale(1, 0.4, 1),
        mat('moss'),
        [-0.75, 0.86, 0.3],
      ),
      mesh(
        new THREE.IcosahedronGeometry(0.26, 0).scale(1, 0.45, 1),
        mat('lime'),
        [-0.05, 1.86, -0.1],
      ),
      mesh(
        new THREE.IcosahedronGeometry(0.22, 0),
        mat('leaf'),
        [1.25, 0.18, 0.4],
      ),
      b(0.06, 0.6, 0.05, 'moss', [0.62, 1.2, 0.52]),
      b(0.06, 0.4, 0.05, 'lime', [1.08, 1.3, 0.52]),
      b(0.06, 0.45, 0.05, 'moss', [-0.85, 0.58, 0.57]),
      ...lotus(-0.75, 0.02, 0.85, 0.5),
    )
    g.position.set(0, 0, 0.1)
    const baked = bake(g)
    baked.scale.setScalar(0.95)
    return baked
  }

  const dispose = () => mats.forEach((m) => m.dispose())

  return {
    islet,
    clouds,
    koi,
    home,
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
const LAND = 0.7
/** How high the terrace at the back of an islet stands. */
const TERRACE = 0.6
const DECOR = 1.5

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
