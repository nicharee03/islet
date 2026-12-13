import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  levelAt,
  PLATFORM,
  raisedSpot,
  upperLevel,
  type ZoneRole,
} from './describeWorld'
import { ITEM_TIERS } from './tiers'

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
/** How an Island's buildings look: overgrown concrete ruins (nature), or patched-up pods (tech). */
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
// Plant greens only: nothing that grows shares the ground's grass colours
const GREENS = ['moss', 'lime', 'leaf'] as const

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
  function islet(
    role: ZoneRole,
    seed: number,
    tier = 0,
    things = 0,
  ): THREE.Group {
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
          new THREE.ConeGeometry(r * 0.55, 1.1 + 0.9 * rnd(6), 10, 2).rotateX(
            Math.PI,
          ),
          seed,
        ),
        mat('rockDark'),
        [0, -2.55 - 0.45 * rnd(6), 0],
      ),
    )
    // A thick lip of moss all round the edge
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2
      const k = edge(a, seed)
      const tuft = mesh(
        new THREE.IcosahedronGeometry(0.32, 0),
        mat(GREENS[i % 3]),
        [Math.sin(a) * r * k, -0.3, Math.cos(a) * r * k],
      )
      tuft.scale.y = 1.6
      base.add(tuft)
    }
    // Vines hanging thick over the rock, each ending in a leafy tuft
    for (let i = 0; i < 4; i++) {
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
    // Each islet is composed, not scattered. The building is the middle. Plants mass on the
    // right: a low cluster beside the building and the tall plant behind it, on the low ground,
    // since it is tall enough already. Water keeps to the left. The upper level carries low
    // things only: the building, or the role's marker. The rest is left as open grass.
    const high = raisedSpot(seed, things) === 0
    const groveSide = 1
    const groveAt = pre([1.5, 0.25])
    const treeAt = pre([1.25, -1.15])
    decor.push(
      ...grove(groveAt[0], groveAt[1], 0.36, Math.floor(rnd(40) * 3), rnd, 41),
    )
    // The tree keeps its own size; only its place moves in with the land
    g.add(...tree(treeAt[0], treeAt[1], rnd))
    // Things made of several pieces go up a level together; loose growth goes piece by piece
    const bunches = [
      [...decor],
      // A piece of salvage on half the islets, in the yard at the front right, where the
      // Cluster's containers stand
      rnd(231) < 0.5 ? [] : moved(salvage(rnd), pre([1.25, 0.98])),
      // The role's marker stands on the upper level, behind and left of the building
      moved(props(role), pre(high ? [-0.95, -1.05] : [-0.65, -1.1])),
    ]
    const loose = growth(tier, treeAt)
    decor.push(...bunches[1], ...bunches[2], ...loose)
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
    // Whatever stands on the upper level goes up with it
    const up = (x: number, z: number) => levelAt(seed, things, x, z)
    const raise = (objs: THREE.Object3D[]) => {
      if (!objs.length) return
      const h = up(
        objs.reduce((sum, o) => sum + o.position.x, 0) / objs.length,
        objs.reduce((sum, o) => sum + o.position.z, 0) / objs.length,
      )
      for (const o of objs) o.position.y += h
    }
    bunches.forEach(raise)
    loose.forEach((o) => raise([o]))
    g.add(...decor)
    g.add(
      ...terrain(tier),
      ...upper(seed, things, rnd, groveSide),
      ...ground(rnd),
    )
    return bake(g)
  }

  /**
   * Depth on an islet, in its final size: a low shelf with a pond off the front left, on the
   * water side. At the top Island tier a stream runs off the rim into the pond, and the pond
   * spills over.
   */
  function terrain(tier: number): THREE.Object3D[] {
    const [sx, sz] = [-1.45, 1.6]
    const out = [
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
        sx - 0.1,
        -0.5,
        sz,
      ]),
      ...pad(sx - 0.15, -0.44, sz + 0.05, 0.22, 'lime'),
    ]
    if (tier >= 4) {
      const falls = [
        mesh(new THREE.BoxGeometry(0.18, 0.5, 0.05), mat('water'), [
          sx + 0.12,
          -0.25,
          sz - 0.3,
        ]),
        mesh(new THREE.BoxGeometry(0.18, 1.1, 0.05), mat('water'), [
          sx - 0.25,
          -1.05,
          sz + 0.4,
        ]),
      ]
      falls[0].rotation.y = falls[1].rotation.y = -0.6
      for (const fall of falls) fall.castShadow = false
      out.push(...falls)
    }
    return out
  }

  /**
   * The islet's upper level: a broad step of land, layered like the islet itself (grass, soil,
   * rock), with stone stairs down and, where a building stands on it, a pond that spills over
   * the edge as a waterfall into a pool below, or off the islet into a lily pond floating
   * under it. describeWorld says where it is (see upperLevel) and lifts what stands on it.
   * `grove` is the side the plant cluster is on, so the water keeps clear of it.
   */
  function upper(
    seed: number,
    things: number,
    rnd: (slot: number) => number,
    grove: number,
  ): THREE.Object3D[] {
    const { x, z, r } = upperLevel(seed, things)
    const spot = raisedSpot(seed, things)
    const top = PLATFORM
    // The way down: towards the building on it, or off to the side when the middle is taken
    // straight out to the path at the front, so rim, path, stairs and door are one line
    const [fx, fz] = spot < 0 ? [-0.9, 0.6] : [0, 1.2]
    const front = Math.atan2(fx - x, fz - z)
    const along = (a: number, d: number): [number, number] => [
      x + Math.sin(a) * d,
      z + Math.cos(a) * d,
    ]
    // An uneven outline, different on every islet, never smaller than the building needs
    const [p1, p2] = [rnd(230) * 6.3, rnd(232) * 6.3]
    const R = (a: number) =>
      r *
      (0.94 +
        0.08 * (1 + Math.sin(2 * a + p1)) +
        0.05 * (1 + Math.sin(3 * a + p2)))
    // On half the islets the way down is a grassy slope; the rest have stairs, and slope
    // away somewhere else
    const sloped = rnd(231) < 0.5
    const lean = sloped ? front : front + grove * 2.3
    const slope = (a: number) =>
      (sloped ? 0.6 : 0.4) * Math.max(0, Math.cos(a - lean)) ** 4
    const out: THREE.Object3D[] = [
      // Rock runs down into the islet, so where the level overhangs the rim it has a cliff
      mesh(
        bank(
          top + 0.24,
          18,
          (a) => R(a) - 0.02,
          (a) => R(a) + 0.07,
        ),
        mat('rock'),
        [x, (top - 0.36) / 2, z],
      ),
      // Grass over the top, tucked in behind the rock except where it runs down as a slope
      mesh(
        bank(top, 18, R, (a) => R(a) - 0.06 + slope(a)),
        mat('grass'),
        [x, top / 2, z],
      ),
    ]
    if (!sloped)
      for (let k = 0; k < 3; k++) {
        const h = top * (1 - (k + 1) / 4)
        const [sx, sz] = along(front, R(front) + 0.1 + k * 0.17)
        const step = mesh(new THREE.BoxGeometry(0.5, h, 0.2), mat('path'), [
          sx,
          h / 2,
          sz,
        ])
        step.rotation.y = front
        out.push(step)
      }
    // Moss at the foot of the wall and vines over its edge, beside the stairs
    const away = grove
    for (const a of [front + away * 0.75, front + away * 1.5]) {
      const [mx, mz] = along(a, R(a) + 0.08)
      const [vx, vz] = along(a + away * 0.3, R(a + away * 0.3) + 0.07)
      const moss = mesh(new THREE.IcosahedronGeometry(0.17, 0), mat('moss'), [
        mx,
        0.1,
        mz,
      ])
      moss.scale.y = 0.6
      const vine = mesh(new THREE.BoxGeometry(0.07, 0.22, 0.07), mat('leaf'), [
        vx,
        top - 0.13,
        vz,
      ])
      vine.rotation.y = a
      if (Math.hypot(mx, mz) < 1.7) out.push(moss)
      out.push(vine)
    }
    if (spot < 0) return out
    // Water: a pond on the level, a channel to the edge, and the fall
    const side = -away
    const w = front + side * 0.75
    const flat = (
      cx: number,
      cz: number,
      pr: number,
      key: keyof Palette,
      y: number,
      h = 0.02,
    ) => {
      const m = mesh(new THREE.CylinderGeometry(pr, pr, h, 12), mat(key), [
        cx,
        y,
        cz,
      ])
      m.castShadow = false
      return m
    }
    const rw = R(w)
    const [px, pz] = along(w, rw - 0.32)
    const [cx, cz] = along(w, rw - 0.12)
    const channel = mesh(new THREE.BoxGeometry(0.2, 0.02, 0.34), mat('water'), [
      cx,
      top + 0.012,
      cz,
    ])
    channel.rotation.y = w
    channel.castShadow = false
    const [ex, ez] = along(w, rw + 0.07)
    const [lx, lz] = along(w, rw + 0.3)
    const landed = Math.hypot(lx, lz) < 1.55
    const drop = landed ? top : DROP
    const fall = mesh(new THREE.BoxGeometry(0.2, drop, 0.05), mat('water'), [
      ex,
      top + 0.02 - drop / 2,
      ez,
    ])
    fall.rotation.y = w
    fall.castShadow = false
    out.push(
      flat(px, pz, 0.28, 'water', top + 0.012),
      ...pad(px + 0.08, top + 0.03, pz - 0.06, 0.1),
      channel,
      fall,
    )
    // Stones round the pond, never on it
    for (const a of [w + 2.2, w - 2.2, w + Math.PI]) {
      const stone = mesh(new THREE.IcosahedronGeometry(0.09, 0), mat('path'), [
        px + Math.sin(a) * 0.34,
        top + 0.03,
        pz + Math.cos(a) * 0.34,
      ])
      stone.scale.y = 0.6
      out.push(stone)
    }
    if (landed)
      out.push(
        flat(lx, lz, 0.38, 'rock', 0.02, 0.04),
        flat(lx, lz, 0.32, 'water', 0.045),
        ...pad(lx - 0.1, 0.06, lz + 0.08, 0.12, 'lime'),
      )
    else {
      const [bx, bz] = along(w, rw + 0.5)
      out.push(
        mesh(new THREE.CylinderGeometry(0.6, 0.52, 0.12, 14), mat('water'), [
          bx,
          top - DROP + 0.05,
          bz,
        ]),
        mesh(new THREE.CylinderGeometry(0.64, 0.34, 0.32, 11), mat('rock'), [
          bx,
          top - DROP - 0.15,
          bz,
        ]),
        ...pad(bx + 0.18, top - DROP + 0.13, bz + 0.2, 0.16),
        ...lotus(bx - 0.2, top - DROP + 0.12, bz - 0.15, 0.4),
      )
    }
    return out
  }

  /**
   * Detail on the grass, in the islet's final size: patches of darker and lighter grass, a
   * stone path in from the front, and tufts of blades.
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
    flat(1.0, -0.2 + 0.5 * rnd(181), 0.5, 'grassDark')
    // The path: flat stones winding in from the front edge
    for (let k = 0; k < 4; k++)
      flat(
        (rnd(182 + k) - 0.5) * 0.12,
        1.62 - k * 0.3,
        0.13 + 0.04 * rnd(186 + k),
        'path',
        0.025,
      )
    // Tufts of three blades, kept off the middle where the buildings stand
    for (let k = 0; k < 5; k++) {
      const a = rnd(190 + k) * Math.PI * 2
      const d = 1.0 + 0.75 * rnd(200 + k)
      const [x, z] = [Math.sin(a) * d, Math.cos(a) * d * 0.95]
      if (Math.abs(x) < 1.3 && Math.abs(z - 0.15) < 0.6) continue
      for (let b = 0; b < 3; b++) {
        const blade = mesh(
          new THREE.ConeGeometry(0.035, 0.2 + 0.1 * rnd(210 + k + b), 4),
          mat(GREENS[(k + b) % 3]),
          [x + (b - 1) * 0.06, 0.1, z + (b % 2) * 0.05],
        )
        blade.rotation.z = (b - 1) * 0.35
        blade.castShadow = false
        out.push(blade)
      }
    }
    return out
  }

  const hemisphere = (r: number) =>
    new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)

  /**
   * One piece of salvage per islet, picked by seed, so islets differ: rusty barrels, a broken
   * pillar with its rebar showing, or old tyres gone to moss.
   */
  function salvage(rnd: (slot: number) => number): THREE.Object3D[] {
    const a = Math.PI + (rnd(121) - 0.5) * 3
    const x = Math.sin(a) * 1.8
    const z = Math.cos(a) * 1.8
    const pick = Math.floor(rnd(200) * 3)
    if (pick === 0) {
      const tipped = mesh(
        new THREE.CylinderGeometry(0.13, 0.13, 0.34, 10),
        mat('cloud'),
        [x + 0.34, 0.13, z + 0.1],
      )
      tipped.rotation.set(0, 0.6, Math.PI / 2)
      return [
        mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.38, 10), mat('roof'), [
          x,
          0.19,
          z,
        ]),
        mesh(
          new THREE.CylinderGeometry(0.145, 0.145, 0.04, 10),
          mat('rockDark'),
          [x, 0.26, z],
        ),
        tipped,
      ]
    }
    if (pick === 1) {
      const fallen = mesh(new THREE.BoxGeometry(0.2, 0.5, 0.2), mat('path'), [
        x + 0.38,
        0.1,
        z + 0.05,
      ])
      fallen.rotation.set(0, 0.4, 1.35)
      return [
        mesh(new THREE.BoxGeometry(0.24, 0.5, 0.24), mat('path'), [x, 0.25, z]),
        ...[-0.05, 0.06].map((d, k) => {
          const bar = mesh(
            new THREE.CylinderGeometry(0.012, 0.012, 0.26, 5),
            mat('roof'),
            [x + d, 0.6, z + d * 0.6],
          )
          bar.rotation.z = k ? -0.35 : 0.25
          return bar
        }),
        fallen,
        mesh(
          new THREE.IcosahedronGeometry(0.12, 0).scale(1, 0.4, 1),
          mat('moss'),
          [x - 0.03, 0.5, z + 0.03],
        ),
      ]
    }
    return [
      ...[0, 1].map((k) =>
        mesh(
          new THREE.TorusGeometry(0.15, 0.07, 6, 12).rotateX(Math.PI / 2),
          mat('rockDark'),
          [x + k * 0.04, 0.07 + k * 0.13, z],
        ),
      ),
      mesh(
        new THREE.IcosahedronGeometry(0.13, 0).scale(1, 0.5, 1),
        mat('moss'),
        [x + 0.04, 0.28, z],
      ),
    ]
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
    // A stem takes its leaf's green, so each pad and its stalk read as one plant
    const stem = (
      dx: number,
      tall: number,
      dz: number,
      lean = 0,
      key: keyof Palette = 'moss',
    ) => {
      const m = mesh(
        new THREE.CylinderGeometry(0.03, 0.045, tall, 5),
        mat(key),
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
      stem(dx, tall, dz, 0, key)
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
      bloom(0.05, 2.3, 0.05, 0.85, 'cream')
      bud(-0.6, 1.9 + j(4), -0.15, 'cream')
    } else if (kind === 1) {
      leaf(0, 0.45, 0, 0.6, 'leaf')
      leaf(-0.55, 0.3 + j(1), 0.25, 0.45, 'leaf')
      leaf(0.5, 0.7, -0.15 + j(2), 0.5, 'moss')
      bloom(-0.15, 1.15, 0.1, 0.8, 'flower')
      bloom(0.1, 1.6, -0.25, 0.45, 'flower', 0)
    } else {
      for (let k = 0; k < 5; k++) {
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
    const stalk = (
      dx: number,
      tall: number,
      dz: number,
      thick = 0.06,
      key: keyof Palette = 'moss',
    ) =>
      mesh(new THREE.CylinderGeometry(thick * 0.7, thick, tall, 6), mat(key), [
        x + dx,
        tall / 2,
        z + dz,
      ])
    if (kind === 0)
      return [
        stalk(0, 2.25, 0, 0.08, 'leaf'),
        ...pad(x, 2.25, z, 0.75, 'leaf'),
        stalk(0.45, 1.3, 0.3, 0.06, 'lime'),
        ...pad(x + 0.45, 1.3, z + 0.3, 0.5, 'lime'),
        ...(rnd(95) < 0.5
          ? lotus(x - 0.5, 2.3, z + 0.35, 0.5, 'flower', 0.8)
          : []),
      ]
    if (kind === 1) {
      // A seed head: a flat-topped cup dotted with seeds
      const out: THREE.Object3D[] = [
        stalk(0, 2.0, 0, 0.07, 'lime'),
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
    out.push(
      stalk(0.4, 0.5, 0.35, 0.06, 'lime'),
      ...pad(x + 0.4, 0.5, z + 0.35, 0.4, 'lime'),
    )
    return out
  }

  function props(role: ZoneRole): THREE.Object3D[] {
    if (role === 'first')
      // A rusted signboard with one strip still lit: where things start
      return [
        mesh(
          new THREE.BoxGeometry(0.08, 1.2, 0.08),
          mat('roof'),
          [0.2, 0.6, -1.6],
        ),
        mesh(
          new THREE.BoxGeometry(0.08, 1.2, 0.08),
          mat('roof'),
          [1.1, 0.6, -1.6],
        ),
        mesh(
          new THREE.BoxGeometry(1.05, 0.7, 0.08),
          mat('rock'),
          [0.65, 0.85, -1.6],
        ),
        mesh(
          new THREE.BoxGeometry(0.8, 0.07, 0.1),
          mat('water', true),
          [0.65, 1.05, -1.6],
        ),
      ]
    if (role === 'middle')
      // A glowing lamp
      return [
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
   * One Item object. The World is what grew back after the cities: buildings are salvaged and
   * weathered, never new. The Item tier makes them bigger and taller. The style picks the kind:
   * a nature Island keeps overgrown concrete ruins, an old windmill and a scrap house on stilts;
   * a tech Island keeps patched-up round pods, a bell tower and a hangar.
   */
  const house = (style: BuildingStyle, tier: number, variant: number) =>
    style === 'nature'
      ? variant < 2
        ? ruin(tier, variant)
        : variant === 2
          ? mill(tier)
          : stilt(tier)
      : variant < 2
        ? pod(tier, variant)
        : variant === 2
          ? bell(tier)
          : hangar(tier)

  /**
   * A concrete ruin somebody moved back into: flat-roofed blocks stepped up to one side, so each
   * storey leaves a terrace. Rust door and plates, a teal neon strip, a pipe, moss and vines.
   * The roof carries a solar panel or a dish.
   */
  function ruin(tier: number, variant: number): Part[] {
    const out: Part[] = []
    // Storeys by Item tier: width, height, depth
    const floors = [
      [[0.4, 0.26, 0.34]],
      [[0.46, 0.32, 0.38]],
      [
        [0.48, 0.3, 0.4],
        [0.34, 0.26, 0.32],
      ],
      [
        [0.5, 0.3, 0.4],
        [0.38, 0.26, 0.34],
        [0.26, 0.24, 0.26],
      ],
    ][tier]
    const [w0, h0, d0] = floors[0]
    const left = -w0 / 2
    let y = 0
    let x = 0
    floors.forEach(([w, h, d], k) => {
      x = left + w / 2
      const front = d / 2
      out.push(
        part(box(w, h, d), 'path', [x, y + h / 2, 0]),
        part(box(w + 0.05, 0.03, d + 0.05), 'rock', [x, y + h + 0.015, 0]),
        part(box(0.025, 0.13, 0.012), 'leaf', [
          x - w * 0.38,
          y + h - 0.05,
          front,
        ]),
        // Age: a damp stain at the foot of the wall, a crack, a broken parapet, a longer vine
        part(box(w * 0.34, h * 0.3, 0.012), 'rock', [
          x - w * 0.02,
          y + h * 0.17,
          front,
        ]),
        part(box(0.01, h * 0.45, 0.014).rotateZ(0.45), 'rockDark', [
          x - w * 0.36,
          y + h * 0.5,
          front,
        ]),
        part(box(w * 0.3, 0.05, 0.03), 'path', [
          x - w * 0.3,
          y + h + 0.055,
          -d / 2,
        ]),
        part(box(0.05, 0.03, 0.03), 'path', [
          x + w * 0.2,
          y + h + 0.045,
          -d / 2,
        ]),
        part(box(0.022, 0.2, 0.012), k % 2 ? 'lime' : 'moss', [
          x + w * 0.42,
          y + h - 0.085,
          front,
        ]),
      )
      if (k === 0)
        out.push(
          part(box(w + 0.06, 0.04, d + 0.06), 'rock', [x, 0.02, 0]),
          part(box(0.1, 0.16, 0.025), 'roof', [x - w * 0.2, 0.1, front]),
          // Tall glass with a neon strip beside it
          part(box(0.13, h * 0.55 + 0.03, 0.014), 'rockDark', [
            x + w * 0.2,
            h * 0.55,
            front,
          ]),
          part(box(0.1, h * 0.55, 0.02), 'water', [
            x + w * 0.2,
            h * 0.55,
            front,
          ]),
          // A rust run under the neon, a vent on the wall, rubble by the corner
          part(box(0.03, h * 0.22, 0.013), 'roof', [
            x + w * 0.2 + 0.08,
            h * 0.16,
            front,
          ]),
          part(box(0.09, 0.06, 0.03), 'cloud', [
            x - w * 0.2,
            h * 0.8,
            front + 0.01,
          ]),
          part(box(0.07, 0.01, 0.035), 'rockDark', [
            x - w * 0.2,
            h * 0.8,
            front + 0.012,
          ]),
          part(new THREE.IcosahedronGeometry(0.045, 0), 'rock', [
            left - 0.05,
            0.03,
            front + 0.03,
          ]),
          part(new THREE.IcosahedronGeometry(0.03, 0), 'path', [
            left + 0.02,
            0.02,
            front + 0.08,
          ]),
          part(
            box(0.016, h * 0.55, 0.025),
            'water',
            [x + w * 0.2 + 0.08, h * 0.55, front],
            true,
          ),
          part(box(0.02, h * 0.7, d * 0.55), 'roof', [
            left - 0.005,
            h * 0.5,
            0,
          ]),
          part(new THREE.CylinderGeometry(0.02, 0.02, h, 6), 'roof', [
            left + w - 0.04,
            h / 2,
            front + 0.02,
          ]),
        )
      else {
        const [below, , deep] = floors[k - 1]
        out.push(
          // A lit room, and a rusty rail along the terrace it leaves
          part(
            box(w * 0.55, h * 0.38, 0.02),
            'glow',
            [x, y + h * 0.55, front],
            true,
          ),
          // Half boarded up
          part(box(w * 0.3, 0.022, 0.03).rotateZ(0.2), 'wood', [
            x - w * 0.14,
            y + h * 0.6,
            front,
          ]),
          part(box(w * 0.3, 0.022, 0.03).rotateZ(-0.12), 'wood', [
            x - w * 0.14,
            y + h * 0.48,
            front,
          ]),
          part(box(below - w, 0.012, 0.012), 'roof', [
            left + (below + w) / 2,
            y + 0.09,
            deep / 2 - 0.01,
          ]),
          part(box(0.012, 0.09, 0.012), 'roof', [
            left + below - 0.01,
            y + 0.045,
            deep / 2 - 0.01,
          ]),
        )
      }
      y += h + 0.03
    })
    if (tier > 0)
      out.push(
        // A canvas awning off the open side
        part(box(0.2, 0.012, d0 * 0.6).rotateZ(-0.25), 'cream', [
          left + w0 + 0.09,
          h0 * 0.72,
          0,
        ]),
        ...[-1, 1].map((s) =>
          part(box(0.012, h0 * 0.62, 0.012), 'roof', [
            left + w0 + 0.18,
            h0 * 0.31,
            s * d0 * 0.27,
          ]),
        ),
      )
    out.push(
      part(
        new THREE.IcosahedronGeometry(0.09, 0).scale(1.3, 0.45, 1.1),
        'moss',
        [x - 0.05, y + 0.02, -0.04],
      ),
      part(box(0.025, 0.1, 0.012), 'moss', [
        left + w0 * 0.75,
        h0 - 0.02,
        d0 / 2,
      ]),
      // Rebar left sticking out of the top, and ivy up one wall
      part(rod(0.14).rotateZ(0.3), 'roof', [x - 0.1, y + 0.06, -0.09]),
      part(rod(0.1).rotateZ(-0.25), 'roof', [x - 0.06, y + 0.04, -0.1]),
      part(
        new THREE.IcosahedronGeometry(0.08, 0).scale(1.2, 1.5, 0.3),
        'leaf',
        [left + 0.07, h0 * 0.45, d0 / 2],
      ),
    )
    if (variant === 0)
      out.push(
        part(box(0.015, 0.08, 0.015), 'rockDark', [x + 0.04, y + 0.04, -0.02]),
        part(box(0.18, 0.012, 0.13).rotateX(0.5), 'cloud', [
          x + 0.04,
          y + 0.09,
          0,
        ]),
      )
    else
      out.push(
        part(rod(0.1), 'rockDark', [x + 0.04, y + 0.05, 0]),
        part(dome(0.07).rotateX(-Math.PI * 0.75), 'cream', [
          x + 0.04,
          y + 0.13,
          0,
        ]),
        part(rod(0.22), 'rockDark', [x - 0.07, y + 0.11, -0.06]),
        part(ball(0.02), 'water', [x - 0.07, y + 0.23, -0.06], true),
      )
    return out
  }

  /**
   * A round pod from before, patched up and lived in: a yellow capsule or a cream egg on a dark
   * base, with a big glass bubble, a porthole, an airlock porch under an awning, a rust ring at
   * its foot and moss on its back. Higher tiers add a glass dome, a chimney and tank, then a
   * second pod on top.
   */
  function pod(tier: number, variant: number): Part[] {
    const hull = variant === 0 ? 'gold' : 'cream'
    const accent = variant === 0 ? 'cream' : 'gold'
    const r = [0.2, 0.24, 0.26, 0.28][tier]
    const sy = variant === 0 ? 0.9 : 1.2
    const cy = 0.07 + r * sy * 0.9
    const on = (a: number, up: number): [number, number, number] => {
      const out = r * Math.sqrt(1 - up * up)
      return [Math.sin(a) * out, cy + r * sy * up, Math.cos(a) * out]
    }
    const out: Part[] = [
      part(
        new THREE.CylinderGeometry(r * 0.75, r * 0.85, 0.1, 12),
        'rockDark',
        [0, 0.05, 0],
      ),
      part(ring(r * 0.86, 0.015).rotateX(Math.PI / 2), 'roof', [0, 0.012, 0]),
      part(ball(r, sy), hull, [0, cy, 0]),
      part(ring(r * 1.005, 0.012).rotateX(Math.PI / 2), 'rockDark', [0, cy, 0]),
      part(ball(r * 0.6), 'water', [
        -Math.sin(0.8) * r * 0.55,
        cy + r * 0.05,
        Math.cos(0.8) * r * 0.55,
      ]),
      part(ring(0.05, 0.014).rotateY(0.6), accent, on(0.6, 0.5)),
      part(disc(0.04).rotateY(0.6), 'glow', on(0.6, 0.5), true),
      // The airlock porch, with a lit lens and an awning
      part(box(0.13, 0.15, 0.12), 'rock', [r * 0.4, 0.075, r * 0.75]),
      part(disc(0.035), 'glow', [r * 0.4, 0.09, r * 0.75 + 0.06], true),
      part(box(0.2, 0.012, 0.15).rotateX(0.3), accent, [
        r * 0.4,
        0.19,
        r * 0.75 + 0.07,
      ]),
      part(
        new THREE.IcosahedronGeometry(r * 0.45, 0).scale(1, 0.4, 1),
        'moss',
        on(2.4, 0.8),
      ),
    ]
    // Age: a rusted belly, rust blooms and a bolted patch on the hull, a second seam, props
    // under the hull and vines off the moss
    const plate = (
      geo: THREE.BufferGeometry,
      key: keyof Palette,
      a: number,
      up: number,
    ) => part(geo.rotateY(a), key, on(a, up))
    out.push(
      part(
        new THREE.SphereGeometry(
          r * 1.012,
          12,
          5,
          0,
          Math.PI * 2,
          Math.PI * 0.7,
          Math.PI * 0.3,
        ).scale(1, sy, 1),
        'roof',
        [0, cy, 0],
      ),
      part(
        ring(r * 1.004, 0.008)
          .scale(1, sy, 1)
          .rotateY(1.25),
        'rockDark',
        [0, cy, 0],
      ),
      plate(disc(0.045), 'roof', -0.15, 0.55),
      plate(disc(0.03), 'roof', 1.5, -0.15),
      plate(disc(0.035), 'roof', -1.7, 0.2),
      plate(box(0.09, 0.075, 0.016), 'rock', 1.25, 0.3),
      plate(box(0.02, 0.11, 0.014), 'moss', -1.3, 0.45),
      plate(box(0.02, 0.07, 0.014), 'lime', 2.0, 0.5),
      ...[-1, 1].map((side) =>
        part(box(0.022, 0.16, 0.022).rotateZ(side * 0.55), 'roof', [
          side * r * 0.85,
          0.07,
          r * 0.2,
        ]),
      ),
    )
    let top = cy + r * sy - 0.02
    if (tier > 1) {
      const h = top + 0.1
      out.push(
        part(new THREE.CylinderGeometry(0.045, 0.045, h, 8), hull, [
          -r * 0.85,
          h / 2,
          -r * 0.4,
        ]),
        part(dome(0.055), 'flower', [-r * 0.85, h, -r * 0.4]),
        part(
          new THREE.CapsuleGeometry(0.07, 0.14, 4, 8).rotateZ(Math.PI / 2),
          'cloud',
          [r * 0.95, cy - 0.02, -r * 0.35],
        ),
      )
    }
    if (tier > 2) {
      const small = r * 0.55
      out.push(
        part(ball(small, sy), hull, [0, top + small * sy * 0.8, 0]),
        part(disc(0.035), 'glow', [0, top + small * sy * 0.8, small], true),
      )
      top += small * sy * 1.8 - 0.02
    }
    if (tier > 0)
      out.push(
        part(
          new THREE.CylinderGeometry(r * 0.4, r * 0.42, 0.03, 12),
          'rockDark',
          [0, top, 0],
        ),
        part(dome(r * 0.34), 'water', [0, top + 0.015, 0]),
        part(rod(0.18), 'rockDark', [-r * 0.5, top + 0.04, -r * 0.2]),
        part(ball(0.022), 'flower', [-r * 0.5, top + 0.14, -r * 0.2], true),
      )
    return out
  }

  /** Bigger with the Item tier, for the kinds built at one size. */
  const sized = (parts: Part[], tier: number, turn = 0) => {
    const k = [0.8, 0.95, 1.1, 1.25][tier]
    for (const { geometry } of parts) geometry.rotateY(turn).scale(k, k, k)
    return parts
  }
  const tube = (r: number, h: number, sides = 10) =>
    new THREE.CylinderGeometry(r, r, h, sides)
  const tuft = (r: number, sy = 0.45) =>
    new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1)

  /**
   * An old windmill: a stone tower held up by timber braces, a walkway, a mossy dome for a
   * cabin, and five patched red sails.
   */
  function mill(tier: number): Part[] {
    const out: Part[] = [
      part(
        new THREE.CylinderGeometry(0.12, 0.2, 0.42, 8),
        'rock',
        [0, 0.21, 0],
      ),
      part(box(0.07, 0.12, 0.02), 'wood', [0, 0.06, 0.195]),
      part(tube(0.25, 0.025), 'wood', [0, 0.43, 0]),
      part(ring(0.24, 0.008).rotateX(Math.PI / 2), 'roof', [0, 0.5, 0]),
      part(tube(0.15, 0.1), 'cream', [0, 0.49, 0]),
      part(dome(0.165), 'moss', [0, 0.54, 0]),
      part(disc(0.035), 'glow', [0, 0.49, 0.15], true),
      part(tuft(0.06), 'lime', [0.07, 0.68, -0.02]),
      part(rod(0.14), 'rockDark', [0, 0.76, 0.02]),
      part(ball(0.03), 'rockDark', [0, 0.82, 0.07]),
      // Ivy up the stone, a stain, and a rust band
      part(tuft(0.08, 1.5).scale(1, 1, 0.35), 'leaf', [-0.09, 0.2, 0.15]),
      part(box(0.02, 0.14, 0.012), 'moss', [0.1, 0.36, 0.14]),
      part(ring(0.165, 0.012).rotateX(Math.PI / 2), 'roof', [0, 0.2, 0]),
    ]
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4
      out.push(
        part(box(0.025, 0.46, 0.025).rotateX(-0.3).rotateY(a), 'wood', [
          Math.sin(a) * 0.22,
          0.21,
          Math.cos(a) * 0.22,
        ]),
      )
    }
    for (let i = 0; i < 5; i++)
      out.push(
        part(
          box(0.07, 0.2, 0.008)
            .translate(0, 0.13, 0)
            .rotateZ((i / 5) * Math.PI * 2 + 0.3),
          i === 3 ? 'tech' : 'roof',
          [0, 0.82, 0.08],
        ),
      )
    if (tier > 1) out.push(part(disc(0.03), 'glow', [0, 0.3, 0.165], true))
    return sized(out, tier)
  }

  /**
   * A scrap house on stilts: a rust-red cabin under a green rounded roof, a big solar panel, two
   * chimneys, an orange awning and plank stairs down from the deck.
   */
  function stilt(tier: number): Part[] {
    const out: Part[] = [
      part(box(0.5, 0.03, 0.4), 'wood', [0, 0.235, 0]),
      part(box(0.36, 0.2, 0.3), 'roof', [-0.03, 0.35, -0.03]),
      part(ball(0.21).scale(0.95, 0.5, 0.82), 'leaf', [-0.03, 0.46, -0.03]),
      part(tuft(0.09), 'moss', [0.04, 0.565, -0.06]),
      part(box(0.22, 0.012, 0.2).rotateX(0.75), 'cloud', [-0.1, 0.5, 0.13]),
      part(box(0.24, 0.008, 0.012), 'rockDark', [-0.1, 0.43, 0.2]),
      part(tube(0.025, 0.2, 8), 'cloud', [0.1, 0.62, -0.1]),
      part(tube(0.025, 0.16, 8), 'cloud', [0.16, 0.6, -0.08]),
      part(tube(0.03, 0.02, 8), 'rockDark', [0.1, 0.72, -0.1]),
      part(tube(0.03, 0.02, 8), 'rockDark', [0.16, 0.68, -0.08]),
      part(box(0.1, 0.08, 0.02), 'glow', [0.08, 0.36, 0.125], true),
      part(box(0.16, 0.012, 0.1).rotateX(0.35), 'tech', [0.08, 0.43, 0.17]),
      part(box(0.07, 0.13, 0.02), 'rockDark', [-0.12, 0.315, 0.125]),
      // Stored under the deck: a crate and a lantern; a brace; vines off the edge
      part(box(0.12, 0.1, 0.1), 'cloud', [-0.06, 0.05, -0.02]),
      part(ball(0.025), 'glow', [0.1, 0.17, 0.05], true),
      part(box(0.38, 0.02, 0.02).rotateZ(0.5), 'wood', [0, 0.11, 0.165]),
      part(box(0.02, 0.12, 0.012), 'moss', [-0.2, 0.19, 0.2]),
      part(box(0.02, 0.08, 0.012), 'lime', [-0.15, 0.21, 0.2]),
      part(box(0.1, 0.07, 0.012), 'rock', [-0.14, 0.4, 0.122]),
    ]
    for (const x of [-0.2, 0.2])
      for (const z of [-0.16, 0.16])
        out.push(part(box(0.03, 0.22, 0.03), 'wood', [x, 0.11, z]))
    for (let i = 0; i < 4; i++)
      out.push(
        part(box(0.1, 0.02, 0.05), 'wood', [
          0.2,
          0.2 - i * 0.055,
          0.225 + i * 0.05,
        ]),
      )
    return sized(out, tier)
  }

  /**
   * A green bell of a tower on a timber deck: a cream belly, a flared skirt, hooded orange
   * windows and bent pipes on top.
   */
  function bell(tier: number): Part[] {
    const out: Part[] = [
      part(box(0.56, 0.03, 0.46), 'wood', [0, 0.1, 0]),
      part(dome(0.22).rotateX(Math.PI).scale(1, 0.75, 1), 'cream', [0, 0.3, 0]),
      part(
        new THREE.CylinderGeometry(0.13, 0.27, 0.1, 12),
        'moss',
        [0, 0.35, 0],
      ),
      part(
        new THREE.CylinderGeometry(0.09, 0.14, 0.36, 10),
        'moss',
        [0, 0.58, 0],
      ),
      part(dome(0.09), 'moss', [0, 0.76, 0]),
      part(box(0.07, 0.035, 0.02), 'glow', [-0.06, 0.25, 0.2], true),
      part(box(0.05, 0.035, 0.02), 'tech', [0.06, 0.25, 0.2]),
      // Rust runs, a grime band, a ladder and a lamp on the deck
      part(box(0.02, 0.16, 0.012), 'roof', [0.03, 0.56, 0.115]),
      part(box(0.03, 0.07, 0.012), 'roof', [-0.12, 0.22, 0.165]),
      part(ring(0.2, 0.01).rotateX(Math.PI / 2), 'rockDark', [0, 0.29, 0]),
      part(box(0.05, 0.13, 0.012), 'cloud', [0.24, 0.18, 0.08]),
      part(rod(0.14), 'rockDark', [-0.24, 0.18, 0.18]),
      part(ball(0.025), 'tech', [-0.24, 0.26, 0.18], true),
      part(tuft(0.07), 'lime', [-0.2, 0.13, -0.15]),
    ]
    for (const a of [-0.8, 0.15, 1.1])
      out.push(
        part(ball(0.04).scale(1, 0.8, 0.7).rotateY(a), 'tech', [
          Math.sin(a) * 0.115,
          0.53,
          Math.cos(a) * 0.115,
        ]),
        part(
          disc(0.022).rotateY(a),
          'glow',
          [Math.sin(a) * 0.135, 0.515, Math.cos(a) * 0.135],
          true,
        ),
      )
    for (const [x, z, h] of [
      [-0.05, 0, 0.14],
      [0.05, 0.01, 0.1],
      [0, -0.05, 0.18],
    ])
      out.push(
        part(tube(0.014, h, 6), 'cloud', [x, 0.82 + h / 2, z]),
        part(box(0.05, 0.022, 0.022), 'cloud', [x + 0.02, 0.82 + h, z]),
      )
    for (const x of [-0.24, 0.24])
      for (const z of [-0.19, 0.19])
        out.push(part(box(0.03, 0.1, 0.03), 'wood', [x, 0.05, z]))
    return sized(out, tier)
  }

  /**
   * A hangar under a patchwork shell: arched roof plates of mismatched scrap, stepping down
   * to the back, over an open, lit mouth with a timber lattice.
   */
  function hangar(tier: number): Part[] {
    const arch = (r: number, len: number) =>
      new THREE.CylinderGeometry(r, r, len, 10, 1, false, 0, Math.PI)
        .rotateZ(Math.PI / 2)
        .scale(1, 0.85, 1)
    const out: Part[] = [
      part(box(0.56, 0.05, 0.46), 'rock', [0, 0.025, 0]),
      part(arch(0.2, 0.14), 'wood', [-0.19, 0.05, 0]),
      part(arch(0.225, 0.14), 'cloud', [-0.06, 0.05, 0]),
      part(arch(0.2, 0.13), 'roof', [0.07, 0.05, 0]),
      part(arch(0.165, 0.12), 'water', [0.19, 0.05, 0]),
      // The lit mouth and its lattice
      part(box(0.02, 0.13, 0.26), 'glow', [-0.255, 0.115, 0], true),
      part(box(0.02, 0.26, 0.018).rotateX(0.6), 'wood', [-0.27, 0.12, 0.05]),
      part(box(0.02, 0.26, 0.018).rotateX(-0.6), 'wood', [-0.27, 0.12, -0.05]),
      part(box(0.02, 0.018, 0.4), 'wood', [-0.27, 0.06, 0]),
      // One orange plate, rust, moss on the shell and a vine
      part(box(0.09, 0.06, 0.014), 'tech', [0.07, 0.1, 0.2]),
      part(box(0.05, 0.08, 0.014), 'roof', [-0.08, 0.1, 0.225]),
      part(tuft(0.08), 'moss', [-0.02, 0.24, -0.04]),
      part(box(0.02, 0.1, 0.012), 'moss', [-0.17, 0.12, 0.2]),
      part(rod(0.12), 'rockDark', [0.2, 0.24, 0]),
      part(ball(0.02), 'water', [0.2, 0.31, 0], true),
    ]
    return sized(out, tier, -0.9)
  }

  /** Item objects by building style, Item tier and design. */
  const buildings = Object.fromEntries(
    (['nature', 'tech'] as const).map((style) => [
      style,
      Array.from({ length: ITEM_TIERS }, (_, tier) => [
        ...[0, 1, 2, 3].map((variant) => house(style, tier, variant)),
      ]),
    ]),
  ) as Record<BuildingStyle, Part[][][]>
  // Buildings are drawn big: one or two per islet, each a landmark
  for (const tiers of Object.values(buildings))
    for (const design of tiers.flat()) {
      design.push(...overgrow(design))
      for (const { geometry } of design) geometry.scale(2.8, 2.8, 2.8)
    }

  /** A leafy clump at a building's foot and a doorstep in front of it. */
  function overgrow(design: Part[]): Part[] {
    const bounds = new THREE.Box3()
    for (const { geometry } of design) {
      geometry.computeBoundingBox()
      bounds.union(geometry.boundingBox!)
    }
    const size = bounds.getSize(new THREE.Vector3())
    const w = Math.max(size.x, size.z)
    return [
      part(new THREE.IcosahedronGeometry(w * 0.2, 0), 'leaf', [
        -w * 0.5,
        w * 0.14,
        w * 0.25,
      ]),
      // A doorstep
      part(new THREE.CylinderGeometry(w * 0.22, w * 0.25, 0.03, 10), 'path', [
        0,
        0.015,
        bounds.max.z + w * 0.16,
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
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12), 'moss', [0, 0.05, 0]),
    ...[
      [-0.1, -0.08],
      [0.12, -0.05],
      [0, 0.12],
    ].map(([x, z]) =>
      part(new THREE.SphereGeometry(0.08, 8, 6), 'flower', [x, 0.15, z], true),
    ),
  ]

  /** What an islet gains as its Island tier rises. Tier 0 is the plain, lived-in islet. */
  function growth(tier: number, tree: readonly number[]): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    if (tier >= 1)
      // A big fern unfurling at the foot of the tall plant
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2
        const leaf = mesh(
          new THREE.SphereGeometry(0.3, 6, 4).scale(1.4, 0.12, 0.45),
          mat(k % 2 ? 'leaf' : 'lime'),
          [tree[0] + Math.cos(a) * 0.3, 0.25, tree[1] + Math.sin(a) * 0.3],
        )
        leaf.rotation.set(0, -a, 0.5)
        out.push(leaf)
      }
    if (tier >= 2)
      // Lotuses by the pond on the shelf at the front left
      for (const [x, z, size] of [
        [-2.6, 1.85, 0.4],
        [-1.75, 2.85, 0.3],
      ])
        out.push(...lotus(x, -0.33, z, size, size < 0.4 ? 'cream' : 'flower'))
    if (tier >= 3)
      // A pair of lamps at the rim, either side of the way in
      for (const [x, z] of [
        [-0.79, 2.31],
        [0.79, 2.31],
      ]) {
        out.push(
          mesh(
            new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6),
            mat('rockDark'),
            [x, 0.45, z],
          ),
        )
        out.push(
          mesh(new THREE.SphereGeometry(0.09, 8, 6), mat('glow', true), [
            x,
            0.95,
            z,
          ]),
        )
      }
    return out
  }

  /** A detail earned beyond the top tier: a small salvaged lantern on a rusty post. */
  const detail: Part[] = [
    part(
      new THREE.CylinderGeometry(0.02, 0.025, 0.24, 6),
      'roof',
      [0, 0.12, 0],
    ),
    part(new THREE.SphereGeometry(0.06, 8, 6), 'glow', [0, 0.28, 0], true),
    part(
      new THREE.CylinderGeometry(0.05, 0.07, 0.03, 6),
      'rockDark',
      [0, 0.345, 0],
    ),
  ]

  /** A Cluster: two rusted containers stacked and gone to moss, for the Items that don't fit. */
  const cluster: Part[] = [
    part(box(0.5, 0.36, 0.5), 'roof', [0, 0.18, 0]),
    part(box(0.52, 0.04, 0.52), 'rockDark', [0, 0.38, 0]),
    part(box(0.04, 0.3, 0.02), 'rockDark', [0, 0.18, 0.25]),
    part(box(0.36, 0.28, 0.36), 'cloud', [0.04, 0.54, -0.02]),
    part(box(0.38, 0.04, 0.38), 'rockDark', [0.04, 0.7, -0.02]),
    part(
      new THREE.IcosahedronGeometry(0.14, 0).scale(1, 0.4, 1),
      'moss',
      [-0.04, 0.74, 0.04],
    ),
    part(box(0.04, 0.2, 0.02), 'moss', [0.16, 0.3, 0.25]),
  ]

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
      // Aged: rust plates, a damp stain, a crack, and rubble by the wall
      b(0.03, 0.9, 0.5, 'roof', [1.21, 0.6, -0.1]),
      b(0.4, 0.22, 0.03, 'rock', [-0.7, 0.12, 0.56]),
      turned(b(0.02, 0.4, 0.03, 'rockDark', [0.3, 0.5, 0.56]), 0, 0, 0.4),
      b(0.35, 0.2, 0.03, 'roof', [-0.55, 1.15, 0.41]),
      mesh(
        new THREE.IcosahedronGeometry(0.1, 0),
        mat('rock'),
        [-1.05, 0.07, 0.5],
      ),
      mesh(
        new THREE.IcosahedronGeometry(0.06, 0),
        mat('path'),
        [-0.95, 0.04, 0.7],
      ),
    )
    g.position.set(-0.2, 0, 0.1)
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
const DECOR = 1.5
/** How far water falls from an islet to the lily pond floating under it. */
const DROP = 2

/** A place on the finished islet, as the place to build at before the land shrinks. */
const pre = ([x, z]: number[]) => [x / LAND, z / LAND] as const

/** Moves a thing made of several pieces, whole, so its middle is at a place. */
function moved(objs: THREE.Object3D[], [x, z]: readonly number[]) {
  const mid = (axis: 'x' | 'z') =>
    objs.reduce((sum, o) => sum + o.position[axis], 0) / (objs.length || 1)
  const [dx, dz] = [x - mid('x'), z - mid('z')]
  for (const o of objs)
    o.position.set(o.position.x + dx, o.position.y, o.position.z + dz)
  return objs
}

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

/**
 * A round of land with its own outline: `top(a)` and `bottom(a)` give its radius at each angle,
 * so it can bulge, lean out as a slope or tuck in as a cliff.
 */
function bank(
  h: number,
  sides: number,
  top: (a: number) => number,
  bottom: (a: number) => number,
) {
  const geo = new THREE.CylinderGeometry(1, 1, h, sides)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
    if (!x && !z) continue
    const k = (y > 0 ? top : bottom)(Math.atan2(x, z))
    p.setXYZ(i, x * k, y, z * k)
  }
  geo.computeVertexNormals()
  return geo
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
