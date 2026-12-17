import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  HARBOUR_RIM,
  landThings,
  levelAt,
  PLATFORM,
  raisedSpot,
  shelf,
  SPOTS,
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
  teal: '--world-teal',
  olive: '--world-olive',
  panel: '--world-panel',
  tank: '--world-tank',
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
/** What grows: weather() leaves these their colour. */
const LIVING = new Set<string>([
  'moss',
  'leaf',
  'lime',
  'grass',
  'grassDark',
  'flower',
  'olive',
])
/** What rusts: metal, and paint over metal. */
const METAL = new Set<string>([
  'roof',
  'panel',
  'teal',
  'tech',
  'gold',
  'tank',
  'cloud',
  'cream',
  'rockDark',
])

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
  // Sepals: the green leaves at a lotus's foot, shaded like its petals but not glowing
  const sepals = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: ramp,
  })
  mats.set('sepals', sepals)
  // Grass with the sun on it: the grass colour warmed a little, so it stays part of the land
  const glade = new THREE.MeshToonMaterial({
    color: palette.grass.clone().lerp(palette.path, 0.3),
    gradientMap: ramp,
  })
  mats.set('glade', glade)
  // Building surfaces carry their colour in each corner, so weather() can shade and stain them
  const worn = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: ramp,
  })
  worn.userData.worn = true
  mats.set('worn', worn)
  // Wear with hard edges, laid over each face: flaked paint, streaks run down from the top
  // edge, cracks, and dirt along the foot. `metal` rusts; the rest chips and cracks
  const grime = (metal: boolean) => {
    const N = 128
    const G = 6
    // Warm stains in three colours: rust red, orange, ochre. Dirt is brown, not grey
    const stains = [
      palette.roof.clone().lerp(palette.tech, 0.3),
      palette.tech,
      palette.gold.clone().lerp(palette.tech, 0.35),
    ]
    const dirt = palette.wood.clone().lerp(palette.path, 0.35)
    const cells = Array.from({ length: N * N }, () => WHITE.clone())
    const s = metal ? 400 : 900
    const at = (x: number, y: number) =>
      cells[((y + N) % N) * N + ((x + N) % N)]
    // Flakes: a coarse field cut at a threshold, so each has a sharp, ragged edge
    const knot = (x: number, y: number) =>
      rand(s + (x % G) * 7.13 + (y % G) * 3.71, (x % G) * 1.7 + (y % G) * 9.3)
    const ease = (t: number) => t * t * (3 - 2 * t)
    const cut = metal ? 0.73 : 0.82
    const flake = new Uint8Array(N * N)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const [gx, gy] = [(x * G) / N, (y * G) / N]
        const [ix, iy] = [Math.floor(gx), Math.floor(gy)]
        const [fx, fy] = [ease(gx - ix), ease(gy - iy)]
        const n =
          (knot(ix, iy) * (1 - fx) + knot(ix + 1, iy) * fx) * (1 - fy) +
          (knot(ix, iy + 1) * (1 - fx) + knot(ix + 1, iy + 1) * fx) * fy +
          0.07 * (rand(s + 1 + x * 0.37, y * 1.91) - 0.5)
        if (n > cut) {
          // One colour per flake: it takes the colour of the knot it grew around
          flake[y * N + x] =
            1 +
            Math.floor(
              3 * rand(s + 20, (Math.round(gx) % G) * G + (Math.round(gy) % G)),
            )
          at(x, y).lerp(
            metal ? stains[flake[y * N + x] - 1] : dirt,
            metal ? 0.6 : 0.22,
          )
        } else if (n > cut - 0.02) at(x, y).lerp(dirt, 0.35)
      }
    // Bleeding: under a flake, the stain runs down the paint and thins out
    for (let x = 0; x < N; x += 1)
      for (let y = N - 1; y > 0; y--)
        if (
          flake[y * N + x] &&
          !flake[(y - 1) * N + x] &&
          rand(s + 9 + x, y) < (metal ? 0.3 : 0.12)
        ) {
          const long = 4 + Math.floor(22 * rand(s + 10 + x, y))
          for (let d = 1; d <= long; d++)
            at(x, y - d).lerp(
              metal ? stains[flake[y * N + x] - 1] : dirt,
              (metal ? 0.5 : 0.25) * (1 - d / (long + 1)),
            )
        }
    // Streaks: rust and rain run straight down from the top edge and fade in steps
    for (let k = 0; k < (metal ? 6 : 3); k++) {
      const x = Math.floor(rand(s + 2, k) * N)
      const long = Math.floor(N * (0.25 + 0.6 * rand(s + 3, k)))
      const wide = 2 + Math.floor(rand(s + 4, k) * 3)
      for (let d = 0; d < long; d++)
        for (let w = 0; w < wide; w++)
          at(x + w, N - 1 - d).lerp(
            metal ? stains[k % 3] : dirt,
            (metal ? 0.5 : 0.28) * (1 - Math.floor((3 * d) / long) / 3),
          )
    }
    // Cracks: thin dark lines that wander downward
    for (let k = 0; k < (metal ? 3 : 6); k++) {
      let x = Math.floor(rand(s + 5, k) * N)
      let y = Math.floor(rand(s + 6, k) * N)
      for (let d = 0; d < 60; d++) {
        at(x, y).lerp(dirt, 0.7)
        const turn = rand(s + 7 + k, d)
        x += turn < 0.3 ? -1 : turn > 0.7 ? 1 : 0
        if (turn > 0.15) y -= 1
      }
    }
    // Dirt gathers along the foot
    for (let y = 0; y < 12; y++)
      for (let x = 0; x < N; x++)
        if (y < 3 + 9 * rand(s + 8, x >> 3)) at(x, y).lerp(dirt, 0.25)
    const px = new Uint8Array(N * N * 4)
    cells.forEach((c, i) => {
      c.convertLinearToSRGB()
      px.set([c.r * 255, c.g * 255, c.b * 255, 255], i * 4)
    })
    const map = new THREE.DataTexture(px, N, N)
    map.colorSpace = THREE.SRGBColorSpace
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    map.minFilter = THREE.LinearMipmapLinearFilter
    map.generateMipmaps = true
    map.needsUpdate = true
    const m = new THREE.MeshToonMaterial({
      vertexColors: true,
      gradientMap: ramp,
      map,
    })
    m.userData.worn = true
    return m
  }
  const aged = grime(false)
  const rusted = grime(true)
  mats.set('aged', aged)
  mats.set('rusted', rusted)
  // The golden lotus: petals shaded along their length, and lit so they read as a prize
  const gilt = new THREE.MeshToonMaterial({
    vertexColors: true,
    emissive: palette.tech,
    emissiveIntensity: 0.12,
    gradientMap: ramp,
  })
  mats.set('gilt', gilt)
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

  type Spot = [number, number, number]
  /** Where a stalk of length h ends, standing at `at`, leaned by `lean` toward `turn`. */
  const top = (at: Spot, h: number, lean: number, turn: number): Spot =>
    new THREE.Vector3(0, h, 0)
      .applyEuler(new THREE.Euler(lean, turn, 0, 'YXZ'))
      .add(new THREE.Vector3(...at))
      .toArray()
  /** A thin stalk from `at`, leaned by `lean` toward `turn`. */
  const stalk = (
    at: Spot,
    h: number,
    lean: number,
    turn: number,
    r = 0.012,
  ) => {
    const m = mesh(
      new THREE.CylinderGeometry(r * 0.7, r, h, 4, 1, true).translate(
        0,
        h / 2,
        0,
      ),
      mat('leaf'),
      at,
    )
    m.rotation.set(lean, turn, 0, 'YXZ')
    return m
  }
  /**
   * A tuft of grass: thin blades from one foot, each its own length. On the ground they stand
   * and splay; with `lean` they all fall one way, toward `turn`, as grass does over an edge.
   */
  const grass = (at: Spot, size: number, seed: number, lean = 0, turn = 0) => {
    const out: THREE.Object3D[] = []
    const n = 7 + Math.floor(rand(seed, 1) * 4)
    const first = Math.floor(rand(seed, 2) * 3)
    for (let b = 0; b < n; b++) {
      const long = size * (0.5 + 0.6 * rand(seed, 10 + b))
      const m = mesh(
        new THREE.ConeGeometry(0.014 + 0.02 * size, long, 3, 1, true).translate(
          0,
          long / 2,
          0,
        ),
        mat((['lime', 'leaf', 'olive'] as const)[(b + first) % 3]),
        at,
      )
      m.rotation.set(
        lean
          ? lean + 0.7 * (rand(seed, 30 + b) - 0.5)
          : 0.08 + 0.6 * rand(seed, 30 + b),
        lean ? turn + 1.5 * (rand(seed, 50 + b) - 0.5) : b * 2.4 + seed,
        0,
        'YXZ',
      )
      m.castShadow = false
      out.push(m)
    }
    return out
  }
  /**
   * A spray of small flowers on thin stalks from one foot. White and mauve ones carry a flat
   * head of tiny blooms; blue ones carry theirs up the stalk in a spike.
   */
  const spray = (
    at: Spot,
    tall: number,
    key: 'cream' | 'panel' | 'tank',
    seed: number,
    lean = 0,
    turn = 0,
  ) => {
    // Small flowers stay small beside the lotus, which is the big plant here
    tall *= 0.75
    const out: THREE.Object3D[] = []
    const n = 3 + Math.floor(rand(seed, 3) * 2)
    for (let k = 0; k < n; k++) {
      const h = tall * (0.65 + 0.45 * rand(seed, 60 + k))
      const tilt = lean + 0.12 + 0.3 * rand(seed, 70 + k)
      const way = lean ? turn + (k - (n - 1) / 2) * 0.5 : k * 2.2 + seed
      out.push(stalk(at, h, tilt, way, 0.01))
      // A leaf part way up, flat, on alternate sides
      const leaf = mesh(
        new THREE.CircleGeometry(0.05 + 0.05 * tall, 5)
          .scale(1, 0.45, 1)
          .rotateX(-Math.PI / 2)
          .translate(0.05 + 0.05 * tall, 0, 0),
        mat('leaf'),
        top(at, h * 0.4, tilt, way),
      )
      leaf.rotation.y = way + (k % 2 ? 0 : Math.PI)
      leaf.castShadow = false
      out.push(leaf)
      for (let f = 0; f < 3; f++) {
        // A spike climbs the stalk; a head sits in a ring at its top
        const [x, y, z] =
          key === 'panel'
            ? top(at, h * (0.55 + 0.2 * f), tilt, way)
            : top(at, h, tilt, way)
        const ring = key === 'panel' ? 0 : 0.035 + 0.01 * tall
        const r =
          (key === 'panel' ? 0.034 - 0.005 * f : 0.03) * (0.8 + tall * 0.6)
        const bloom = mesh(
          // Bells hang up a spike; a head is small flat flowers, face up
          key === 'panel'
            ? new THREE.ConeGeometry(r, 2 * r, 5, 1, true)
            : new THREE.CircleGeometry(1.3 * r, 5).rotateX(-Math.PI / 2),
          mat(key),
          [
            x + Math.sin(f * 2.09 + k) * ring,
            y,
            z + Math.cos(f * 2.09 + k) * ring,
          ],
        )
        bloom.castShadow = false
        out.push(bloom)
      }
    }
    return out
  }
  /**
   * A stand of lotus: big round leaves on thin stalks that rise from one tight base and fan
   * out, each leaf at a level of its own. Short ones forward, tall ones back; a skirt of
   * grass and fronds at the foot. No two stands alike.
   */
  const stand = (
    where: Spot,
    size: number,
    seed: number,
    colour: 'flower' | 'cream',
    n = 8,
    // Right behind a building only what is tall shows: no skirt and no low leaves there
    behind = false,
  ) => {
    // One group at its own spot: an islet sizes each thing about where it stands
    const at: Spot = [0, 0, 0]
    const out = new THREE.Group()
    out.position.set(...where)
    const whole = Math.abs(Math.floor(seed))
    // No two stands alike: one tall and narrow, one wider and low, one between. None leans
    // far out: a wide top over a small foot leaves a gap beside the next cluster
    const [fan, lift] = [
      [0.2, 1],
      [0.32, 0.8],
      [0.26, 0.9],
    ][behind ? 0 : whole % 3]
    // A skirt at the foot ties the clump together: grass, and dark fronds arching out
    if (!behind) {
      out.add(...grass(at, 0.35 * size, seed))
      for (let k = 0; k < 4; k++) {
        const frond = mesh(
          blade(
            (0.4 + 0.15 * rand(seed, 330 + k)) * size,
            0.14 * size,
            0.4,
            true,
          ),
          mat(k % 2 ? 'moss' : 'leaf'),
          at,
        )
        frond.rotation.set(
          0.75 + 0.25 * rand(seed, 340 + k),
          k * 1.57 + seed,
          0,
          'YXZ',
        )
        out.add(frond)
      }
    }
    // Leaves first, a few more or fewer from stand to stand. Over them one or two heads, each
    // in a form of its own: full open, closed bud, seed pod, or a bud still green
    n += Math.floor(rand(seed, 320) * 3) - 1
    const forms = [
      ...(size > 0.9 ? [[3, 1, 4][whole % 3]] : []),
      ...(size <= 0.9 || rand(seed, 321) < 0.6
        ? [size > 0.9 ? 0 : whole % 2]
        : []),
    ]
    const all = n + forms.length
    // First where everything goes, then the leaves are moved apart, then it is built
    const plan = (i: number) => {
      const rn = (k: number) => {
        const v =
          Math.sin(seed * 12.9898 + i * 78.233 + k * 37.719) * 43758.5453
        return v - Math.floor(v)
      }
      const bud = i >= n
      const t = i * 2.4 + seed
      const [sx, sz] = [Math.sin(t), Math.cos(t)]
      // The clump rises from one tight base, each stalk on a foot of its own
      const out1 = 0.2 * size * Math.sqrt((i + 0.5) / all)
      const foot = [at[0] + sx * out1, at[2] + sz * out1 * 0.85]
      // A real mix of sizes in one clump, from a very big leaf down to a small one, in no
      // order
      const r =
        size *
        [0.3, 0.11, 0.2, 0.14, 0.25, 0.09, 0.17][(i + whole) % 7] *
        (0.9 + 0.2 * rn(2))
      // Every leaf has a level of its own, low to high, so they layer and never sit side by
      // side at one height
      const level = ((i * (n % 5 ? 5 : 3) + whole) % n) / (n - 1)
      const h =
        size *
        lift *
        (bud
          ? 1.1 + 0.15 * rn(1)
          : (behind ? 0.8 + 0.35 * level : 0.4 + 0.7 * level) + 0.05 * rn(1))
      // Stalks fan out from the base, so leaves spread above it. A leaf stands far enough
      // out that it does not lie over the base, where the other stalks rise. Tall ones lean
      // back, short ones forward
      const far = bud
        ? 0.3 * fan * size
        : Math.max(fan * size * (0.5 + 0.5 * rn(7)), 0.6 * r)
      const back = bud ? -0.1 * size : (0.1 - 0.25 * level) * size
      const tip: Spot = [
        foot[0] + sx * far,
        at[1] + h,
        foot[1] + sz * far * 0.8 + back,
      ]
      return { rn, bud, t, sz, foot, r, tip }
    }
    const plans = Array.from({ length: all }, (_, i) => plan(i))
    // The big tall leaf at the back, over the rest: the biggest leaf there is
    const [bx, bz, bh] = [
      (rand(seed, 310) - 0.5) * 0.4 * size,
      -0.4 * size,
      (1.15 + 0.15 * rand(seed, 311)) * lift * size,
    ]
    // Leaves are moved apart until they overlap little as the eye sees them: from in front
    // and above, a leaf higher up hides one as far behind it
    const discs = [
      ...plans.map((p) => ({ tip: p.tip, r: p.bud ? 0.2 * size : p.r })),
      { tip: [bx, bh, bz] as Spot, r: 0.42 * size },
    ]
    for (let pass = 0; pass < 6; pass++)
      for (let a = 0; a < discs.length; a++)
        for (let b = a + 1; b < discs.length; b++) {
          const [p, q] = [discs[a], discs[b]]
          const dx = q.tip[0] - p.tip[0]
          const dv = q.tip[2] - q.tip[1] - (p.tip[2] - p.tip[1])
          const d = Math.hypot(dx, dv) || 0.001
          const push = (0.95 * (p.r + q.r) - d) / 2
          if (push <= 0) continue
          // The big leaf stays where it is; the other gives way
          const [mine, theirs] = b === discs.length - 1 ? [2, 0] : [1, 1]
          // Mostly up and down, less to the side: a stand that splays leaves a gap beside it
          const [sx, sv] = [(dx / d) * push * 0.5, (dv / d) * push * 0.6]
          p.tip[0] -= sx * mine
          p.tip[2] -= sv * mine
          p.tip[1] += sv * mine
          q.tip[0] += sx * theirs
          q.tip[2] += sv * theirs
          q.tip[1] -= sv * theirs
        }
    for (const [i, { rn, bud, t, sz, foot, r, tip }] of plans.entries()) {
      tip[1] = Math.min(Math.max(tip[1], 0.3 * size), 1.25 * size)
      // It rises nearly straight, then bows out to its leaf
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(foot[0], at[1], foot[1]),
        new THREE.Vector3(
          foot[0] + (tip[0] - foot[0]) * 0.15,
          at[1] + tip[1] * 0.65,
          foot[1] + (tip[2] - foot[1]) * 0.15,
        ),
        new THREE.Vector3(...tip),
      )
      out.add(
        mesh(
          new THREE.TubeGeometry(curve, 6, 0.013 * size, 3),
          mat('leaf'),
          [0, 0, 0],
        ),
      )
      if (bud) {
        const form = forms[i - n]
        out.add(
          ...head(
            tip,
            form,
            colour,
            [0.5, 0.5, 0.4, 0.46, 0.5][form] * size,
            seed + i,
          ),
        )
        continue
      }
      // Two soft greens, no dark one: dark leaves pull the eye off the building
      const key = GREENS[1 + (i % 2)]
      // Drawn flat, facing the eye, then laid down. `rise` is how high the leaf sits at a
      // point: it dips to its middle, and its rim rides up and down in slow waves
      // The slit is narrow on one leaf and wide on the next
      const from = seed + i * 1.9
      // No two leaves alike: flat and round, a deep cup, lobed and ruffled, folded up along
      // its middle, a heart with a wide slit, a dome whose scalloped rim droops, or one
      // swept up on one side like a horn
      const [dip, wave, lobes, fold, edge, slit, sweep] = [
        [0.06, 0.03, 4, 0, 0.03, 0.25, 0],
        [0.55, 0.05, 4, 0, 0.04, 0.35, 0],
        [0.18, 0.2, 3, 0, 0.1, 0.3, 0],
        [0.1, 0.05, 3, 0.7, 0.06, 0.5, 0],
        [0.14, 0.08, 1, 0, 0.14, 0.8, 0],
        [-0.4, 0.1, 5, 0, 0.07, 0.2, 0],
        [0.25, 0.06, 3, 0, 0.08, 0.3, 0.6],
      ][(i * 2 + whole) % 7]
      const round = Math.PI * 2 - slit
      const rise = (a: number, d: number) =>
        r *
        (dip * d ** 1.5 +
          wave * Math.sin(lobes * a + from) * d * d +
          fold * Math.cos(a - from) ** 2 * d * d +
          sweep * Math.cos(a - from - 2) * d * d)
      // The slit is the wedge left out of the round
      const geo = new THREE.RingGeometry(0, r, 18, 3, from, round)
      const p = geo.attributes.position
      for (let v = 0; v < p.count; v++) {
        const [px, py] = [p.getX(v), p.getY(v)]
        const [a, d] = [Math.atan2(py, px), Math.hypot(px, py) / r]
        // An uneven outline, not a perfect round
        const wide = 1 + edge * Math.sin((lobes + 1) * a + from * 2) * d
        p.setXYZ(v, px * wide, py * wide, rise(a, d))
      }
      geo.rotateX(-Math.PI / 2).computeVertexNormals()
      // Pale veins out from the middle, each a sliver lying just over the leaf
      const veins: number[] = []
      for (let k = 0; k < 7; k++) {
        const a = from + (round * (k + 0.5)) / 7
        const [dx, dy, w, far] = [Math.cos(a), Math.sin(a), r * 0.028, 0.62]
        veins.push(
          ...[dy * w, -dx * w, r * 0.02],
          ...[dx * r * far, dy * r * far, rise(a, far) + r * 0.025],
          ...[-dy * w, dx * w, r * 0.02],
        )
      }
      const lines = new THREE.BufferGeometry()
      lines.setAttribute('position', new THREE.Float32BufferAttribute(veins, 3))
      lines.rotateX(-Math.PI / 2).computeVertexNormals()
      // Tipped outward, but never so far back that it turns its underside to the eye
      // One leaf lies nearly flat, the next is tipped well over to show its face
      const tilt = sz < 0 ? 0.05 + 0.12 * rn(3) : 0.25 + 0.6 * rn(3)
      for (const m of [
        mesh(geo, mat(key), tip),
        mesh(lines, mat(key === 'lime' ? 'moss' : 'lime'), tip),
      ]) {
        m.rotation.set(tilt, t, 0, 'YXZ')
        out.add(m)
      }
    }
    const green = GREENS[1 + Math.floor(rand(seed, 312) * 2)]
    out.add(
      bent(bx, bh, bz, 0.02 * size, green),
      ...pad(bx, bh, bz, 0.42 * size, green),
    )
    return [out]
  }
  /**
   * A clump of tall thin stems out of one foot, each leaning its own way: reeds with a brown
   * cattail at the top, or grass in pale plume. Grass at the foot.
   */
  const rushes = (where: Spot, size: number, seed: number, plume: boolean) => {
    // One group at its own spot: an islet sizes each thing about where it stands
    const out = new THREE.Group()
    out.position.set(...where)
    out.add(...grass([0, 0, 0], (plume ? 1.0 : 0.6) * size, seed))
    for (let i = 0; i < 6; i++) {
      const rn = (k: number) => rand(seed, 400 + i * 5 + k)
      const foot: Spot = [
        (rn(0) - 0.5) * 0.62 * size,
        0,
        (rn(1) - 0.5) * 0.46 * size,
      ]
      const [h, lean, turn] = [
        size * (0.85 + 0.55 * rn(2)),
        0.08 + 0.2 * rn(3),
        rn(4) * 6.3,
      ]
      const tip = mesh(
        plume
          ? new THREE.SphereGeometry(0.06 * size, 5, 4).scale(1, 3.4, 1)
          : new THREE.CylinderGeometry(
              0.035 * size,
              0.035 * size,
              0.2 * size,
              6,
            ),
        mat(plume ? 'cream' : 'wood'),
        top(foot, h, lean, turn),
      )
      tip.rotation.set(lean, turn, 0, 'YXZ')
      out.add(stalk(foot, h, lean, turn, 0.014 * size), tip)
    }
    return [out]
  }
  /** A young lotus leaf: small and round with its one slit, tipped to face `turn`. */
  const leaflet = (
    at: Spot,
    r: number,
    key: 'leaf' | 'lime' | 'moss',
    tilt: number,
    turn: number,
  ) => {
    const m = mesh(
      // Flat, facing up: it is only ever seen from above
      new THREE.CircleGeometry(r, 8, 0.3, Math.PI * 2 - 0.6).rotateX(
        -Math.PI / 2,
      ),
      mat(key),
      at,
    )
    m.rotation.set(tilt, turn, 0, 'YXZ')
    return m
  }
  /**
   * A lotus head at one moment of its life, sitting at `at`: 0 a tight green bud, 1 a bud
   * showing its colour, 2 half open, 3 in full bloom, 4 the seed pod left when the petals
   * fall, 5 a young leaf still furled.
   */
  const head = (
    at: Spot,
    stage: number,
    colour: 'flower' | 'cream',
    size: number,
    seed: number,
  ): THREE.Object3D[] => {
    const [x, y, z] = at
    if (stage === 2 || stage === 3) {
      // A head big enough to read gets the full flower. It is tipped toward the front, so
      // its open face shows and not the backs of its petals
      const bloom = new THREE.Group()
      bloom.add(
        ...lotus(
          0,
          0,
          0,
          size,
          colour,
          stage === 2 ? 0.45 : 1,
          seed,
          size > 0.6,
        ),
      )
      bloom.position.set(x, y, z)
      bloom.rotation.x = 0.55
      return [bloom]
    }
    if (stage === 4)
      // The pod: a cup with a pale rim, seeds set in its flat top, one withered petal left
      return [
        mesh(
          new THREE.CylinderGeometry(0.2 * size, 0.07 * size, 0.24 * size, 8),
          mat('olive'),
          [x, y + 0.12 * size, z],
        ),
        mesh(
          new THREE.TorusGeometry(0.19 * size, 0.028 * size, 4, 10).rotateX(
            Math.PI / 2,
          ),
          mat('lime'),
          [x, y + 0.24 * size, z],
        ),
        ...[0, 1, 2, 3, 4, 5].map((k) =>
          mesh(new THREE.SphereGeometry(0.035 * size, 4, 3), mat('wood'), [
            x + Math.sin(k * 1.26 + seed) * 0.11 * size * (k ? 1 : 0),
            y + 0.25 * size,
            z + Math.cos(k * 1.26 + seed) * 0.11 * size * (k ? 1 : 0),
          ]),
        ),
        mesh(
          new THREE.SphereGeometry(0.11 * size, 5, 3)
            .scale(0.7, 1.7, 0.25)
            .rotateZ(2.6)
            .rotateY(seed),
          mat(colour),
          [
            x + Math.cos(seed) * 0.2 * size,
            y - 0.04 * size,
            z - Math.sin(seed) * 0.2 * size,
          ],
        ),
      ]
    if (stage === 5)
      // A young leaf, still rolled: its two edges rolled in to meet along a seam, pointed at
      // both ends, standing on its stalk with a slight lean
      return [-1, 1].map((side) =>
        mesh(
          new THREE.SphereGeometry(0.1 * size, 6, 5)
            .scale(0.42, 2.8, 0.5)
            .translate(side * 0.034 * size, 0.27 * size, 0)
            .rotateZ(0.2)
            .rotateY(seed),
          mat(side < 0 ? 'lime' : 'leaf'),
          [x, y, z],
        ),
      )
    // A bud: three dark sepals cup its foot. Green and tight at first, with a point; then
    // four folded petals show their colour
    const turn = (k: number, n: number) => (k / n) * Math.PI * 2 + seed
    const bud: THREE.Object3D[] = [0, 1, 2].map((k) =>
      mesh(
        new THREE.SphereGeometry(0.1 * size, 4, 2)
          .scale(0.75, 1.3, 0.3)
          .rotateX(0.4)
          .rotateY(turn(k, 3)),
        mat('moss'),
        [
          x + Math.sin(turn(k, 3)) * 0.08 * size,
          y + 0.11 * size,
          z + Math.cos(turn(k, 3)) * 0.08 * size,
        ],
      ),
    )
    if (stage === 0)
      bud.push(
        mesh(
          new THREE.SphereGeometry(0.12 * size, 5, 4).scale(1, 1.9, 1),
          mat('lime'),
          [x, y + 0.22 * size, z],
        ),
        mesh(new THREE.ConeGeometry(0.05 * size, 0.16 * size, 5), mat('leaf'), [
          x,
          y + 0.48 * size,
          z,
        ]),
      )
    else
      for (let k = 0; k < 4; k++)
        bud.push(
          mesh(
            new THREE.SphereGeometry(0.13 * size, 4, 3)
              .scale(0.62, 1.9, 0.5)
              .rotateX(0.13)
              .rotateY(turn(k, 4)),
            mat('cream', true),
            [
              x + Math.sin(turn(k, 4)) * 0.04 * size,
              y + 0.3 * size,
              z + Math.cos(turn(k, 4)) * 0.04 * size,
            ],
          ),
        )
    // A closed bud is pale, and blushes at its point
    if (stage)
      bud.push(
        mesh(
          new THREE.ConeGeometry(0.075 * size, 0.2 * size, 5),
          mat(colour === 'cream' ? 'flower' : colour, true),
          [x, y + 0.5 * size, z],
        ),
      )
    return bud
  }
  /** A young broad-leaf plant: a few pointed leaves arching out of one foot. No lotus leaf. */
  const sprout = (at: Spot, size: number, seed: number) =>
    [0, 1, 2, 3, 4].map((k) => {
      const m = mesh(
        blade(
          size * (0.5 + 0.35 * rand(seed, 80 + k)),
          size * 0.26,
          0.3,
          false,
        ),
        mat(GREENS[(k + Math.floor(rand(seed, 4) * 3)) % 3]),
        at,
      )
      m.rotation.set(
        0.45 + 0.35 * rand(seed, 84 + k),
        k * 1.26 + seed,
        0,
        'YXZ',
      )
      return m
    })

  /** An islet's land: grass on a band of earth over rock, with moss round its lip and vines
   * and leaves hanging from it. */
  function land(seed: number, r: number, pond = false): THREE.Group {
    const rnd = (slot: number) => rand(seed, slot)
    // The land, stretched, turned and deepened per islet. Never narrower, so Items stay on it.
    const base = new THREE.Group()
    base.scale.set(1 + 0.06 * rnd(2), 0.8 + 0.7 * rnd(3), 1)
    base.rotation.y = rnd(5) * Math.PI * 2
    // A pond (Home) has no grass top: a stone basin holds its water instead
    if (!pond)
      base.add(
        mesh(
          wobbly(new THREE.CylinderGeometry(r, r * 0.97, 0.35, 28), seed),
          mat('grass'),
          [0, -0.175, 0],
        ),
      )
    base.add(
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
    // What grows over the edge and down the rock, never the same twice: lotus stems trailing
    // down in round leaves to a bud or a seed pod, grass spilling over, young leaves leaning
    // out on short stalks, a spray of small flowers, and bare stone between them. Uneven
    // steps round the rim, so it bunches and thins. Not round a pond
    if (!pond) {
      let a = rnd(700) * Math.PI * 2
      const stop = a + Math.PI * 2 - 0.15
      // In bunches: two or three of one kind side by side, then bare stone
      let [bunch, left] = [0, 0]
      for (let i = 0; a < stop; i++) {
        if (!left) {
          bunch = Math.floor(rnd(710 + i) * 5)
          left = 2 + Math.floor(rnd(715 + i) * 2)
        }
        left--
        // Along the back and sides only what hangs down: nothing small stands up there
        const kind = Math.cos(a + base.rotation.y) < 0.15 ? 0 : bunch
        const [sx, sz] = [Math.sin(a), Math.cos(a)]
        const reach = r * edge(a, seed)
        const [px, pz] = [sx * reach, sz * reach]
        const foot: Spot = [px, -0.06, pz]
        if (kind < 2) {
          const long = 0.45 + 1.5 * rnd(730 + i)
          const sway = 0.2 * (rnd(740 + i) - 0.5)
          const line = new THREE.CatmullRomCurve3(
            [0, 0.3, 0.7, 1].map(
              (t) =>
                new THREE.Vector3(
                  px * 1.02 + sz * sway * t,
                  -0.1 - long * t,
                  pz * 1.02 - sx * sway * t,
                ),
            ),
          )
          const key = GREENS[i % 3]
          base.add(
            mesh(
              new THREE.TubeGeometry(line, 5, 0.026, 3),
              mat(key),
              [0, 0, 0],
            ),
          )
          const n = 2 + Math.floor(long * 3)
          for (let j = 0; j < n; j++) {
            const t = (j + 0.6) / (n + 0.6)
            const p = line.getPoint(t)
            const side = j % 2 ? 1 : -1
            base.add(
              leaflet(
                [
                  p.x + sz * side * 0.07 + sx * 0.05,
                  p.y,
                  p.z - sx * side * 0.07 + sz * 0.05,
                ],
                0.15 * (1.1 - 0.4 * t),
                GREENS[(i + j) % 3],
                1.0 + 0.3 * rnd(750 + i * 9 + j),
                a + side * 0.7,
              ),
            )
          }
          // It ends in a head hung upside down: a bud, green or showing its colour, or the
          // pod of a flower gone by
          const tip = line.getPoint(1)
          const what = rnd(760 + i)
          const hang = new THREE.Group()
          hang.add(
            ...head(
              [0, 0, 0],
              what < 0.25 ? 4 : what < 0.6 ? 0 : 1,
              i % 2 ? 'cream' : 'flower',
              0.5,
              seed + i,
            ),
          )
          hang.position.copy(tip)
          hang.rotation.x = Math.PI
          base.add(hang)
        } else if (kind === 2) {
          base.add(
            ...grass(foot, 0.55 + 0.4 * rnd(770 + i), seed + i, 1.75, a),
            ...grass(
              [Math.sin(a + 0.1) * reach, -0.06, Math.cos(a + 0.1) * reach],
              0.4 + 0.3 * rnd(780 + i),
              seed + i + 0.5,
              1.45,
              a + 0.1,
            ),
          )
        } else if (kind === 3) {
          const n = 2 + Math.floor(rnd(790 + i) * 2)
          for (let j = 0; j < n; j++) {
            const h = 0.22 + 0.3 * rnd(800 + i * 9 + j)
            const lean = 0.9 + 0.5 * rnd(810 + i * 9 + j)
            const way = a + (j - (n - 1) / 2) * 0.55
            base.add(
              stalk(foot, h, lean, way, 0.016),
              leaflet(
                top(foot, h, lean, way),
                0.15 + 0.1 * rnd(820 + i * 9 + j),
                GREENS[(i + j) % 3],
                0.55,
                way,
              ),
            )
          }
        } else if (kind === 4)
          base.add(
            ...spray(
              foot,
              0.36 + 0.2 * rnd(830 + i),
              (['cream', 'panel', 'tank'] as const)[
                Math.floor(rnd(840 + i) * 3)
              ],
              seed + i,
              0.75,
              a,
            ),
            ...grass(foot, 0.3, seed + i + 0.3, 1.3, a),
          )
        a += 0.16 + 0.14 * rnd(720 + i) + (left ? 0 : 0.4 + 0.4 * rnd(725 + i))
      }
    }
    if (pond) {
      // Undo the land's deepening for things that must keep their shape
      const flat = 1 / base.scale.y
      const at = (a: number, reach: number): [number, number] => [
        Math.sin(a) * r * edge(a, seed) * reach,
        Math.cos(a) * r * edge(a, seed) * reach,
      ]
      // A stone basin holds the water where other islets have grass
      base.add(
        mesh(
          wobbly(new THREE.CylinderGeometry(r, r * 0.97, 0.35, 28), seed),
          mat('rock'),
          [0, -0.175, 0],
        ),
      )
      // The water's edge is a slim lip of stone, and what stands on it changes as it goes
      // round: a cluster of worn stones, water falling or dripping over the
      // side, then a stretch left bare so the water shows clean to the edge
      const kerb = mesh(
        wobbly(
          new THREE.TorusGeometry(r * 0.975, 0.07, 5, 40).rotateX(Math.PI / 2),
          seed,
        ),
        mat('rock'),
        [0, 0.02, 0],
      )
      kerb.scale.y = 0.8 * flat
      base.add(kerb)
      const slots = 24
      const round = 'sSs.fd....dsS.f...d.f.s..'
      for (let i = 0; i < slots; i++) {
        const a = (i / slots) * Math.PI * 2 + 0.06 * rnd(300 + i)
        const kind = round[i]
        if (kind === 's' || kind === 'S') {
          // Stones in a cluster: flat ones lying along the edge, and one standing taller
          const tall = kind === 'S'
          const size = (tall ? 0.26 : 0.17) + 0.07 * rnd(330 + i)
          const [x, z] = at(a, 0.972)
          const stone = mesh(
            new THREE.IcosahedronGeometry(size, 1),
            mat(tall ? 'rockDark' : 'rock'),
            [x, tall ? 0.14 : 0.06, z],
          )
          stone.scale.set(tall ? 1.05 : 1.5, (tall ? 1.15 : 0.42) * flat, 0.9)
          stone.rotation.y = a + (tall ? 0.6 : 0)
          base.add(stone)
          const cap = mesh(
            new THREE.IcosahedronGeometry(size * 0.7, 1),
            mat(GREENS[i % 3]),
            [x, tall ? 0.14 + size * 1.05 : 0.06 + size * 0.3, z],
          )
          cap.scale.set(1.25, 0.22 * flat, 0.8)
          cap.rotation.y = a
          base.add(cap)
          const [px, pz] = at(a + 0.08, 0.89)
          const pebble = mesh(
            new THREE.IcosahedronGeometry(0.07 + 0.04 * rnd(390 + i), 1),
            mat('rock'),
            [px, 0.045 * flat, pz],
          )
          pebble.scale.y = 0.5 * flat
          base.add(pebble)
        } else if (kind === 'f' || kind === 'd') {
          // Water runs out over the edge: a fall that breaks into mist, or a thin drip.
          // It hangs clear of the rock, which narrows below.
          const wide = kind === 'f' ? 0.3 + 0.12 * rnd(700 + i) : 0.07
          const long =
            kind === 'f' ? 1.1 + 0.9 * rnd(710 + i) : 0.35 + 0.3 * rnd(710 + i)
          const [lx, lz] = at(a, 0.975)
          const [x, z] = at(a, 1.035)
          const lip = mesh(
            new THREE.BoxGeometry(wide, 0.03, 0.3),
            mat('water'),
            [lx, 0.075, lz],
          )
          const sheet = mesh(
            new THREE.BoxGeometry(wide, long, 0.04),
            mat('water'),
            [x, 0.08 - long / 2, z],
          )
          for (const o of [lip, sheet]) {
            o.rotation.y = a
            o.castShadow = false
            base.add(o)
          }
          // Drops below it, smaller as they fall
          for (let k = 0; k < 3; k++) {
            const drop = mesh(
              new THREE.SphereGeometry(0.045 - 0.01 * k, 5, 4),
              mat('water'),
              [x, 0.08 - long - 0.14 * (k + 1), z],
            )
            drop.scale.y = 1.6 * flat
            drop.castShadow = false
            base.add(drop)
          }
          if (kind === 'd') continue
          // A second, thinner strand beside the fall, and mist where it breaks
          const [x2, z2] = at(a + 0.07, 1.03)
          const strand = mesh(
            new THREE.BoxGeometry(0.06, long * 0.6, 0.03),
            mat('water'),
            [x2, 0.06 - long * 0.3, z2],
          )
          strand.rotation.y = a
          strand.castShadow = false
          base.add(strand)
          for (let k = 0; k < 3; k++) {
            const puff = mesh(
              new THREE.IcosahedronGeometry(0.1 + 0.04 * k, 1),
              mat('cloud'),
              [
                x + 0.12 * Math.sin(a + k * 2.1),
                0.02 - long - 0.03 * k,
                z + 0.12 * Math.cos(a + k * 2.1),
              ],
            )
            puff.scale.y = 0.6 * flat
            puff.castShadow = false
            base.add(puff)
          }
        } else if (i % 2) {
          // A bare stretch keeps one small thing: a tuft of grass
          const [x, z] = at(a, 0.975)
          for (let k = 0; k < 3; k++) {
            const blade = mesh(
              new THREE.ConeGeometry(0.03, 0.18 + 0.06 * k, 4),
              mat(GREENS[(i + k) % 3]),
              [x, 0.13, z],
            )
            blade.rotation.set(0.35, a + (k - 1) * 1.9, 0, 'YXZ')
            blade.scale.y = flat
            base.add(blade)
          }
        }
      }
      // The rock below in bands, like layered stone, with flat ledges standing out along the
      // bands and ferns growing on them
      const bands = [
        [-0.75, 0.975, 'rockDark'],
        [-1.15, 0.86, 'wood'],
        [-1.6, 0.72, 'rockDark'],
      ] as const
      for (const [y, wide, key] of bands)
        base.add(
          mesh(
            wobbly(
              new THREE.CylinderGeometry(r * wide, r * (wide - 0.03), 0.09, 14),
              seed,
            ),
            mat(key),
            [0, y, 0],
          ),
        )
      for (let i = 0; i < 8; i++) {
        const [y, wide] = bands[i % 3]
        const a = (i / 8) * Math.PI * 2 + rnd(400 + i)
        const [x, z] = at(a, wide)
        const ledge = mesh(
          new THREE.IcosahedronGeometry(0.3 + 0.12 * rnd(420 + i), 1),
          mat('rock'),
          [x, y + 0.06, z],
        )
        ledge.scale.set(1.5, 0.32 * flat, 0.9)
        ledge.rotation.y = a
        base.add(ledge)
        if (i % 2 === 0) {
          const cap = mesh(
            new THREE.IcosahedronGeometry(0.2, 1),
            mat(GREENS[i % 3]),
            [x * 1.02, y + 0.16, z * 1.02],
          )
          cap.scale.set(1.4, 0.2 * flat, 0.8)
          cap.rotation.y = a
          base.add(cap)
        }
        for (let k = 0; k < 3; k++) {
          const frond = mesh(
            new THREE.ConeGeometry(0.045, 0.3, 4),
            mat(GREENS[(i + k) % 3]),
            [x * 1.04, y + 0.2, z * 1.04],
          )
          frond.rotation.set(0.8, a + (k - 1) * 0.8, 0, 'YXZ')
          base.add(frond)
        }
      }
      // What hangs below: trailing lotus stems with leaves down their length, some ending in
      // a bud, and pale lotus roots, knotted, hanging through the stone
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2 + 0.4 * rnd(500 + i)
        const long = 0.7 + 1.5 * rnd(510 + i)
        const root = i % 4 === 3
        const [x, z] = at(a, root ? 0.9 : 1.0)
        const sway = 0.12 * (rnd(520 + i) - 0.5)
        const line = new THREE.CatmullRomCurve3(
          [0, 0.35, 0.7, 1].map(
            (t) =>
              new THREE.Vector3(
                x * (1 + 0.03 * Math.sin(t * 3)) + sway * t,
                -0.05 - long * t,
                z * (1 + 0.03 * Math.sin(t * 3)) - sway * t,
              ),
          ),
        )
        const key = root ? 'cream' : GREENS[i % 3]
        base.add(
          mesh(
            new THREE.TubeGeometry(line, 10, root ? 0.045 : 0.028, 5),
            mat(key),
            [0, 0, 0],
          ),
        )
        const beads = root ? 3 : 4 + Math.floor(long * 2)
        for (let k = 1; k <= beads; k++) {
          const p = line.getPoint(k / (beads + 0.5))
          const bead = root
            ? mesh(new THREE.SphereGeometry(0.075, 6, 5), mat('cream'), [
                p.x,
                p.y,
                p.z,
              ])
            : mesh(
                new THREE.SphereGeometry(0.11, 6, 4).scale(1, 0.25, 0.7),
                mat(GREENS[(i + k) % 3]),
                [
                  p.x + 0.09 * Math.sin(a + k * 2.2),
                  p.y,
                  p.z + 0.09 * Math.cos(a + k * 2.2),
                ],
              )
          if (root) bead.scale.y = 1.5 * flat
          else bead.rotation.set(0.5, a + k * 2.2, 0, 'YXZ')
          base.add(bead)
        }
        if (root) continue
        const end = line.getPoint(1)
        const tip =
          i % 3 === 0
            ? mesh(
                new THREE.SphereGeometry(0.09, 6, 5).scale(1, 1.7, 1),
                mat(i % 2 ? 'cream' : 'flower', true),
                [end.x, end.y - 0.1, end.z],
              )
            : mesh(new THREE.IcosahedronGeometry(0.14, 0), mat('lime'), [
                end.x,
                end.y - 0.08,
                end.z,
              ])
        tip.scale.y *= flat
        base.add(tip)
      }
    }
    // Old-world bones in the rock: a drain pipe still trickling, and a slab of concrete with
    // its rebar showing, so the land reads as a piece of a city, broken off and grown over.
    // Home has none: it is a pond, not a piece of the old city.
    if (!pond) {
      const a = rnd(50) * Math.PI * 2
      const [sx, sz] = [Math.sin(a), Math.cos(a)]
      const pipe = mesh(
        new THREE.CylinderGeometry(0.15, 0.15, 0.9, 8).rotateX(Math.PI / 2),
        mat('roof'),
        [sx * r * 0.92, -0.75, sz * r * 0.92],
      )
      pipe.rotation.y = a
      const lip = mesh(
        new THREE.CylinderGeometry(0.19, 0.19, 0.08, 8).rotateX(Math.PI / 2),
        mat('rockDark'),
        [sx * (r * 0.92 + 0.45), -0.75, sz * (r * 0.92 + 0.45)],
      )
      lip.rotation.y = a
      base.add(
        pipe,
        lip,
        mesh(new THREE.BoxGeometry(0.07, 0.7, 0.07), mat('water'), [
          sx * (r * 0.92 + 0.47),
          -1.2,
          sz * (r * 0.92 + 0.47),
        ]),
        mesh(
          new THREE.IcosahedronGeometry(0.13, 0).scale(1, 0.5, 1),
          mat('moss'),
          [sx * (r * 0.92 + 0.3), -0.59, sz * (r * 0.92 + 0.3)],
        ),
      )
      const b = a + 1.6 + 2.2 * rnd(51)
      const [bx, bz] = [Math.sin(b), Math.cos(b)]
      const slab = mesh(new THREE.BoxGeometry(0.5, 0.2, 1.1), mat('rock'), [
        bx * r * 0.98,
        -0.58,
        bz * r * 0.98,
      ])
      slab.rotation.set(0.18, b, 0)
      base.add(slab)
      for (const [k, side] of [-0.14, 0.12].entries()) {
        const bar = mesh(
          new THREE.CylinderGeometry(0.014, 0.014, 0.34, 5).rotateX(
            Math.PI / 2,
          ),
          mat('roof'),
          [
            bx * (r * 0.98 + 0.68) + bz * side,
            -0.72 - 0.04 * k,
            bz * (r * 0.98 + 0.68) - bx * side,
          ],
        )
        bar.rotation.set(0.18 + 0.3 * k, b, 0)
        base.add(bar)
      }
    }
    return base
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
    // How tall the building on it stands, so nothing is planted where it would hide it whole
    cover = 0,
    // An Island's Islet: where its Stage buildings stand, relative to its centre, and how far
    // each reaches. Nothing else stands there
    stands: { x: number; z: number; r: number }[] = [],
    // How much the harbour shrinks toward the right rim, with the buildings (see buildingSpots)
    harbourScale = 1,
  ): THREE.Group {
    const g = new THREE.Group()
    const r = 2.8
    // The last islet is a harbour: flat, so its pond lies level (see landThings)
    things = landThings(role, things)
    const rnd = (slot: number) => rand(seed, slot)
    const base = land(seed, r)
    g.add(base)

    // A lump of broken concrete adrift below, rebar and all, among the rocks
    {
      const a = rnd(36) * Math.PI * 2
      const [x, y, z] = [
        Math.sin(a) * (r - 0.4),
        -2.0 - rnd(37),
        Math.cos(a) * (r - 0.4),
      ]
      const lump = mesh(new THREE.BoxGeometry(0.42, 0.3, 0.34), mat('rock'), [
        x,
        y,
        z,
      ])
      lump.rotation.set(0.5, a, 0.3)
      const bar = mesh(
        new THREE.CylinderGeometry(0.014, 0.014, 0.4, 5),
        mat('roof'),
        [x + 0.08, y + 0.22, z],
      )
      bar.rotation.z = -0.5
      g.add(lump, bar)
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
    // Each islet is composed, not scattered. The building stands back and to the right, with
    // the tall plant behind it and a low cluster of plants at its right. The front left is
    // open: water or a glade crosses it, and the eye follows that up to the building. The upper level carries low
    // things only: the building, or the role's marker. The rest is left as open grass.
    const high = raisedSpot(seed, things) === 0
    const groveSide = 1
    const groveAt = pre([1.85, -0.5])
    const tallSalvage = [1, 4, 5].includes(Math.floor(rnd(200) * 6))
    const treeAt = pre([1.45, -1.5])
    // Not on the harbour: there the pond lies where the grove would stand
    if (role !== 'last')
      decor.push(
        // Ferns keep their size; irises and flower spires are smaller
        ...grove(
          groveAt[0],
          groveAt[1],
          rnd(40) * 3 < 1 ? 0.4 : 0.3,
          Math.floor(rnd(40) * 3),
          rnd,
          41,
        ),
      )
    // The tree keeps its own size; only its place moves in with the land
    const tallPlant = tree(treeAt[0], treeAt[1], rnd)
    g.add(...tallPlant)
    // Things made of several pieces go up a level together; loose growth goes piece by piece
    const bunches = [
      [...decor],
      // A piece of salvage on every islet, off the open ground: low pieces at the left rim, and
      // the tall ones (pillar, utility pole, road sign) further back, where the islet is fullest
      moved(salvage(rnd), pre(tallSalvage ? [-2.0, -0.95] : [-1.85, -0.1])),
      // The role's marker stands on the upper level, behind and left of the building
      moved(props(role), pre(high ? [-0.55, -1.15] : [-1.0, -1.0])),
    ]
    const under = shelf(seed, things)
    // Plants grow in clusters, one kind to a cluster, so an islet reads as a few bunches. Three
    // tiers step down from the back rim: tall stands at the rim, mid-height drifts at the
    // sides, short patches forward of those. Each tier is smaller than the one behind it
    const back: THREE.Object3D[] = []
    const cluster = (
      tier: number,
      turn: number,
      d: number,
      k: number,
      tall = 1,
      // 0 a stand of lotus, 1 reeds with cattails, 2 grass in plume
      sort = 0,
      // Right behind the building: tall growth only, and no small plants at its foot
      behind = false,
    ) => {
      const a = Math.PI + turn + 0.14 * (rnd(60 + k) - 0.5)
      const [cx, cz] = pre([Math.sin(a) * d, Math.cos(a) * d])
      const kind = Math.floor(rnd(110 + k) * 2)
      // One drift colour and one lotus colour to an islet, so its clumps belong together
      const colour = (['cream', 'panel', 'tank'] as const)[
        Math.floor(rnd(120) * 3)
      ]
      const pink = rnd(140) < 0.5 ? 'flower' : 'cream'
      // Few plants to a cluster: crowding comes from count, not from closeness
      const n = 2 + Math.floor(rnd(150 + k) * 2)
      for (let i = 0; i < n; i++) {
        // Every piece of one plant remembers where the plant stands, so the water check
        // below judges the whole plant by its foot and never leaves half of one behind
        const from = back.length
        const anchor = new THREE.Object3D()
        anchor.position.set(cx, 0, cz)
        try {
          if (tier === 0) {
            // The tall ones are one stand of lotus, out of one clump
            if (!i)
              back.push(
                ...(sort
                  ? rushes([cx, 0, cz], tall, seed + k, sort === 2)
                  : stand(
                      [cx, 0, cz],
                      tall,
                      seed + k,
                      pink,
                      tall > 0.9 ? 6 : 4,
                      behind,
                    )),
              )
            else if (i < 2 && !behind) {
              // A cluster is a small composition: the tall plant behind, and a smaller plant
              // of another kind at its front foot, a different one from clump to clump
              const front: Spot = [
                cx +
                  (i === 1 ? -1 : 1) *
                    (0.26 + 0.2 * rnd(196 + k * 3 + i)) *
                    tall,
                0,
                cz + (0.32 + 0.2 * rnd(197 + k * 3 + i)) * tall,
              ]
              anchor.position.set(...front)
              const mate = seed + k * 10 + i
              back.push(
                // Each of the two its own kind, so no clump has the same foot as the next
                ...[
                  () => spray(front, 0.5 * tall, colour, mate),
                  () => sprout(front, 0.5 * tall, mate),
                  () => grass(front, 0.55 * tall, mate),
                ][Math.floor(rnd(195 + k * 3 + i) * 3)](),
              )
            }
            continue
          }
          // One in the middle, the biggest, and the rest round it
          // Young broad-leaf plants are leafy, so they stand wider apart than a drift of flowers
          // Round it unevenly, as plants seed themselves; the last one is of the other kind
          const t =
            (i / n) * Math.PI * 2 + k + 0.8 * (rnd(180 + k * 9 + i) - 0.5)
          const mix = i && i === n - 1 ? 1 - kind : kind
          const out = i
            ? [0.4, 0.4, 0.32][tier] *
              (tier === 1 && kind ? 1.15 : 1) *
              (0.6 + 0.5 * rnd(160 + k * 9 + i))
            : 0
          const foot: Spot = [
            cx + Math.sin(t) * out,
            0,
            cz + Math.cos(t) * out * 0.7,
          ]
          anchor.position.set(...foot)
          // The smaller ones stand in front, the bigger behind
          const big =
            (i
              ? 0.92 - 0.14 * (Math.cos(t) + 1) + 0.1 * rnd(170 + k * 9 + i)
              : 1.1) * (mix === kind ? 1 : 0.75)
          const s = seed + k * 10 + i
          if (tier === 1 && mix === 0)
            // A drift of one flower
            back.push(
              ...spray(foot, 0.6 * big, colour, s),
              ...grass(foot, 0.32 * big, s + 0.5),
            )
          else if (tier === 1)
            // Young broad-leaf plants coming up together
            back.push(...sprout(foot, 0.6 * big, s))
          else if (mix === 0) {
            // A patch of short grass, a small flower in each tuft
            const h = 0.24 * big
            const bloom = mesh(
              // A small flat flower, face up
              new THREE.CircleGeometry(0.05 * big, 5).rotateX(-Math.PI / 2),
              mat(colour),
              top(foot, h, 0.1, s),
            )
            bloom.castShadow = false
            back.push(
              ...grass(foot, 0.3 * big, s),
              stalk(foot, h, 0.1, s, 0.008),
              bloom,
            )
          } else
            // Small ferns, low to the ground
            for (let f = 0; f < 6; f++) {
              const frond = mesh(
                blade(
                  (0.2 + 0.14 * rnd(185 + k * 9 + f)) * big,
                  0.1 * big,
                  0.4,
                  true,
                ),
                mat(GREENS[(i + f) % 3]),
                foot,
              )
              frond.rotation.set(0.5 + 0.06 * f, s + f * 1.05, 0, 'YXZ')
              back.push(frond)
            }
        } finally {
          for (const o of back.slice(from)) o.userData.anchor = anchor
          back.push(anchor)
        }
      }
    }
    // Tall growth lines a half circle round the building, open only at the front: tallest
    // at the back, a step lower beside the building, where it frames it and hides nothing
    // The tallest stand tops the shortest building by a little, no more: the building leads
    // and the plants frame it
    // Tall lotus leaves lead the back: two stands, one big and one smaller so they differ,
    // and which side the big one takes changes by islet. The side spot is reeds or plumes
    const sorts = [0, 0, rnd(191) < 0.5 ? 1 : 2]
    // The camera looks down from the front at 45 degrees, so a plant a step behind the
    // building shows over a roof that same step taller than it, and no more. Where the
    // building hides even the big stand's top leaf, no stand is planted behind it
    const [bx, bz] = SPOTS[0]
    const behindAt = [
      Math.sin(Math.PI - 0.1) * 1.65,
      Math.cos(Math.PI - 0.1) * 1.65,
    ]
    const hides = (size: number) =>
      cover + levelAt(seed, things, bx, bz) >
      1.2 * size * DECOR +
        levelAt(seed, things, behindAt[0], behindAt[1]) +
        (bz - behindAt[1])
    const hidden = hides(1.1)
    // If only the big stand would show there, the big one goes there; if none would, the
    // big one is the one that stays
    const big = hidden ? 1 : hides(0.78) || rnd(190) < 0.5 ? 0 : 1
    ;[-0.1, 0.95].forEach((turn, k) => {
      // The first stands right behind the building, where only tall growth shows
      if (k || !hidden)
        cluster(0, turn, 1.65, k, k === big ? 1.1 : 0.78, sorts[k], !k)
    })
    // On the right the grove beside the building is that step; on the left a tall piece of
    // salvage may already stand there
    if (!tallSalvage) cluster(0, 1.2, 1.95, 7, 0.65, sorts[2])
    // Mid-height drifts forward of the building line at the sides; short patches forward of
    // those. Nothing small behind the building, and the way in at the front left stays open
    for (const [k, [tier, turn, d]] of [
      [1, 1.68, 2.05],
      [1, -1.95, 1.95],
      [2, 1.98, 2.09],
      [2, -2.35, 2.05],
    ].entries())
      cluster(tier, turn, d, 2 + k)
    const loose = [
      ...growth(tier, treeAt, seed, under, role !== 'last'),
      ...back,
    ]
    decor.push(...bunches.slice(1).flat(), ...loose)
    // Smaller land, larger things on it, so each islet reads as a few big, different pieces
    base.scale.x *= LAND
    base.scale.z *= LAND
    // How far out the land reaches in a direction, now it is stretched, turned and shrunk
    const rimAt = (a: number) => {
      const [dx, dz] = [
        Math.sin(a - base.rotation.y) / base.scale.x,
        Math.cos(a - base.rotation.y) / base.scale.z,
      ]
      const local = Math.atan2(dx, dz)
      return (
        r *
        edge(local, seed) *
        Math.hypot(
          Math.sin(local) * base.scale.x,
          Math.cos(local) * base.scale.z,
        )
      )
    }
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
    const field = ground(rnd, high)
    g.add(
      ...terrain(tier, high, under, rimAt(Math.atan2(under.x, under.z))),
      ...upper(seed, things, rnd, groveSide, mouth(under)),
      ...field,
    )
    // The harbour is built at full size and shrunk toward the right rim. Its own rim is the
    // land's, found from where it ends up: the boat still moors against the real edge
    const shift = HARBOUR_RIM * (1 - harbourScale)
    const harbourRim = (a: number) => {
      if (harbourScale === 1) return rimAt(a)
      let [near, far] = [0, 8]
      for (let i = 0; i < 24; i++) {
        const d = (near + far) / 2
        const [x, z] = [
          shift + harbourScale * d * Math.sin(a),
          harbourScale * d * Math.cos(a),
        ]
        if (Math.hypot(x, z) < rimAt(Math.atan2(x, z))) near = d
        else far = d
      }
      return near
    }
    const { land: dock, adrift } =
      role === 'last' ? harbour(harbourRim) : { land: [], adrift: null }
    if (dock.length) {
      const shrunk = new THREE.Group()
      shrunk.add(...dock)
      shrunk.position.x = shift
      shrunk.scale.setScalar(harbourScale)
      g.add(shrunk)
    }
    if (adrift) {
      adrift.position.x = shift
      adrift.scale.setScalar(harbourScale)
    }
    // Nothing that grows on land stands in water: a clump or tuft whose foot is over a pond,
    // pool or stream is taken out. Pads and lotuses are not land plants, and stay
    g.updateMatrixWorld(true)
    const wet: THREE.Box3[] = []
    g.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material === mat('water'))
        wet.push(new THREE.Box3().setFromObject(o))
    })
    const foot = new THREE.Vector3()
    for (const o of [...back, ...field]) {
      ;(
        (o.userData.anchor as THREE.Object3D | undefined) ?? o
      ).getWorldPosition(foot)
      if (
        wet.some(
          (b) =>
            Math.abs(foot.y - b.max.y) < 0.3 &&
            foot.x > b.min.x - 0.05 &&
            foot.x < b.max.x + 0.05 &&
            foot.z > b.min.z - 0.05 &&
            foot.z < b.max.z + 0.05,
        )
      )
        o.removeFromParent()
    }
    // Nothing stands where a Stage building does: a plant goes by its foot, and a thing
    // made of several pieces goes whole or stays whole, by its middle
    const built = (objs: THREE.Object3D[]) => {
      const at = new THREE.Vector3()
      for (const o of objs)
        at.add(
          (
            (o.userData.anchor as THREE.Object3D | undefined) ?? o
          ).getWorldPosition(foot),
        )
      at.divideScalar(objs.length || 1)
      return stands.some((b) => Math.hypot(at.x - b.x, at.z - b.z) < b.r)
    }
    for (const group of [
      ...[...loose, ...field].map((o) => [o]),
      ...bunches,
      tallPlant,
    ])
      if (built(group)) for (const o of group) o.removeFromParent()
    if (!adrift) return bake(g)
    const done = bake(g)
    // The boat and the steps down to it hang off the rim; marked so the camera frames the
    // World without them
    const away = bake(adrift)
    away.userData.adrift = true
    done.add(away)
    return done
  }

  /**
   * Water at an islet's rim, in its final size: the pond shelf, where the islet has one (see
   * shelf in describeWorld). Where a stream crosses the islet it falls from the rim into
   * that pond and ends there. At the top Island tier every pond has a fall.
   */
  function terrain(
    tier: number,
    stream: boolean,
    { x: sx, z: sz, a, pond, drop }: Shelf,
    rim: number,
  ): THREE.Object3D[] {
    if (!pond) return []
    const out = [
      mesh(new THREE.CylinderGeometry(0.7, 0.66, 0.22, 9), mat('grass'), [
        sx,
        -0.62 - drop,
        sz,
      ]),
      mesh(new THREE.ConeGeometry(0.66, 1.1, 8).rotateX(Math.PI), mat('rock'), [
        sx,
        -1.28 - drop,
        sz,
      ]),
      mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 10), mat('water'), [
        sx - 0.1,
        -0.5 - drop,
        sz,
      ]),
      ...pad(sx - 0.15, -0.44 - drop, sz + 0.05, 0.22, 'lime'),
    ]
    if (tier >= 4 || stream) {
      // The water runs out over the edge and falls clear of it, never through the land
      const [mx, mz] = mouth({ x: sx, z: sz })
      const from = Math.hypot(mx, mz) - 0.1
      const to = Math.max(rim, from) + 0.08
      const at = (d: number) => [(sx / 2.51) * d, (sz / 2.51) * d]
      const long = 0.5 + drop
      const [fx, fz] = at(to)
      const fall = mesh(new THREE.BoxGeometry(0.25, long, 0.05), mat('water'), [
        fx,
        0.02 - long / 2,
        fz,
      ])
      const [lx, lz] = at((from + to) / 2)
      const lip = mesh(
        new THREE.BoxGeometry(0.25, 0.02, to - from + 0.05),
        mat('water'),
        [lx, 0.012, lz],
      )
      for (const o of [fall, lip]) {
        o.rotation.y = -a
        o.castShadow = false
      }
      out.push(fall, lip)
    }
    return out
  }

  /**
   * The islet's upper level: a broad step of land, layered like the islet itself (grass, soil,
   * rock), with stone stairs down and, where a building stands on it, a pond that spills over
   * the edge as a waterfall into a pool below. From the pool a stream winds to the front left
   * rim: the water is the line the eye follows from the way in up to the building.
   * describeWorld says where it is (see upperLevel) and lifts what stands on it.
   * `grove` is the side the plant cluster is on, so the water keeps clear of it.
   */
  function upper(
    seed: number,
    things: number,
    rnd: (slot: number) => number,
    grove: number,
    [mx, mz]: number[],
  ): THREE.Object3D[] {
    const { x, z, r } = upperLevel(seed, things)
    const spot = raisedSpot(seed, things)
    const top = PLATFORM
    // The way down: off to the side when the building stands below, else straight out front
    const [fx, fz] = spot < 0 ? [-0.8, 0.5] : [0.5, 0.6]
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
      (sloped ? 0.5 : 0.4) * Math.max(0, Math.cos(a - lean)) ** 4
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
        const step = mesh(new THREE.BoxGeometry(0.5, h, 0.2), mat('rock'), [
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
    // Out towards the front left, where the way in is, clear of the stairs
    const w = front + side * 0.9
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
    const [cx, cz] = along(w, rw - 0.06)
    const channel = mesh(new THREE.BoxGeometry(0.2, 0.02, 0.46), mat('water'), [
      cx,
      top + 0.012,
      cz,
    ])
    channel.rotation.y = w
    channel.castShadow = false
    // Past the foot of the rock, which leans out a little, so the fall never cuts through it
    const [ex, ez] = along(w, rw + 0.15)
    const [lx, lz] = along(w, rw + 0.3)
    const drop = top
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
    out.push(
      flat(lx, lz, 0.38, 'rock', 0.02, 0.04),
      flat(lx, lz, 0.32, 'water', 0.045),
      ...pad(lx - 0.1, 0.06, lz + 0.08, 0.12, 'lime'),
    )
    // The stream: out of the pool and across the open ground in one wide bend, out past the
    // door and back, to the rim, where it drops off the islet (see terrain)
    const bends = [
      [lx, lz],
      [lx + 1.5, lz + 0.45],
      [mx + 2.0, mz + 0.15],
      [mx, mz],
    ]
    for (let k = 1; k <= 26; k++) {
      const t = k / 26
      const c = [
        (1 - t) ** 3,
        3 * t * (1 - t) ** 2,
        3 * t * t * (1 - t),
        t ** 3,
      ]
      const [x1, z1] = [0, 1].map((i) =>
        bends.reduce((sum, p, j) => sum + c[j] * p[i], 0),
      )
      out.push(flat(x1, z1, 0.17, 'water', 0.02))
      // A stone on the bank, now and then
      if (k % 6 === 3) {
        const stone = mesh(
          new THREE.IcosahedronGeometry(0.08, 0),
          mat('rock'),
          [x1 + 0.2, 0.03, z1 + 0.06],
        )
        stone.scale.y = 0.6
        out.push(stone)
      }
    }
    return out
  }

  /**
   * Detail on the grass, in the islet's final size: tufts of blades and, where no stream
   * leads in, a glade. No path is laid: open ground does the leading.
   */
  function ground(
    rnd: (slot: number) => number,
    stream: boolean,
  ): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    // The glade: a broad, uneven patch of sunlit grass over the open foreground, from the
    // door to the way in at the front left. It is open ground, not a trail: nothing is paved or lined.
    if (!stream)
      for (const [k, [x, z, r]] of [
        [-0.1, 0.9, 0.78],
        [0.6, 0.75, 0.5],
        [-0.85, 1.25, 0.55],
        [0.3, 0.3, 0.45],
      ].entries()) {
        const m = mesh(
          new THREE.CylinderGeometry(r + 0.08 * rnd(182 + k), r, 0.02, 9),
          glade,
          [x + 0.1 * (rnd(160 + k) - 0.5), 0.02, z],
        )
        m.rotation.y = rnd(170 + k) * 6.3
        m.castShadow = false
        out.push(m)
      }
    // Grass in patches of three tufts, kept off the middle where the buildings stand and off
    // the open ground at the front left, which stays empty so it reads as the way in. Tufts
    // are smaller toward the front
    for (let k = 0; k < 12; k++) {
      const a = rnd(190 + k) * Math.PI * 2
      const d = 1.2 + 0.85 * rnd(200 + k)
      const [x, z] = [Math.sin(a) * d, Math.cos(a) * d * 0.95]
      if (Math.abs(x - 0.5) < 1.2 && Math.abs(z + 0.55) < 0.7) continue
      if (x < 1.2 && z > -0.1) continue
      // And none behind the building line: only tall plants grow there
      if (z < -0.4) continue
      for (let b = 0; b < 3; b++)
        out.push(
          ...grass(
            [
              x + 0.16 * Math.sin(b * 2.1 + k),
              0,
              z + 0.12 * Math.cos(b * 2.1 + k),
            ],
            (0.26 + 0.16 * rnd(210 + k * 3 + b)) * (1 - 0.16 * z),
            190 + k * 3 + b,
          ),
        )
    }
    return out
  }

  const hemisphere = (r: number) =>
    new THREE.SphereGeometry(r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)

  /**
   * One piece of salvage per islet, picked by seed, so islets differ: rusty barrels, a broken
   * pillar with its rebar showing, old tyres gone to moss, a car husk with a flower growing
   * through it, a leaning utility pole trailing its wire, or a bent road sign. Each carries
   * moss: the old world, grown over.
   */
  function salvage(rnd: (slot: number) => number): THREE.Object3D[] {
    const a = Math.PI + (rnd(121) - 0.5) * 3
    const x = Math.sin(a) * 1.8
    const z = Math.cos(a) * 1.8
    const pick = Math.floor(rnd(200) * 6)
    // The bigger pieces are built round the origin, then set down whole and turned
    const set = (objs: THREE.Object3D[]) => {
      const g = new THREE.Group()
      g.add(...objs)
      g.position.set(x, 0, z)
      g.rotation.y = (rnd(201) - 0.5) * 1.6
      return [g]
    }
    const turned = (o: THREE.Mesh, rx: number, ry: number, rz: number) => {
      o.rotation.set(rx, ry, rz)
      return o
    }
    if (pick === 3) {
      // A car husk, sunk on its rims, moss on the roof and a flower up through the bonnet
      const wheel = (wx: number, wz: number) =>
        mesh(
          new THREE.CylinderGeometry(0.09, 0.09, 0.06, 8).rotateX(Math.PI / 2),
          mat('rockDark'),
          [wx, 0.07, wz],
        )
      return set([
        turned(
          mesh(
            new THREE.BoxGeometry(0.72, 0.16, 0.34),
            mat('roof'),
            [0, 0.17, 0],
          ),
          0,
          0,
          0.06,
        ),
        mesh(
          new THREE.BoxGeometry(0.34, 0.15, 0.3),
          mat('tech'),
          [-0.06, 0.32, 0],
        ),
        mesh(
          new THREE.BoxGeometry(0.36, 0.09, 0.26),
          mat('rockDark'),
          [-0.06, 0.32, 0],
        ),
        wheel(0.24, 0.17),
        wheel(-0.24, 0.17),
        wheel(0.24, -0.17),
        wheel(-0.24, -0.17),
        mesh(
          new THREE.IcosahedronGeometry(0.16, 0).scale(1.2, 0.4, 1),
          mat('moss'),
          [-0.08, 0.41, 0],
        ),
        mesh(
          new THREE.IcosahedronGeometry(0.1, 0).scale(1, 0.5, 1),
          mat('lime'),
          [0.3, 0.27, 0.08],
        ),
        mesh(
          new THREE.CylinderGeometry(0.012, 0.012, 0.26, 5),
          mat('moss'),
          [0.24, 0.38, -0.04],
        ),
        mesh(
          new THREE.SphereGeometry(0.06, 6, 5),
          mat('flower', true),
          [0.24, 0.53, -0.04],
        ),
      ])
    }
    if (pick === 4) {
      // A utility pole, leaning, one wire still hanging from its crossbar, a vine up it
      const lean = 0.22
      const pole = new THREE.Group()
      pole.add(
        mesh(
          new THREE.CylinderGeometry(0.035, 0.045, 1.5, 6),
          mat('wood'),
          [0, 0.75, 0],
        ),
        mesh(new THREE.BoxGeometry(0.6, 0.05, 0.05), mat('wood'), [0, 1.3, 0]),
        ...[-0.25, 0.25].map((dx) =>
          mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 6), mat('cream'), [
            dx,
            1.36,
            0,
          ]),
        ),
        // The wire: one end still on its insulator, the rest hanging slack
        mesh(
          new THREE.BoxGeometry(0.012, 0.7, 0.012),
          mat('rockDark'),
          [0.25, 0.98, 0],
        ),
        mesh(
          new THREE.BoxGeometry(0.07, 0.8, 0.07),
          mat('moss'),
          [0.03, 0.4, 0.02],
        ),
        mesh(
          new THREE.IcosahedronGeometry(0.1, 0),
          mat('lime'),
          [0.05, 0.85, 0.03],
        ),
        mesh(
          new THREE.IcosahedronGeometry(0.09, 0).scale(1, 0.6, 1),
          mat('moss'),
          [-0.25, 1.35, 0],
        ),
      )
      pole.rotation.z = lean
      return set([
        pole,
        mesh(
          new THREE.IcosahedronGeometry(0.16, 0).scale(1, 0.45, 1),
          mat('moss'),
          [0.02, 0.04, 0.05],
        ),
      ])
    }
    if (pick === 5) {
      // A road sign, its post bent, paint faded, rust at one corner, by a block of old kerb
      const sign = new THREE.Group()
      sign.add(
        mesh(
          new THREE.CylinderGeometry(0.02, 0.02, 0.9, 5),
          mat('rockDark'),
          [0, 0.45, 0],
        ),
        mesh(
          new THREE.BoxGeometry(0.42, 0.3, 0.03),
          mat('panel'),
          [0, 0.95, 0],
        ),
        mesh(
          new THREE.BoxGeometry(0.3, 0.05, 0.035),
          mat('cream'),
          [0, 0.98, 0],
        ),
        mesh(
          new THREE.BoxGeometry(0.14, 0.1, 0.036),
          mat('roof'),
          [0.14, 0.85, 0],
        ),
      )
      sign.rotation.set(0.1, 0, -0.3)
      return set([
        sign,
        turned(
          mesh(
            new THREE.BoxGeometry(0.4, 0.12, 0.16),
            mat('rock'),
            [0.32, 0.05, 0.12],
          ),
          0,
          0.5,
          0.12,
        ),
        mesh(
          new THREE.IcosahedronGeometry(0.12, 0).scale(1, 0.45, 1),
          mat('moss'),
          [0.3, 0.13, 0.1],
        ),
      ])
    }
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
   * from 0, a closed bud, to 1, fully open. `seed` is its islet's, so the same spot on two
   * islets grows two different flowers.
   */
  function lotus(
    x: number,
    y: number,
    z: number,
    size: number,
    colour: 'flower' | 'cream' = 'flower',
    open = 1,
    seed = 0,
    // Small heads among other plants are drawn coarser: three rings, fewer faces
    fine = true,
  ): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    // Petals fade from a pale base to a blushing tip; inner rings blush deeper
    const base = palette.cream.clone().lerp(WHITE, 0.7)
    const tip =
      colour === 'flower'
        ? palette.flower.clone().offsetHSL(-0.02, 0.15, -0.12)
        : palette.flower.clone().lerp(WHITE, 0.35)
    const shade = new THREE.Color()
    // No two alike: each flower takes its own size and one of three fullnesses from where it
    // stands and whose islet it is. All are cups of broad petals
    const pick = (n: number) => {
      const v =
        Math.sin(x * 12.9898 + z * 78.233 + y * 3.7 + seed * 5.17 + n) *
        43758.5453
      return v - Math.floor(v)
    }
    size *= 0.85 + 0.4 * pick(1)
    const [more, wide, spread] = [
      [0, 1, 1],
      [1, 0.9, 1.06],
      [-1, 1.18, 0.94],
    ][Math.floor(pick(2) * 3)]
    let ring = 0
    // Ring on ring, as a lotus is built: the outer petals lie open, each ring inside stands
    // steeper, and the innermost hug the heart
    for (const [n, tilt, long] of [
      [8, 1.1, 1],
      [8, 0.75, 0.95],
      [6, 0.48, 0.82],
      [5, 0.42, 0.5],
    ].filter((_, k) => fine || k < 3)) {
      const count = n + more
      const lean = tilt * spread * (0.15 + 0.85 * open)
      const blush = 0.8 + 0.15 * ring++
      const geo = new THREE.SphereGeometry(1, fine ? 6 : 5, fine ? 6 : 4).scale(
        0.25 * size * wide,
        0.34 * size * long,
        0.07 * size,
      )
      const at = geo.attributes.position
      const colours = new Float32Array(at.count * 3)
      for (let i = 0; i < at.count; i++) {
        // 0 at the petal's foot, 1 at its tip
        const t = (at.getY(i) / (0.34 * size * long) + 1) / 2
        // A lotus petal: a narrow foot, broad shoulders past its middle, then a short point.
        // It is a spoon: its edges and its tip curl in toward the heart
        const broad = t < 0.5 ? 0.3 + 1.4 * t : 1 - ((t - 0.5) * 2) ** 2.2
        const round = 2 * Math.sqrt(Math.max(0, t * (1 - t))) + 0.001
        at.setX(i, (at.getX(i) / round) * broad)
        const u = at.getX(i) / (0.25 * size * wide)
        at.setZ(i, at.getZ(i) - size * (0.1 * u * u + 0.11 * t * t))
        shade.copy(base).lerp(tip, Math.min(1, t ** 1.7 * blush * 1.15))
        shade.toArray(colours, i * 3)
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colours, 3))
      geo.computeVertexNormals()
      for (let k = 0; k < count; k++) {
        // Each ring's petals stand in the gaps of the ring outside it
        const a = ((k + ring / 2) / count) * Math.PI * 2 + seed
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
          new THREE.CylinderGeometry(0.2 * size, 0.1 * size, 0.3 * size, 8),
          mat('gold', true),
          [x, y + 0.19 * size, z],
        ),
        // A fringe of stamens round the heart
        mesh(
          new THREE.CylinderGeometry(
            0.3 * size,
            0.16 * size,
            0.1 * size,
            10,
            1,
            true,
          ),
          mat('gold', true),
          [x, y + 0.2 * size, z],
        ),
      )
    return out
  }

  /**
   * A thin stem that bends a little on its way up, each its own way. It stands at (x, z) and
   * its top comes back over its foot's place, so what it carries sits where it was put.
   */
  const bent = (
    x: number,
    tall: number,
    z: number,
    r: number,
    key: keyof Palette,
    more = 0,
  ) => {
    const b =
      Math.sin(x * 37.1 + z * 91.7 + tall * 13) * 0.16 * Math.min(1, tall) +
      more
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(b, 0, b * 0.5),
      new THREE.Vector3(-b, tall * 0.6, -b * 0.5),
      new THREE.Vector3(0, tall, 0),
    )
    return mesh(new THREE.TubeGeometry(curve, 8, r, 5), mat(key), [x, 0, z])
  }

  /**
   * A lotus leaf: a round leaf that dips to its middle and curls in slow waves at its rim, with
   * one slit cut in to the middle and a few drops of dew. Each one waves and turns its own way.
   */
  function pad(
    x: number,
    y: number,
    z: number,
    r: number,
    key: 'leaf' | 'lime' | 'moss' = 'moss',
    // How deep it cups and how much its rim ruffles: the tall plant's leaves each differ
    cup = 0.24,
    ruffle = 0.1,
  ): THREE.Object3D[] {
    const turn = x * 7 + z * 13 + r * 5
    // How high the leaf's surface sits at a point, above its middle
    const lift = (a: number, t: number) =>
      r * (cup * t * t + ruffle * Math.sin(3 * a + turn) * t * t)
    // The slit is the wedge left out of the round, centred on `turn`
    const geo = new THREE.CylinderGeometry(
      r,
      r * 0.93,
      r * 0.07,
      22,
      2,
      false,
      turn + 0.15,
      Math.PI * 2 - 0.3,
    )
    const at = geo.attributes.position
    for (let i = 0; i < at.count; i++) {
      const [px, pz] = [at.getX(i), at.getZ(i)]
      const a = Math.atan2(px, pz)
      const t = Math.hypot(px, pz) / r
      // A wavy outline, not a perfect circle
      const wide = 1 + 0.07 * Math.sin(5 * a + turn * 2) * t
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
   * A leaf as a closed sliver: pointed at both ends, arching over toward its tip. A toothed
   * one is a fern frond.
   */
  const blade = (len: number, wide: number, arch: number, toothed: boolean) => {
    const rings = toothed ? 16 : 6
    const geo = new THREE.SphereGeometry(0.5, 4, rings)
      .scale(wide, len, wide * 0.12)
      .translate(0, len / 2, 0)
    const at = geo.attributes.position
    for (let i = 0; i < at.count; i++) {
      const t = Math.min(1, Math.max(0, at.getY(i) / len))
      if (toothed) {
        // A frond: widest low down and drawn out to a long point, cut into many small
        // leaflets down to its rib
        const taper = t < 0.15 ? t / 0.15 : ((1 - t) / 0.85) ** 0.7
        const cut = Math.round(t * rings) % 2 ? 0.35 : 1
        at.setX(
          i,
          (at.getX(i) / (2 * Math.sqrt(t * (1 - t)) + 0.001)) * taper * cut,
        )
      }
      at.setZ(i, at.getZ(i) + arch * len * t * t)
    }
    geo.computeVertexNormals()
    return geo
  }

  /**
   * A cluster of plants growing from one spot, so greenery reads as a few bunches, not a scatter.
   * Each kind is a plant of its own, and none is a lotus: lotus leaves belong to the tall
   * plants. Ferns (0), irises (1), flower spires (2).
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
    const r = (k: number) => rnd(slot + k)
    // A leaf standing at a foot, leaned outward the way it is turned
    const put = (
      dx: number,
      dz: number,
      len: number,
      wide: number,
      key: keyof Palette,
      lean: number,
      turn: number,
      arch = 0.3,
      toothed = false,
      y = 0,
    ) => {
      const m = mesh(blade(len, wide, arch, toothed), mat(key), [dx, y, dz])
      m.rotation.set(lean, turn, 0, 'YXZ')
      out.push(m)
    }
    const turns = (k: number, n: number) => (k / n) * Math.PI * 2 + r(6) * 6
    if (kind === 0) {
      // Ferns: toothed fronds arching out of one crown, young ones upright in the middle
      for (let k = 0; k < 9; k++)
        put(
          0,
          0,
          1.5 + 0.6 * r(10 + k),
          0.5,
          k % 2 ? 'moss' : 'leaf',
          0.3 + 0.3 * r(20 + k),
          turns(k, 9),
          0.4,
          true,
        )
      for (let k = 0; k < 3; k++)
        put(
          0,
          0,
          0.9 + 0.3 * r(30 + k),
          0.3,
          'lime',
          0.12,
          turns(k, 3),
          0.1,
          true,
        )
    } else if (kind === 1) {
      // Irises: sword leaves in a fan, and three flowers held over them
      for (let k = 0; k < 9; k++)
        put(
          (r(10 + k) - 0.5) * 0.7,
          (r(20 + k) - 0.5) * 0.5,
          1.2 + 0.7 * r(30 + k),
          0.16,
          k % 2 ? 'lime' : 'leaf',
          0.08 + 0.2 * r(40 + k),
          turns(k, 9),
          0.08,
        )
      const colour = r(5) < 0.5 ? 'tank' : 'panel'
      for (let k = 0; k < 3; k++) {
        const [dx, dz, tall] = [
          (k - 1) * 0.4,
          (r(50 + k) - 0.5) * 0.4,
          1.7 + 0.25 * k,
        ]
        out.push(bent(dx, tall, dz, 0.022, 'leaf'))
        // Three petals fall, three stand
        for (let f = 0; f < 6; f++)
          put(
            dx,
            dz,
            f % 2 ? 0.34 : 0.44,
            0.24,
            f % 2 ? 'cream' : colour,
            f % 2 ? 0.3 : 1.7,
            turns(f, 6) + k,
            f % 2 ? -0.2 : 0.3,
            false,
            tall,
          )
      }
    } else {
      // Flower spires: bells climbing tall stalks over a rosette of broad leaves
      for (let k = 0; k < 6; k++)
        put(
          0,
          0,
          0.9 + 0.2 * r(10 + k),
          0.42,
          k % 2 ? 'leaf' : 'moss',
          1.0,
          turns(k, 6),
          0.3,
        )
      const colour = r(5) < 0.5 ? 'flower' : 'cream'
      for (let k = 0; k < 3; k++) {
        const [dx, dz, tall] = [
          (k - 1) * 0.3,
          (r(50 + k) - 0.5) * 0.3,
          1.6 + 0.35 * k,
        ]
        out.push(bent(dx, tall, dz, 0.022, 'leaf'))
        for (let f = 0; f < 7; f++) {
          const [up, size] = [0.45 + 0.085 * f, 0.1 - 0.009 * f]
          out.push(
            mesh(
              new THREE.ConeGeometry(size, 2 * size, 5, 1, true),
              mat(colour),
              [
                dx + Math.sin(f * 2.4 + k) * size * 0.8,
                tall * up,
                dz + Math.cos(f * 2.4 + k) * size * 0.8,
              ],
            ),
          )
        }
      }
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
   * The tall plant at the back of an islet: lotus leaves held up like parasols, one tall and
   * one or two lower beside it, sometimes with a flower. Height, size and shade differ per
   * islet. Slim stalks, so it covers nothing.
   */
  function tree(x: number, z: number, rnd: (slot: number) => number) {
    const leaf = (
      dx: number,
      tall: number,
      dz: number,
      r: number,
      key: 'leaf' | 'lime' | 'moss',
      slot: number,
    ) => [
      bent(x + dx, tall, z + dz, 0.026, key),
      // One leaf nearly flat, the next a cup, the next ruffled
      ...pad(
        x + dx,
        tall,
        z + dz,
        r,
        key,
        0.08 + 0.4 * rnd(slot),
        0.04 + 0.16 * rnd(slot + 1),
      ),
    ]
    // Lower than the building beside it, and in a soft green: the building leads
    const tall = 1.3 + 0.3 * rnd(90)
    return [
      ...leaf(
        0,
        tall,
        0,
        0.45 + 0.25 * rnd(91),
        rnd(92) < 0.5 ? 'leaf' : 'lime',
        300,
      ),
      ...leaf(
        0.75,
        0.95 + 0.3 * rnd(93),
        0.35,
        0.3 + 0.25 * rnd(94),
        'lime',
        302,
      ),
      ...(rnd(96) < 0.5
        ? leaf(
            -0.7,
            0.6 + 0.3 * rnd(97),
            0.4,
            0.26 + 0.2 * rnd(99),
            'leaf',
            304,
          )
        : []),
      // A flower on its own thin stem, held above the leaves
      ...(rnd(95) < 0.5
        ? [
            bent(x - 0.5, tall + 0.2, z + 0.35, 0.02, 'leaf'),
            ...lotus(
              x - 0.5,
              tall + 0.2,
              z + 0.35,
              0.65,
              'flower',
              0.8,
              rnd(98),
            ),
          ]
        : []),
    ]
  }

  /**
   * A street lamp left from the old world: a rusted post on a concrete footing, leaning, its
   * arm bent, a vine up it and the one lamp head still lit. `side` is the way the arm points.
   */
  function streetlamp(x: number, z: number, tall: number, side: 1 | -1) {
    const g = new THREE.Group()
    const arm = mesh(new THREE.BoxGeometry(0.3, 0.035, 0.035), mat('roof'), [
      side * 0.13,
      tall + 0.04,
      0,
    ])
    arm.rotation.z = side * 0.3
    g.add(
      mesh(new THREE.BoxGeometry(0.14, 0.08, 0.14), mat('rock'), [0, 0.04, 0]),
      mesh(new THREE.CylinderGeometry(0.025, 0.04, tall, 6), mat('roof'), [
        0,
        tall / 2,
        0,
      ]),
      arm,
      mesh(new THREE.BoxGeometry(0.17, 0.05, 0.1), mat('rockDark'), [
        side * 0.3,
        tall + 0.07,
        0,
      ]),
      mesh(new THREE.BoxGeometry(0.13, 0.04, 0.07), mat('glow', true), [
        side * 0.3,
        tall + 0.03,
        0,
      ]),
      mesh(new THREE.BoxGeometry(0.05, tall * 0.5, 0.05), mat('moss'), [
        0.02,
        tall * 0.27,
        0.02,
      ]),
      mesh(new THREE.IcosahedronGeometry(0.07, 0), mat('lime'), [
        0.03,
        tall * 0.55,
        0.03,
      ]),
      mesh(
        new THREE.IcosahedronGeometry(0.07, 0).scale(1, 0.5, 1),
        mat('moss'),
        [side * 0.3, tall + 0.11, 0],
      ),
    )
    g.position.set(x, 0, z)
    g.rotation.z = -side * 0.09
    return g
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
      // An old street lamp, still lit
      return [streetlamp(1.6, -1.6, 1.25, 1)]
    return []
  }

  /**
   * The last Zone's islet is a harbour, in its final size: a big pond over its middle and
   * right that runs out over the right rim, a boardwalk from the grass out to where the dock
   * house stands on its stilts (see dockhouse), and a pier on from there to the rim, where
   * steps lead down to the wooden rowing boat moored broadside at the islet's edge: where
   * things end up, ready to set off again. `rimAt` is how far the land reaches in a direction.
   */
  function harbour(rimAt: (a: number) => number): {
    land: THREE.Object3D[]
    adrift: THREE.Group
  } {
    const boat = new THREE.Group()
    const hull = (geo: THREE.BufferGeometry) => geo.scale(1.9, 1, 0.8)
    const oar = (side: number) => {
      const g = new THREE.Group()
      g.add(
        mesh(new THREE.BoxGeometry(0.5, 0.02, 0.025), mat('cream'), [0, 0, 0]),
        mesh(
          new THREE.BoxGeometry(0.14, 0.012, 0.06),
          mat('cream'),
          [0.3, 0, 0],
        ),
      )
      // The oar on the jetty side is shipped, laid along the boat
      g.position.set(-0.02, 0.03, side > 0 ? 0.06 : -0.2)
      g.rotation.set(0, side > 0 ? 0.12 : 1.1, side > 0 ? 0 : 0.12)
      return g
    }
    boat.add(
      mesh(
        hull(
          new THREE.SphereGeometry(
            0.22,
            14,
            6,
            0,
            Math.PI * 2,
            Math.PI / 2,
            Math.PI / 2,
          ).scale(1, 0.7, 1),
        ),
        mat('wood'),
        [0, 0, 0],
      ),
      // Wood all through, the floor in paler planks so it never reads as full of water:
      // the pale gunwale, the floor inside it, two thwarts and a red fender on each side
      mesh(
        hull(new THREE.TorusGeometry(0.22, 0.016, 6, 20).rotateX(Math.PI / 2)),
        mat('cream'),
        [0, 0, 0],
      ),
      mesh(
        hull(new THREE.CylinderGeometry(0.205, 0.205, 0.02, 14)),
        mat('path'),
        [0, -0.035, 0],
      ),
      ...[-1, 1].map((side) =>
        mesh(
          new THREE.SphereGeometry(0.035, 8, 6).scale(2.2, 1, 1),
          mat('roof'),
          [0.02, -0.02, side * 0.19],
        ),
      ),
      mesh(
        new THREE.BoxGeometry(0.07, 0.02, 0.32),
        mat('wood'),
        [0.1, -0.01, 0],
      ),
      mesh(
        new THREE.BoxGeometry(0.07, 0.02, 0.3),
        mat('wood'),
        [-0.12, -0.01, 0],
      ),
      mesh(
        new THREE.SphereGeometry(0.05, 8, 6).scale(1, 0.5, 1),
        mat('roof'),
        [0.27, -0.005, 0],
      ),
      mesh(
        new THREE.BoxGeometry(0.06, 0.05, 0.06),
        mat('wood'),
        [-0.01, 0, 0.03],
      ),
      oar(1),
      oar(-1),
      // The lantern on a post at the stern, moss on the bow
      mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.22, 5),
        mat('roof'),
        [-0.38, 0.1, 0],
      ),
      // A box lantern under a dark cap, like the street lamps, not a bare bulb
      mesh(
        new THREE.BoxGeometry(0.06, 0.06, 0.06),
        mat('gold', true),
        [-0.38, 0.23, 0],
      ),
      mesh(
        new THREE.BoxGeometry(0.085, 0.02, 0.085),
        mat('rockDark'),
        [-0.38, 0.27, 0],
      ),
      mesh(
        new THREE.IcosahedronGeometry(0.06, 0).scale(1.2, 0.5, 1),
        mat('moss'),
        [0.36, 0.01, 0.02],
      ),
    )
    boat.scale.setScalar(2.3)
    // Moored against the landing at the foot of the steps, broadside, close enough to board
    const rim = rimAt(Math.PI / 2)
    // Beside the mouth, where the pond meets the rim: the pier stays over water all the way
    const quay = 1.22
    const [qx, qz] = [Math.sin(quay), Math.cos(quay)]
    const edgeAt = rimAt(quay)
    boat.position.set(qx * (edgeAt + 0.74), -0.27, qz * (edgeAt + 0.74))
    boat.rotation.y = quay
    const adrift = new THREE.Group()
    adrift.add(boat)
    const b = (
      w: number,
      h: number,
      d: number,
      key: keyof Palette,
      at: [number, number, number],
    ) => mesh(new THREE.BoxGeometry(w, h, d), mat(key), at)
    // The pond: it takes the middle and right of the islet, under where the building stands
    const [px, pz, R] = [0.8, 0.0, 1.58]
    const out: THREE.Object3D[] = [
      mesh(
        wobbly(new THREE.CylinderGeometry(R, R * 0.96, 0.06, 28), 11),
        mat('water'),
        [px, 0.03, pz],
      ),
    ]
    // Its rim: stones and moss in turn, so the pond reads as dug into the grass
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2
      const k = (R + 0.04 * Math.sin(i * 2.3)) * edge(a, 11)
      const stone = mesh(
        new THREE.DodecahedronGeometry(0.12 + 0.05 * Math.sin(i * 1.7) ** 2, 0),
        mat(i % 3 ? 'rock' : 'moss'),
        [px + Math.sin(a) * k, 0.05, pz + Math.cos(a) * k],
      )
      stone.scale.y = 0.55
      const [stx, stz] = [stone.position.x, stone.position.z]
      // None in the mouth on the right, where the water runs out, and none off the land
      if (
        stx < rim - 0.35 ||
        (Math.abs(stz - 0.3) > 0.5 && Math.hypot(stx, stz) < rim - 0.15)
      )
        out.push(stone)
    }
    // The mouth: the pond runs out over the right rim and falls away
    const fall = b(0.05, 0.9, 0.6, 'water', [rim + 0.07, -0.42, 0.3])
    fall.castShadow = false
    out.push(
      b(rim + 0.1 - (px + R * 0.6), 0.06, 0.62, 'water', [
        (rim + 0.1 + px + R * 0.6) / 2,
        0.03,
        0.3,
      ]),
      fall,
    )
    // The pier: planks from the deck's front right out over the pond to the rim, on posts
    const [p0x, p0z, p1x, p1z] = [
      1.0,
      0.5,
      qx * (edgeAt - 0.05),
      qz * (edgeAt - 0.05),
    ]
    const along = Math.atan2(p1x - p0x, p1z - p0z)
    for (let k = 0; k < 7; k++) {
      const t = k / 6
      const plank = b(
        0.4 + 0.05 * Math.sin(k * 2.1),
        0.035,
        0.16,
        k % 3 === 2 ? 'rock' : 'wood',
        [p0x + (p1x - p0x) * t, 0.13 + 0.008 * (k % 2), p0z + (p1z - p0z) * t],
      )
      plank.rotation.y = along + 0.05 * Math.sin(k * 3.7)
      out.push(plank)
    }
    for (const t of [0.45, 1])
      for (const side of [-1, 1])
        out.push(
          b(0.06, 0.44, 0.06, 'rockDark', [
            p0x + (p1x - p0x) * t + side * Math.cos(along) * 0.19,
            0.1,
            p0z + (p1z - p0z) * t - side * Math.sin(along) * 0.19,
          ]),
        )
    // The steps: from the pier's end down over the rim to a landing beside the boat, the
    // landing on two posts that stand proud of it, one wrapped in rope and holding the line
    const out2 = (d: number, y: number, side = 0): [number, number, number] => [
      qx * (edgeAt + d) + side * qz,
      y,
      qz * (edgeAt + d) - side * qx,
    ]
    for (let k = 0; k < 2; k++) {
      const step = b(
        0.42,
        0.03,
        0.17,
        k % 2 ? 'wood' : 'rock',
        out2(0.07 + 0.14 * k, 0.04 - 0.11 * k),
      )
      step.rotation.y = quay + 0.04 * Math.sin(k * 2.9)
      adrift.add(step)
    }
    const landing = b(0.56, 0.035, 0.24, 'wood', out2(0.38, -0.2))
    landing.rotation.y = quay
    const line = b(0.014, 0.014, 0.16, 'cream', out2(0.54, -0.13, 0.24))
    line.rotation.y = quay
    adrift.add(
      landing,
      line,
      mesh(
        new THREE.TorusGeometry(0.05, 0.016, 5, 10).rotateX(Math.PI / 2),
        mat('cream'),
        out2(0.46, 0.0, 0.24),
      ),
      ...[-0.24, 0.24].map((side) => {
        const post = b(0.07, 0.6, 0.07, 'rockDark', out2(0.46, -0.22, side))
        post.rotation.y = quay
        return post
      }),
    )
    // The boardwalk: worn planks laid crosswise from the grass at the front left out over the
    // water to the deck, none quite square, on posts that stand proud of it
    const [ax, az, bx, bz] = [-0.95, 0.8, 0.0, 0.28]
    const turn = Math.atan2(bx - ax, bz - az)
    const n = 9
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1)
      const plank = b(
        0.4 + 0.06 * Math.sin(k * 2.3),
        0.035,
        0.115,
        k % 3 === 1 ? 'rock' : 'wood',
        [ax + (bx - ax) * t, 0.13 + 0.008 * (k % 2), az + (bz - az) * t],
      )
      plank.rotation.y = turn + 0.06 * Math.sin(k * 3.1)
      out.push(plank)
    }
    const [sx, sz] = [Math.cos(turn) * 0.19, -Math.sin(turn) * 0.19]
    for (const [k, t] of [0.35, 0.7, 1].entries())
      for (const side of [-1, 1]) {
        const tall = 0.42 + 0.08 * Math.sin(k * 2.1 + side)
        out.push(
          b(0.06, tall, 0.06, 'rockDark', [
            ax + (bx - ax) * t + side * sx,
            tall / 2 - 0.1,
            az + (bz - az) * t + side * sz,
          ]),
        )
      }
    // A post at the pier's foot, wrapped in rope, with a red buoy hung on it
    const [mx, mz] = [0.95, 0.62]
    const buoy = mesh(new THREE.SphereGeometry(0.06, 8, 6), mat('roof'), [
      mx + 0.07,
      0.12,
      mz + 0.04,
    ])
    buoy.scale.y = 1.3
    out.push(
      b(0.07, 0.5, 0.07, 'rockDark', [mx, 0.15, mz]),
      mesh(
        new THREE.TorusGeometry(0.05, 0.016, 5, 10).rotateX(Math.PI / 2),
        mat('cream'),
        [mx, 0.3, mz],
      ),
      buoy,
    )
    // Lily pads on the open water, one with a small lotus. Nothing else grows on water
    out.push(
      ...pad(px + 0.75, 0.07, pz + 1.0, 0.17, 'leaf'),
      ...pad(px + 0.25, 0.07, pz + 1.1, 0.13, 'lime'),
      ...pad(px + 1.0, 0.07, pz - 0.2, 0.15, 'moss'),
      ...lotus(px + 0.75, 0.09, pz + 1.0, 0.2, 'flower', 1, 5),
    )
    return { land: out, adrift }
  }

  /** A stepping stone between islets: a flat lily pad, its slit turned its own way. */
  const stone = (turn: number) =>
    mesh(
      new THREE.CylinderGeometry(
        0.36,
        0.33,
        0.05,
        20,
        1,
        false,
        turn,
        Math.PI * 2 - 0.35,
      ),
      mat(GREENS[Math.floor(turn) % 3]),
      [0, 0, 0],
    )

  /** One piece of an instanced shape: drawn once per object, in one draw call. */
  const part = (
    geo: THREE.BufferGeometry,
    key: keyof Palette,
    [x, y, z]: [number, number, number],
    glow = false,
  ): Part => {
    // weather() reads these to know what the piece is made of
    geo.userData = { key, glow }
    return { geometry: geo.translate(x, y, z), material: mat(key, glow) }
  }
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
   * The kinds of Item object. The World is what grew back after the cities: buildings are
   * salvaged and lived in, never new, and each is one place with a purpose. The Item tier
   * makes them bigger and adds to them. The style picks the kinds an Island keeps: a nature
   * Island a service depot, a scrap house, an old windmill, a conservatory and a library; a
   * tech Island two round pods, a bell tower, a hangar, an observatory and a noodle kiosk.
   */
  const kinds = (style: BuildingStyle): ((tier: number) => Part[])[] =>
    style === 'nature'
      ? [depot, stilt, mill, conservatory, library]
      : [(t) => pod(t, 0), (t) => pod(t, 1), bell, hangar, observatory, kiosk]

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
  const capsule = (r: number, long: number) =>
    new THREE.CapsuleGeometry(r, long, 4, 8).rotateZ(Math.PI / 2)

  /**
   * A service depot cobbled together from what was left: a teal cabin under a dark gable, a red
   * tank tower carrying a billboard, a pink trailer, a yellow sign on a post and a parasol.
   */
  function depot(tier: number): Part[] {
    const out: Part[] = [
      part(box(0.64, 0.025, 0.46), 'wood', [0, 0.0125, 0]),
      // The cabin, its gable, lit windows either side of the door, and an awning over them
      part(box(0.3, 0.2, 0.26), 'teal', [0.1, 0.125, -0.04]),
      part(
        new THREE.CylinderGeometry(0.19, 0.19, 0.36, 3)
          .rotateZ(Math.PI / 2)
          .rotateX(-Math.PI / 2)
          .scale(1, 0.6, 1),
        'panel',
        [0.1, 0.282, -0.04],
      ),
      part(box(0.07, 0.07, 0.02), 'glow', [0.01, 0.14, 0.092], true),
      part(box(0.07, 0.07, 0.02), 'glow', [0.19, 0.14, 0.092], true),
      part(box(0.06, 0.13, 0.02), 'wood', [0.1, 0.09, 0.092]),
      part(box(0.32, 0.012, 0.1).rotateX(0.35), 'roof', [0.1, 0.205, 0.145]),
      part(tube(0.02, 0.12, 8), 'rock', [0.02, 0.34, -0.12]),
      part(tuft(0.07), 'moss', [0.18, 0.33, -0.08]),
      // The tank tower, banded, with a billboard on top
      part(tube(0.09, 0.36, 12), 'roof', [-0.17, 0.205, -0.06]),
      part(
        ring(0.092, 0.008).rotateX(Math.PI / 2),
        'cream',
        [-0.17, 0.13, -0.06],
      ),
      part(
        ring(0.092, 0.008).rotateX(Math.PI / 2),
        'cream',
        [-0.17, 0.3, -0.06],
      ),
      part(
        new THREE.CylinderGeometry(0.05, 0.095, 0.05, 12),
        'rockDark',
        [-0.17, 0.41, -0.06],
      ),
      part(disc(0.03), 'glow', [-0.17, 0.22, 0.032], true),
      part(rod(0.1), 'rockDark', [-0.24, 0.47, -0.06]),
      part(rod(0.1), 'rockDark', [-0.1, 0.47, -0.06]),
      part(box(0.27, 0.1, 0.012), 'cream', [-0.17, 0.55, -0.066]),
      part(box(0.23, 0.065, 0.014), 'tech', [-0.17, 0.55, -0.058]),
      // A round pink trailer out front
      part(capsule(0.07, 0.1), 'flower', [-0.14, 0.095, 0.14]),
      part(box(0.1, 0.012, 0.145), 'cream', [-0.14, 0.166, 0.14]),
      part(disc(0.03), 'glow', [-0.14, 0.1, 0.212], true),
      // The sign on its post, a parasol, an aerial and clutter on the deck
      part(rod(0.28), 'rockDark', [0.27, 0.14, 0.17]),
      part(box(0.22, 0.09, 0.012).rotateZ(0.15), 'roof', [0.24, 0.31, 0.168]),
      part(box(0.19, 0.06, 0.016).rotateZ(0.15), 'gold', [0.24, 0.31, 0.176]),
      part(rod(0.2), 'rockDark', [-0.28, 0.1, 0.05]),
      part(new THREE.ConeGeometry(0.1, 0.05, 8), 'tank', [-0.28, 0.215, 0.05]),
      part(rod(0.26), 'rockDark', [0.22, 0.44, -0.1]),
      part(ball(0.022), 'tech', [0.22, 0.58, -0.1], true),
      part(box(0.08, 0.07, 0.08), 'path', [0.29, 0.06, -0.03]),
      part(tube(0.035, 0.08, 8), 'roof', [0.29, 0.065, 0.07]),
      part(box(0.02, 0.1, 0.012), 'moss', [0.23, 0.17, 0.092]),
    ]
    return sized(out, tier)
  }

  /**
   * A round pod from before, patched up and lived in. One is a yellow ball with a great glass
   * bubble for a front, a visor over the machine at its foot, a saucer cupola, a chimney and
   * purple tanks. The other is a tall white egg with a big yellow-rimmed window, a yellow
   * awning over a balcony, aerials on top and a red machine by the door. The top tier adds a
   * small pod beside it.
   */
  function pod(tier: number, variant: number): Part[] {
    const yellow = variant === 0
    const hull = yellow ? 'gold' : 'cream'
    const rim = yellow ? 'tech' : 'gold'
    const r = [0.2, 0.23, 0.25, 0.27][tier]
    const sy = yellow ? 0.92 : 1.3
    const cy = 0.05 + r * sy * 0.92
    // A place on the hull: `a` turns from the front round to the right, `up` runs -1 to 1
    const on = (a: number, up: number, out = 1): [number, number, number] => {
      const d = r * Math.sqrt(1 - up * up) * out
      return [Math.sin(a) * d, cy + r * sy * up, Math.cos(a) * d]
    }
    const porthole = (a: number, up: number, size: number, lit = false) => [
      part(ring(size, size * 0.26).rotateY(a), rim, on(a, up, 0.95)),
      part(disc(size).rotateY(a), lit ? 'glow' : 'water', on(a, up, 0.96), lit),
    ]
    const top = cy + r * sy - 0.015
    const out: Part[] = [
      part(
        new THREE.CylinderGeometry(r * 0.6, r * 0.72, 0.08, 12),
        'rockDark',
        [0, 0.04, 0],
      ),
      part(ball(r, sy), hull, [0, cy, 0]),
      part(ring(r * 1.004, 0.008).rotateX(Math.PI / 2), 'rockDark', [0, cy, 0]),
      part(tuft(r * 0.42, 0.4), 'moss', on(2.5, 0.8)),
      part(box(0.02, 0.1, 0.014).rotateY(-1.4), 'moss', on(-1.4, 0.4)),
      // Rust where the paint has gone: a patch on the shoulder and a streak run down from it
      part(
        mergeGeometries([
          ball(r * 0.3, 0.7)
            .scale(1, 1, 0.25)
            .rotateY(1.7)
            .translate(...on(1.7, 0.35, 0.97)),
          box(r * 0.12, r * 0.5, 0.012)
            .rotateY(1.7)
            .translate(...on(1.7, -0.05, 1.0)),
          ball(r * 0.2, 0.8)
            .scale(1, 1, 0.25)
            .rotateY(0.2)
            .translate(...on(0.2, -0.45, 0.97)),
        ])!,
        'roof',
        [0, 0, 0],
      ),
      part(tuft(r * 0.3, 0.4), 'moss', on(-2.2, -0.75, 1.15)),
    ]
    if (yellow) {
      const a = -0.75
      out.push(
        // The glass bubble and its frame
        part(ball(r * 0.74), 'water', on(a, 0, 0.5)),
        part(ring(r * 0.71, 0.016).rotateY(a), 'rockDark', on(a, 0, 0.7)),
        ...porthole(0.45, 0.45, 0.05),
        ...porthole(0.95, -0.05, 0.04),
        // A visor over the machine at its foot, with three purple lenses
        part(ball(0.13, 0.28).scale(1.25, 1, 1), hull, [
          r * 0.62,
          cy - r * sy * 0.42,
          r * 0.62,
        ]),
        part(box(0.15, 0.13, 0.12), 'rock', [r * 0.62, 0.065, r * 0.8]),
        part(
          disc(0.028),
          'tank',
          [r * 0.62 - 0.04, 0.09, r * 0.8 + 0.062],
          true,
        ),
        part(
          disc(0.028),
          'tank',
          [r * 0.62 + 0.04, 0.09, r * 0.8 + 0.062],
          true,
        ),
        part(disc(0.02), 'tank', [r * 0.62, 0.035, r * 0.8 + 0.062], true),
      )
      if (tier > 0)
        out.push(
          // The cupola: a saucer rim under a glass dome
          part(tube(r * 0.3, 0.04, 12), 'rockDark', [0, top + 0.01, 0]),
          part(tube(r * 0.5, 0.018, 14), hull, [0, top + 0.035, 0]),
          part(dome(r * 0.36), 'water', [0, top + 0.044, 0]),
          part(ball(0.025), hull, [0, top + 0.044 + r * 0.36, 0]),
          part(rod(0.2), 'rock', [r * 0.6, top, -r * 0.3]),
        )
      if (tier > 1) {
        const h = top + 0.08
        out.push(
          part(tube(0.05, h, 8), hull, [-r * 0.8, h / 2, -r * 0.45]),
          part(tube(0.054, 0.02, 8), 'rockDark', [-r * 0.8, h, -r * 0.45]),
          part(dome(0.05), 'tank', [-r * 0.8, h + 0.01, -r * 0.45]),
          part(capsule(0.055, 0.14), 'tank', [
            r * 0.85,
            cy + r * 0.3,
            -r * 0.6,
          ]),
          part(capsule(0.045, 0.12), 'tank', [r * 0.95, cy, -r * 0.5]),
        )
      }
    } else {
      out.push(
        // A swelling at the foot, the big window, a porthole, a name plate and doors
        part(ball(r * 0.75, 0.6), hull, [-r * 0.55, r * 0.4, r * 0.25]),
        ...porthole(0.6, -0.1, r * 0.4),
        ...porthole(0.95, 0.5, 0.045),
        part(
          box(0.1, 0.045, 0.012).rotateY(-0.3),
          'gold',
          on(-0.3, 0.55, 0.99),
        ),
        part(box(0.06, 0.1, 0.02), 'rockDark', on(0, -0.75, 1.02)),
        part(disc(0.012).rotateY(0.15), 'rockDark', on(0.15, 0.4, 0.99)),
        part(disc(0.012).rotateY(-0.05), 'rockDark', on(-0.05, 0.25, 0.99)),
        // A red machine by the door and a red hatch in the grass
        part(box(0.13, 0.08, 0.1), 'roof', [r * 0.6, 0.04, r * 1.0]),
        part(box(0.09, 0.02, 0.102), 'cream', [r * 0.6, 0.055, r * 1.0]),
        part(dome(0.06), 'roof', [-r * 1.15, 0, r * 0.75]),
      )
      if (tier > 0)
        out.push(
          // Aerials with glass bulbs, in a tuft of yellow growth
          part(tuft(0.05), 'gold', [0, top + 0.02, 0]),
          ...[
            [-0.04, 0.14],
            [0.03, 0.2],
            [0.06, 0.1],
          ].flatMap(([dx, h]) => [
            part(rod(h), 'rock', [dx, top + h / 2, 0]),
            part(ball(0.024), 'water', [dx, top + h + 0.01, 0], true),
          ]),
        )
      if (tier > 1)
        out.push(
          // The yellow awning over a balcony like a bowl
          part(box(0.3, 0.012, 0.16).rotateZ(0.12), 'gold', [
            -r * 0.7,
            cy + r * sy * 0.12,
            r * 0.75,
          ]),
          part(dome(0.085).rotateX(Math.PI), hull, [
            -r * 0.6,
            cy - r * sy * 0.2,
            r * 0.9,
          ]),
          part(tube(0.088, 0.012, 12), 'rock', [
            -r * 0.6,
            cy - r * sy * 0.2,
            r * 0.9,
          ]),
          ...porthole(1.3, -0.45, 0.045, true),
        )
    }
    if (tier > 2) {
      const s = r * 0.5
      const at: [number, number, number] = [
        r * 1.3,
        0.03 + s * sy * 0.9,
        -r * 0.15,
      ]
      out.push(
        part(tube(s * 0.6, 0.06, 10), 'rockDark', [at[0], 0.03, at[2]]),
        part(ball(s, sy), hull, at),
        part(ring(0.04, 0.011), rim, [at[0], at[1], at[2] + s * 0.95]),
        part(disc(0.04), 'water', [at[0], at[1], at[2] + s * 0.96]),
      )
    }
    return out
  }

  /**
   * An old windmill: a tapering stone tower held up by long timber legs, a railed walkway, a
   * green dome for a cabin under a timber cap, and six patched red sails above it all.
   */
  function mill(tier: number): Part[] {
    const out: Part[] = [
      part(
        new THREE.CylinderGeometry(0.11, 0.19, 0.44, 8),
        'rock',
        [0, 0.22, 0],
      ),
      part(box(0.05, 0.03, 0.02), 'rockDark', [-0.05, 0.12, 0.165]),
      part(box(0.05, 0.03, 0.02), 'rockDark', [0.06, 0.25, 0.14]),
      part(box(0.04, 0.03, 0.02), 'rockDark', [-0.02, 0.35, 0.122]),
      part(box(0.07, 0.11, 0.02), 'wood', [0.03, 0.055, 0.185]),
      part(tuft(0.08, 1.5).scale(1, 1, 0.35), 'leaf', [-0.1, 0.2, 0.15]),
      part(tuft(0.07), 'moss', [0.16, 0.03, 0.1]),
      // The walkway and its rail
      part(tube(0.27, 0.022, 12), 'wood', [0, 0.455, 0]),
      part(ring(0.26, 0.007).rotateX(Math.PI / 2), 'roof', [0, 0.53, 0]),
      // The cabin, its arched window, the dome and the wide cap over it
      part(tube(0.15, 0.11), 'cream', [0, 0.52, 0]),
      part(box(0.05, 0.05, 0.02), 'glow', [0, 0.51, 0.145], true),
      part(disc(0.025), 'glow', [0, 0.535, 0.155], true),
      part(dome(0.165).scale(1, 0.8, 1), 'olive', [0, 0.575, 0]),
      part(tuft(0.06), 'moss', [-0.09, 0.66, 0.04]),
      part(
        new THREE.CylinderGeometry(0.15, 0.18, 0.018, 14),
        'wood',
        [0, 0.715, 0],
      ),
      part(tube(0.05, 0.05), 'cream', [0, 0.75, 0]),
      part(tuft(0.07), 'lime', [0.07, 0.74, -0.03]),
      part(rod(0.26), 'rockDark', [0, 0.86, 0]),
      part(box(0.02, 0.02, 0.09), 'rockDark', [0, 0.97, 0.03]),
      part(ball(0.03), 'rockDark', [0, 0.97, 0.075]),
    ]
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      out.push(
        part(rod(0.07), 'roof', [
          Math.sin(a) * 0.26,
          0.495,
          Math.cos(a) * 0.26,
        ]),
      )
    }
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4
      out.push(
        part(box(0.028, 0.5, 0.028).rotateX(-0.38).rotateY(a), 'wood', [
          Math.sin(a) * 0.28,
          0.23,
          Math.cos(a) * 0.28,
        ]),
      )
    }
    // Sails: narrow at the hub, wide at the tip, one of them a patch of another colour
    for (let i = 0; i < 6; i++)
      out.push(
        part(
          new THREE.CylinderGeometry(0.11, 0.014, 0.24, 4)
            .rotateY(Math.PI / 4)
            .scale(1, 1, 0.06)
            .translate(0, 0.15, 0)
            .rotateZ((i / 6) * Math.PI * 2 + 0.3),
          i === 4 ? 'tech' : 'roof',
          [0, 0.97, 0.075],
        ),
      )
    if (tier > 1)
      out.push(
        part(box(0.2, 0.012, 0.05), 'rock', [0.36, 0.455, 0]),
        part(disc(0.03), 'glow', [0, 0.3, 0.14], true),
      )
    return sized(out, tier)
  }

  /**
   * A scrap house: a timber room on the ground under a rust-red upper floor that overhangs it,
   * teal roofs, one round with a big solar panel and one flat with grass on it, two teal
   * chimneys, an orange awning, and a balcony with plank stairs down.
   */
  function stilt(tier: number): Part[] {
    const out: Part[] = [
      part(box(0.3, 0.2, 0.24), 'wood', [-0.04, 0.1, 0]),
      part(box(0.06, 0.12, 0.02), 'rockDark', [-0.1, 0.06, 0.122]),
      part(box(0.08, 0.06, 0.02), 'glow', [0.02, 0.11, 0.122], true),
      part(box(0.2, 0.012, 0.12).rotateX(0.4), 'tech', [-0.06, 0.185, 0.185]),
      // The upper floor, on its beam, with a row of lit windows and a porthole
      part(box(0.48, 0.02, 0.34), 'wood', [0, 0.21, 0]),
      part(box(0.46, 0.17, 0.32), 'roof', [0, 0.305, 0]),
      ...[-0.15, -0.04, 0.07].flatMap((x) => [
        part(box(0.085, 0.075, 0.014), 'wood', [x, 0.31, 0.158]),
        part(box(0.065, 0.055, 0.02), 'glow', [x, 0.31, 0.16], true),
      ]),
      part(ring(0.032, 0.009), 'cream', [0.17, 0.31, 0.162]),
      part(disc(0.032), 'water', [0.17, 0.31, 0.163]),
      // Roofs: the round one carries the solar panel, the flat one a patch of grass
      part(ball(0.2).scale(0.78, 0.45, 0.85), 'teal', [-0.1, 0.385, 0]),
      part(box(0.2, 0.05, 0.32), 'teal', [0.14, 0.41, 0]),
      part(tuft(0.11, 0.3), 'lime', [0.14, 0.44, 0.03]),
      part(tuft(0.06), 'leaf', [0.19, 0.45, -0.06]),
      part(box(0.28, 0.008, 0.24).rotateX(0.55), 'cream', [-0.1, 0.484, 0.06]),
      part(box(0.26, 0.012, 0.22).rotateX(0.55), 'panel', [-0.1, 0.49, 0.062]),
      part(tube(0.028, 0.2, 8), 'teal', [0.1, 0.53, -0.1]),
      part(tube(0.028, 0.16, 8), 'teal', [0.18, 0.51, -0.1]),
      part(tube(0.033, 0.02, 8), 'rockDark', [0.1, 0.63, -0.1]),
      part(tube(0.033, 0.02, 8), 'rockDark', [0.18, 0.59, -0.1]),
      // The balcony, its rail, a plant, a brace under it, and vines off the beam
      part(box(0.16, 0.02, 0.2), 'wood', [0.31, 0.21, 0.05]),
      part(box(0.012, 0.06, 0.2), 'wood', [0.385, 0.25, 0.05]),
      part(tuft(0.045, 1), 'leaf', [0.34, 0.26, -0.02]),
      part(box(0.014, 0.23, 0.014).rotateZ(-0.3), 'wood', [0.33, 0.11, 0.12]),
      part(box(0.02, 0.1, 0.012), 'moss', [-0.2, 0.17, 0.172]),
      part(box(0.02, 0.07, 0.012), 'lime', [0.21, 0.18, 0.172]),
      // A cactus in a pot and a crate by the wall
      part(tube(0.03, 0.04, 8), 'roof', [-0.27, 0.02, 0.12]),
      part(
        new THREE.CapsuleGeometry(0.018, 0.05, 3, 6),
        'leaf',
        [-0.27, 0.085, 0.12],
      ),
      part(box(0.08, 0.07, 0.07), 'path', [0.17, 0.035, 0.05]),
    ]
    for (let i = 0; i < 4; i++)
      out.push(
        part(box(0.1, 0.018, 0.05), 'wood', [
          0.31,
          0.17 - i * 0.05,
          0.18 + i * 0.05,
        ]),
      )
    return sized(out, tier)
  }

  /**
   * A tall olive tower like a bell, on a timber deck: a cream belly with orange windows, a wide
   * skirt scalloped with orange-lipped hoods, hooded windows up the tower and bent pipes on top.
   */
  function bell(tier: number): Part[] {
    const out: Part[] = [
      part(box(0.62, 0.03, 0.5), 'wood', [0, 0.115, 0]),
      part(box(0.62, 0.014, 0.014), 'wood', [0, 0.03, 0.24]),
      part(box(0.3, 0.014, 0.014).rotateZ(0.3), 'wood', [-0.14, 0.065, 0.24]),
      part(box(0.3, 0.014, 0.014).rotateZ(-0.3), 'wood', [0.14, 0.065, 0.24]),
      part(dome(0.21).rotateX(Math.PI).scale(1, 0.7, 1), 'cream', [0, 0.29, 0]),
      part(tube(0.212, 0.05, 14), 'cream', [0, 0.31, 0]),
      part(ring(0.214, 0.008).rotateX(Math.PI / 2), 'rockDark', [0, 0.287, 0]),
      part(box(0.08, 0.035, 0.02), 'tech', [-0.05, 0.25, 0.192], true),
      part(box(0.05, 0.035, 0.02), 'glow', [0.05, 0.25, 0.192], true),
      part(box(0.03, 0.06, 0.012), 'roof', [-0.13, 0.22, 0.15]),
      part(
        new THREE.CylinderGeometry(0.16, 0.33, 0.1, 14),
        'olive',
        [0, 0.385, 0],
      ),
      part(
        new THREE.CylinderGeometry(0.085, 0.15, 0.42, 12),
        'olive',
        [0, 0.645, 0],
      ),
      part(
        new THREE.CylinderGeometry(0.06, 0.085, 0.04, 12),
        'olive',
        [0, 0.875, 0],
      ),
      part(box(0.02, 0.16, 0.012), 'roof', [0.04, 0.62, 0.125]),
      // A ladder, a lamp and a clump of growth on the deck
      part(box(0.05, 0.14, 0.012), 'rock', [0.26, 0.2, 0.1]),
      part(rod(0.14), 'rockDark', [-0.26, 0.2, 0.2]),
      part(ball(0.025), 'tech', [-0.26, 0.28, 0.2], true),
      part(tuft(0.07), 'lime', [-0.22, 0.15, -0.16]),
    ]
    // Hoods scalloping the skirt's rim, each with an orange lip
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.2
      const at = (d: number, y: number): [number, number, number] => [
        Math.sin(a) * d,
        y,
        Math.cos(a) * d,
      ]
      out.push(
        part(ball(0.06).scale(1, 0.55, 0.8).rotateY(a), 'olive', at(0.3, 0.36)),
        part(
          ball(0.05).scale(1, 0.4, 0.8).rotateY(a),
          'tech',
          at(0.315, 0.338),
        ),
      )
    }
    // Hooded windows up the tower
    for (const a of [-0.75, 0.1, 0.95]) {
      const at = (d: number, y: number): [number, number, number] => [
        Math.sin(a) * d,
        y,
        Math.cos(a) * d,
      ]
      out.push(
        part(
          ball(0.045).scale(1, 0.9, 0.8).rotateY(a),
          'olive',
          at(0.125, 0.57),
        ),
        part(ring(0.03, 0.009).rotateY(a), 'tech', at(0.158, 0.565)),
        part(disc(0.028).rotateY(a), 'rockDark', at(0.16, 0.565)),
      )
    }
    for (const [x, z, h] of [
      [-0.04, 0.01, 0.14],
      [0.04, 0.02, 0.09],
      [0.01, -0.04, 0.19],
    ])
      out.push(
        part(tube(0.013, h, 6), 'rock', [x, 0.89 + h / 2, z]),
        part(box(0.05, 0.022, 0.022), 'rock', [x + 0.02, 0.89 + h, z]),
      )
    for (const x of [-0.28, 0, 0.28])
      for (const z of [-0.22, 0.22])
        out.push(part(box(0.03, 0.1, 0.03), 'wood', [x, 0.05, z]))
    for (let i = 0; i < 2; i++)
      out.push(
        part(box(0.14, 0.02, 0.05), 'wood', [
          -0.12,
          0.075 - i * 0.045,
          0.28 + i * 0.05,
        ]),
      )
    return sized(out, tier)
  }

  /**
   * A hangar under a shell like an armadillo's: arched plates of mismatched scrap, ribbed
   * between, stepping down to the back, with orange panes low on its side and an open timber
   * lattice out over its lit mouth.
   */
  function hangar(tier: number): Part[] {
    const arch = (r: number, len: number) =>
      new THREE.CylinderGeometry(r, r, len, 12, 1, false, 0, Math.PI)
        .rotateZ(Math.PI / 2)
        .scale(1, 0.8, 1)
    const out: Part[] = [
      part(box(0.62, 0.03, 0.42), 'rock', [0.04, 0.015, 0]),
      part(box(0.012, 0.14, 0.3), 'glow', [-0.262, 0.1, 0], true),
      part(tuft(0.08), 'moss', [0.0, 0.2, -0.06]),
      part(rod(0.14), 'rockDark', [0.2, 0.2, 0]),
      part(ball(0.02), 'water', [0.2, 0.28, 0], true),
      // The lattice: a sloping roof of planks out front
      part(box(0.2, 0.012, 0.38).rotateZ(0.3), 'wood', [-0.37, 0.17, 0]),
      part(box(0.014, 0.012, 0.38), 'wood', [-0.46, 0.02, 0]),
    ]
    const plates = [
      [-0.2, 0.2, 'wood'],
      [-0.09, 0.235, 'panel'],
      [0.02, 0.22, 'path'],
      [0.12, 0.19, 'teal'],
      [0.21, 0.15, 'wood'],
      [0.285, 0.11, 'panel'],
    ] as const
    for (const [x, r, key] of plates)
      out.push(
        part(arch(r, 0.13), key, [x, 0.03, 0]),
        part(arch(r + 0.008, 0.014), 'rockDark', [x - 0.065, 0.03, 0]),
      )
    for (const side of [-1, 1]) {
      const z = side * 0.18
      out.push(
        part(box(0.07, 0.07, 0.012), 'tech', [0.02, 0.07, side * 0.223], true),
        part(box(0.06, 0.06, 0.012), 'tech', [0.12, 0.065, side * 0.193], true),
        part(box(0.016, 0.2, 0.016), 'wood', [-0.29, 0.1, z]),
        part(box(0.016, 0.11, 0.016), 'wood', [-0.45, 0.055, z]),
        part(box(0.18, 0.014, 0.014), 'wood', [-0.37, 0.02, z]),
        part(box(0.2, 0.012, 0.012).rotateZ(0.5), 'wood', [-0.37, 0.075, z]),
        part(box(0.2, 0.012, 0.012).rotateZ(-0.3), 'wood', [-0.37, 0.07, z]),
      )
    }
    return sized(out, tier, 0.9)
  }

  /** A roof prism: ridge along x, `w` long, `h` high, `d` deep, standing on y = 0. */
  const gable = (w: number, h: number, d: number) => {
    const r = d / Math.sqrt(3)
    return new THREE.CylinderGeometry(r, r, w, 3)
      .rotateZ(Math.PI / 2)
      .rotateX(-Math.PI / 2)
      .scale(1, h / (1.5 * r), 1)
      .translate(0, h / 3, 0)
  }
  /** Book spines in a row, each its own colour and height: what says "library" from afar. */
  const spines = (x: number, y: number, z: number, n: number): Part[] =>
    Array.from({ length: n }, (_, k) => {
      const h = 0.05 + 0.012 * ((k * 7) % 3)
      return part(
        box(0.026, h, 0.02),
        (['roof', 'panel', 'gold', 'teal', 'tank', 'flower'] as const)[k % 6],
        [x + k * 0.03, y + h / 2, z],
      )
    })

  /**
   * A library: a book tower of two floors, the upper overhanging. Shelves of coloured spines
   * fill its windows, a round reading window glows upstairs, an open book hangs over the
   * door, and a little turret with a red cap stands on the slate roof. Books pile up outside.
   * From the third tier it keeps an outdoor shelf too.
   */
  function library(tier: number): Part[] {
    const out: Part[] = [
      part(box(0.52, 0.04, 0.42), 'rock', [0, 0.02, 0]),
      // The ground floor: door, lamp, and the shop window full of shelves
      part(box(0.4, 0.22, 0.3), 'cream', [0, 0.15, -0.02]),
      part(box(0.07, 0.14, 0.02), 'wood', [-0.12, 0.11, 0.132]),
      part(ball(0.018), 'glow', [-0.06, 0.2, 0.14], true),
      part(box(0.2, 0.17, 0.014), 'wood', [0.07, 0.155, 0.13]),
      part(box(0.18, 0.012, 0.03), 'path', [0.07, 0.08, 0.14]),
      part(box(0.18, 0.012, 0.03), 'path', [0.07, 0.155, 0.14]),
      ...spines(-0.005, 0.086, 0.142, 6),
      ...spines(-0.005, 0.161, 0.142, 6),
      // The upper floor on its beam, with the reading window and more shelves
      part(box(0.48, 0.02, 0.38), 'wood', [0, 0.27, 0]),
      part(box(0.46, 0.2, 0.36), 'wood', [0, 0.38, 0]),
      part(ring(0.06, 0.013), 'cream', [-0.11, 0.39, 0.182]),
      part(disc(0.058), 'glow', [-0.11, 0.39, 0.183], true),
      part(box(0.012, 0.11, 0.012), 'cream', [-0.11, 0.39, 0.19]),
      part(box(0.11, 0.012, 0.012), 'cream', [-0.11, 0.39, 0.19]),
      part(box(0.2, 0.1, 0.014), 'cream', [0.1, 0.39, 0.181]),
      ...spines(0.025, 0.35, 0.19, 6),
      // The slate roof, its ridge, and the turret with a vane
      part(gable(0.52, 0.17, 0.44), 'panel', [0, 0.48, 0]),
      part(box(0.54, 0.014, 0.02), 'rockDark', [0, 0.648, 0]),
      part(tube(0.065, 0.16, 8), 'cream', [0.14, 0.64, -0.06]),
      part(disc(0.025), 'glow', [0.14, 0.65, 0.008], true),
      part(
        new THREE.ConeGeometry(0.095, 0.15, 8),
        'roof',
        [0.14, 0.795, -0.06],
      ),
      part(rod(0.08), 'rockDark', [0.14, 0.9, -0.06]),
      part(ball(0.018), 'gold', [0.14, 0.945, -0.06]),
      // The open-book sign on its bracket over the door
      part(box(0.014, 0.014, 0.12), 'rockDark', [-0.12, 0.262, 0.24]),
      part(box(0.07, 0.05, 0.01).rotateY(0.45), 'cream', [-0.152, 0.225, 0.29]),
      part(
        box(0.07, 0.05, 0.01).rotateY(-0.45),
        'cream',
        [-0.088, 0.225, 0.29],
      ),
      part(box(0.012, 0.06, 0.02), 'roof', [-0.12, 0.225, 0.275]),
      // Books piled by the door, a ladder up the side, moss on the wall
      part(box(0.09, 0.02, 0.07), 'roof', [0.25, 0.05, 0.16]),
      part(box(0.08, 0.02, 0.065).rotateY(0.3), 'panel', [0.25, 0.07, 0.16]),
      part(box(0.075, 0.02, 0.06).rotateY(-0.2), 'gold', [0.25, 0.09, 0.16]),
      part(box(0.05, 0.3, 0.012).rotateZ(0.14), 'rock', [-0.255, 0.19, 0.06]),
      part(box(0.02, 0.12, 0.012), 'moss', [0.21, 0.3, 0.183]),
      part(tuft(0.06), 'moss', [-0.16, 0.6, 0.06]),
    ]
    if (tier >= 2)
      out.push(
        part(box(0.2, 0.18, 0.06), 'wood', [-0.34, 0.13, 0.12]),
        part(box(0.22, 0.014, 0.1).rotateX(0.3), 'roof', [-0.34, 0.235, 0.14]),
        ...spines(-0.415, 0.05, 0.152, 6),
        ...spines(-0.415, 0.13, 0.152, 6),
      )
    return sized(out, tier)
  }

  /**
   * A conservatory: a glasshouse on a low stone wall, ribbed in cream under a glass gable and
   * a small dome. What grows inside has outgrown it: leaves push out through an open roof
   * pane and the door, and pots and hanging baskets line the front. A rain butt stands at
   * the corner. From the third tier it has a cold frame beside it.
   */
  function conservatory(tier: number): Part[] {
    const slope = Math.atan2(0.16, 0.19)
    const out: Part[] = [
      part(box(0.58, 0.07, 0.42), 'rock', [0, 0.035, 0]),
      part(box(0.52, 0.2, 0.36), 'water', [0, 0.17, 0]),
      part(box(0.55, 0.022, 0.39), 'cream', [0, 0.275, 0]),
      part(gable(0.52, 0.16, 0.38), 'water', [0, 0.285, 0]),
      part(box(0.55, 0.018, 0.018), 'cream', [0, 0.447, 0]),
      // The dome on the ridge, and its finial
      part(dome(0.1), 'water', [0.1, 0.4, 0]),
      part(ring(0.1, 0.01).rotateX(Math.PI / 2), 'cream', [0.1, 0.405, 0]),
      part(ball(0.02), 'gold', [0.1, 0.515, 0]),
      // The door stands open on a wall of green
      part(box(0.11, 0.17, 0.02), 'cream', [0.13, 0.155, 0.184]),
      part(box(0.085, 0.15, 0.024), 'moss', [0.13, 0.15, 0.184]),
      part(tuft(0.05, 0.8), 'leaf', [0.14, 0.1, 0.21]),
      part(ball(0.018), 'flower', [0.11, 0.16, 0.2]),
      // An open roof pane, and the leaves that pushed it open
      part(box(0.13, 0.01, 0.13).rotateX(-0.5), 'cream', [-0.13, 0.43, 0.13]),
      part(
        ball(0.09).scale(1.5, 0.2, 0.6).rotateZ(0.6),
        'leaf',
        [-0.2, 0.47, 0.06],
      ),
      part(
        ball(0.09).scale(1.5, 0.2, 0.6).rotateZ(-0.5),
        'lime',
        [-0.06, 0.48, 0.07],
      ),
      part(
        ball(0.08).scale(0.5, 0.2, 1.5).rotateX(-0.7),
        'moss',
        [-0.13, 0.5, 0.0],
      ),
      part(ball(0.03), 'flower', [-0.13, 0.47, 0.08]),
      // A rain butt fed from the gutter
      part(tube(0.05, 0.14, 10), 'tank', [0.33, 0.07, 0.12]),
      part(
        ring(0.052, 0.008).rotateX(Math.PI / 2),
        'rockDark',
        [0.33, 0.1, 0.12],
      ),
      part(box(0.014, 0.16, 0.014), 'rock', [0.3, 0.21, 0.12]),
    ]
    // Ribs: up the walls and over the roof, front and back
    for (let k = 0; k < 5; k++) {
      const x = -0.26 + k * 0.13
      out.push(
        part(box(0.016, 0.2, 0.016), 'cream', [x, 0.17, 0.182]),
        part(box(0.014, 0.014, 0.25).rotateX(slope), 'cream', [x, 0.37, 0.097]),
        part(box(0.014, 0.014, 0.25).rotateX(-slope), 'cream', [
          x,
          0.37,
          -0.097,
        ]),
      )
    }
    for (const z of [-0.09, 0.09])
      out.push(part(box(0.016, 0.2, 0.016), 'cream', [0.262, 0.17, z]))
    // Pots along the front, and a basket hung at each corner
    for (let k = 0; k < 4; k++) {
      const x = -0.24 + k * 0.085
      out.push(
        part(tube(0.026, 0.04, 8), 'roof', [x, 0.02, 0.25]),
        part(tuft(0.035, 0.9), k % 2 ? 'leaf' : 'lime', [x, 0.07, 0.25]),
        ...(k % 2 ? [] : [part(ball(0.016), 'flower', [x, 0.105, 0.25])]),
      )
    }
    for (const x of [-0.27, 0.27])
      out.push(
        part(rod(0.06), 'rockDark', [x, 0.25, 0.2]),
        part(ball(0.035, 0.8), 'leaf', [x, 0.21, 0.2]),
        part(ball(0.014), 'flower', [x + 0.02, 0.23, 0.215]),
      )
    if (tier >= 2)
      out.push(
        part(box(0.2, 0.06, 0.16), 'wood', [-0.42, 0.03, 0.08]),
        part(box(0.2, 0.012, 0.17).rotateX(0.3), 'water', [-0.42, 0.09, 0.08]),
        part(
          box(0.016, 0.012, 0.17).rotateX(0.3),
          'cream',
          [-0.42, 0.097, 0.08],
        ),
        part(tuft(0.04, 0.7), 'lime', [-0.38, 0.11, 0.01]),
        part(tuft(0.035, 0.7), 'leaf', [-0.46, 0.105, 0.0]),
      )
    return sized(out, tier)
  }

  /**
   * An observatory: a cream workshop with a roller door under a lilac tin roof, a teal room
   * on top carrying a dome, and a blue telescope banded in gold poking out of it. A wind
   * turbine turns on a lattice tower beside it, stairs climb the side, and signs, drums and
   * a tyre crowd the deck. From the third tier it has a dish on the roof.
   */
  function observatory(tier: number): Part[] {
    const aim = -0.85
    const [ax, ay] = [Math.sin(-aim), Math.cos(aim)]
    const scope: [number, number, number] = [0.04, 0.6, -0.02]
    const along = (d: number): [number, number, number] => [
      scope[0] + ax * d,
      scope[1] + ay * d,
      scope[2],
    ]
    const hub: [number, number, number] = [0.3, 0.6, -0.06]
    const out: Part[] = [
      part(box(0.66, 0.03, 0.48), 'wood', [0.02, 0.015, 0]),
      // The workshop: roller door, lit slot over it, a window, the tin roof
      part(box(0.36, 0.22, 0.3), 'cream', [-0.08, 0.14, -0.02]),
      part(box(0.15, 0.14, 0.02), 'rock', [-0.15, 0.1, 0.132]),
      ...[0.06, 0.1, 0.14].map((y) =>
        part(box(0.15, 0.008, 0.024), 'rockDark', [-0.15, y, 0.132]),
      ),
      part(box(0.15, 0.025, 0.02), 'tech', [-0.15, 0.2, 0.132], true),
      part(box(0.08, 0.07, 0.02), 'glow', [0.03, 0.15, 0.132], true),
      part(box(0.44, 0.016, 0.38).rotateZ(0.1), 'tank', [-0.08, 0.265, -0.02]),
      // The room on top, the drum and dome, and the slit the telescope looks through
      part(box(0.24, 0.13, 0.22), 'teal', [-0.06, 0.34, -0.04]),
      part(disc(0.03), 'glow', [-0.12, 0.35, 0.072], true),
      part(ring(0.032, 0.008), 'cream', [-0.12, 0.35, 0.071]),
      part(tube(0.125, 0.04, 12), 'rock', [-0.06, 0.425, -0.04]),
      part(dome(0.12), 'cream', [-0.06, 0.445, -0.04]),
      part(box(0.2, 0.12, 0.06).rotateZ(aim), 'rockDark', [-0.01, 0.5, -0.04]),
      part(tube(0.034, 0.3).rotateZ(aim), 'panel', scope),
      part(tube(0.042, 0.03).rotateZ(aim), 'gold', along(0.15)),
      part(tube(0.04, 0.025).rotateZ(aim), 'gold', along(0.02)),
      part(tube(0.036, 0.012).rotateZ(aim), 'glow', along(0.168), true),
      // The turbine: lattice tower, nacelle, three blades
      ...[-1, 1].flatMap((s) => [
        part(box(0.016, 0.58, 0.016).rotateZ(s * 0.09), 'rock', [
          0.3 - s * 0.03,
          0.3,
          -0.1,
        ]),
        part(box(0.016, 0.58, 0.016).rotateX(s * 0.09), 'rock', [
          0.3,
          0.3,
          -0.1 + s * 0.03,
        ]),
      ]),
      ...[0.15, 0.3, 0.45].map((y) =>
        part(box(0.1 - y * 0.12, 0.01, 0.1 - y * 0.12), 'rockDark', [
          0.3,
          y,
          -0.1,
        ]),
      ),
      part(capsule(0.03, 0.07).rotateY(Math.PI / 2), 'roof', [0.3, 0.6, -0.1]),
      part(ball(0.022), 'cream', hub),
      ...[0, 2.09, 4.19].map((a) =>
        part(
          box(0.026, 0.17, 0.008)
            .translate(0, 0.085, 0)
            .rotateZ(a + 0.4),
          'cream',
          hub,
        ),
      ),
      // Signs on a post, drums, a tyre, an aerial
      part(rod(0.3), 'rockDark', [0.2, 0.18, 0.18]),
      part(box(0.1, 0.04, 0.012), 'flower', [0.21, 0.3, 0.182]),
      part(box(0.08, 0.04, 0.012), 'gold', [0.19, 0.24, 0.182]),
      part(box(0.09, 0.035, 0.012), 'water', [0.215, 0.185, 0.182]),
      part(tube(0.04, 0.1, 10), 'tank', [0.14, 0.08, 0.14]),
      part(tube(0.04, 0.1, 10), 'roof', [0.07, 0.08, 0.19]),
      part(
        new THREE.TorusGeometry(0.04, 0.02, 6, 12).rotateX(Math.PI / 2),
        'rockDark',
        [-0.02, 0.05, 0.2],
      ),
      part(rod(0.2), 'rockDark', [-0.2, 0.37, -0.12]),
      part(ball(0.018), 'tech', [-0.2, 0.48, -0.12], true),
    ]
    // Stairs up the left side to the tin roof
    for (let i = 0; i < 5; i++)
      out.push(
        part(box(0.08, 0.014, 0.06), 'rock', [
          -0.31,
          0.05 + i * 0.045,
          0.14 - i * 0.06,
        ]),
      )
    out.push(
      part(
        box(0.01, 0.01, 0.34).rotateX(0.64),
        'rockDark',
        [-0.35, 0.21, 0.02],
      ),
    )
    if (tier >= 2)
      out.push(
        part(rod(0.1), 'rockDark', [-0.22, 0.32, 0.1]),
        part(tube(0.055, 0.012, 12).rotateX(0.9), 'cream', [-0.22, 0.38, 0.1]),
        part(ball(0.012), 'tech', [-0.22, 0.4, 0.125], true),
      )
    return sized(out, tier)
  }

  /**
   * A noodle kiosk: a rounded olive cabinet with a lit fish tank in its front, a pale counter
   * with stools, and a teal awning on two posts. Over it a signboard in neon carries a great
   * pink fish. A green-screened machine and a round robot cook work the counter, lanterns
   * and a string of bulbs hang from the awning, gas bottles stand at the side. From the
   * third tier a lantern post and a second sign stand out front.
   */
  function kiosk(tier: number): Part[] {
    const out: Part[] = [
      part(box(0.56, 0.02, 0.44), 'rock', [0, 0.01, 0.02]),
      // The cabinet and the fish tank in its front, fish and all
      part(box(0.44, 0.15, 0.28), 'olive', [0, 0.095, -0.02]),
      part(box(0.3, 0.09, 0.014), 'rockDark', [0.04, 0.095, 0.122]),
      part(box(0.27, 0.07, 0.014), 'water', [0.04, 0.095, 0.127], true),
      part(capsule(0.012, 0.03), 'tech', [-0.02, 0.105, 0.137]),
      part(capsule(0.012, 0.03), 'cream', [0.08, 0.085, 0.137]),
      part(box(0.07, 0.05, 0.03), 'rockDark', [-0.17, 0.08, 0.125]),
      // The counter, bowls on it, and three stools
      part(box(0.52, 0.024, 0.4), 'cream', [0, 0.182, 0.02]),
      part(tube(0.03, 0.02, 10), 'roof', [0.1, 0.205, 0.14]),
      part(tube(0.026, 0.02, 10), 'panel', [-0.02, 0.205, 0.16]),
      ...[-0.16, 0, 0.16].flatMap((x) => [
        part(rod(0.1), 'rockDark', [x, 0.06, 0.29]),
        part(tube(0.036, 0.018, 10), 'roof', [x, 0.12, 0.29]),
      ]),
      // The machine with its green screens, and the robot cook on its arm
      part(box(0.12, 0.17, 0.1), 'rock', [-0.17, 0.28, 0.0]),
      part(box(0.085, 0.045, 0.012), 'lime', [-0.17, 0.32, 0.054], true),
      part(box(0.085, 0.045, 0.012), 'lime', [-0.17, 0.25, 0.054], true),
      part(rod(0.14), 'rockDark', [0.04, 0.4, 0.03]),
      part(ball(0.045), 'cream', [0.04, 0.31, 0.03]),
      part(ring(0.046, 0.008).rotateX(Math.PI / 2), 'tech', [0.04, 0.31, 0.03]),
      part(disc(0.014), 'glow', [0.04, 0.315, 0.076], true),
      // Posts, the awning with its ribs, the signboard and the fish on it
      part(box(0.03, 0.34, 0.03), 'rockDark', [-0.23, 0.36, -0.14]),
      part(box(0.03, 0.34, 0.03), 'rockDark', [0.23, 0.36, -0.14]),
      part(box(0.6, 0.014, 0.28).rotateX(0.32), 'teal', [0, 0.5, -0.06]),
      // The awning is patched with a rusty sheet and has moss in its fold
      part(
        box(0.16, 0.016, 0.12).rotateX(0.32).rotateY(0.15),
        'roof',
        [-0.19, 0.488, 0],
      ),
      part(tuft(0.07, 0.35), 'moss', [0.2, 0.522, -0.1]),
      ...[-0.2, 0, 0.2].map((x) =>
        part(box(0.012, 0.01, 0.28).rotateX(0.32), 'cream', [x, 0.51, -0.06]),
      ),
      part(box(0.42, 0.13, 0.03), 'olive', [-0.02, 0.63, -0.14]),
      part(
        box(0.03, 0.09, 0.012).rotateZ(0.4),
        'flower',
        [-0.17, 0.63, -0.12],
        true,
      ),
      part(
        box(0.03, 0.09, 0.012).rotateZ(-0.3),
        'flower',
        [-0.11, 0.63, -0.12],
        true,
      ),
      part(box(0.07, 0.025, 0.012), 'flower', [-0.04, 0.65, -0.12], true),
      part(box(0.025, 0.07, 0.012), 'flower', [-0.04, 0.62, -0.12], true),
      part(capsule(0.05, 0.14), 'flower', [0.12, 0.72, -0.14]),
      part(capsule(0.035, 0.1), 'panel', [0.12, 0.7, -0.13]),
      part(
        new THREE.ConeGeometry(0.055, 0.09, 4)
          .rotateZ(-Math.PI / 2)
          .scale(1, 1, 0.3),
        'flower',
        [0.0, 0.72, -0.14],
      ),
      part(ball(0.012), 'rockDark', [0.2, 0.735, -0.1]),
      // Gas bottles and a crate at the side
      part(
        new THREE.CapsuleGeometry(0.03, 0.08, 4, 8),
        'roof',
        [0.3, 0.08, -0.06],
      ),
      part(
        new THREE.CapsuleGeometry(0.03, 0.06, 4, 8),
        'panel',
        [0.3, 0.07, 0.02],
      ),
      part(box(0.08, 0.07, 0.08), 'path', [-0.31, 0.045, -0.04]),
    ]
    // Hung from the awning's front edge: two red lanterns and a string of bulbs
    for (const x of [-0.24, 0.24])
      out.push(
        part(rod(0.05), 'rockDark', [x, 0.425, 0.075]),
        part(ball(0.03, 1.2), 'roof', [x, 0.38, 0.075], true),
      )
    for (let k = 0; k < 5; k++)
      out.push(part(ball(0.012), 'gold', [-0.14 + k * 0.07, 0.44, 0.08], true))
    if (tier >= 2)
      out.push(
        part(rod(0.3), 'rockDark', [0.33, 0.15, 0.24]),
        part(ball(0.03), 'glow', [0.33, 0.32, 0.24], true),
        part(box(0.1, 0.14, 0.012).rotateY(-0.4), 'cream', [-0.34, 0.09, 0.26]),
        part(
          box(0.07, 0.03, 0.014).rotateY(-0.4),
          'flower',
          [-0.337, 0.12, 0.264],
          true,
        ),
      )
    return sized(out, tier)
  }

  /**
   * The building of the last Stage, whatever the building style: a fishing hut on a plank
   * deck on stilts, standing over the harbour pond. Weathered red boards under a patched tin
   * roof, a net thrown over it, buoys on the rail, a lantern by the door and steps down to
   * the boardwalk. It grows with the Item tier: a stove pipe, then a net rack and a string
   * of lights, then a lean-to shed.
   */
  function dockhouse(tier: number): Part[] {
    const all = (geos: THREE.BufferGeometry[]) => mergeGeometries(geos)!
    const at = (geo: THREE.BufferGeometry, x: number, y: number, z: number) =>
      geo.translate(x, y, z)
    const out: Part[] = [
      // The deck, the seams between its planks, and the stilts down into the water
      part(box(0.52, 0.018, 0.42), 'wood', [0, 0.1, 0]),
      part(
        all(
          [-0.12, 0.0, 0.12].map((z) =>
            at(box(0.52, 0.004, 0.008), 0, 0.111, z),
          ),
        ),
        'rockDark',
        [0, 0, 0],
      ),
      part(
        all(
          [-0.23, 0, 0.23].flatMap((x) =>
            [-0.18, 0.18].map((z) => at(box(0.03, 0.2, 0.03), x, 0, z)),
          ),
        ),
        'rockDark',
        [0, 0, 0],
      ),
      part(
        all(
          [
            [-0.23, 0.18],
            [0.23, 0.18],
            [0, -0.18],
          ].map(([x, z]) =>
            at(new THREE.IcosahedronGeometry(0.03, 0), x, 0.02, z),
          ),
        ),
        'moss',
        [0, 0, 0],
      ),
      // The hut: red boards gone pale, a board at each corner, a door and a lit porthole
      part(box(0.3, 0.19, 0.24), 'roof', [-0.08, 0.205, -0.06]),
      part(
        all(
          [-0.235, 0.075].flatMap((x) =>
            [-0.185, 0.065].map((z) => at(box(0.02, 0.2, 0.02), x, 0.21, z)),
          ),
        ),
        'wood',
        [0, 0, 0],
      ),
      part(box(0.07, 0.13, 0.012), 'cream', [-0.14, 0.175, 0.064]),
      part(ring(0.03, 0.009), 'rockDark', [-0.01, 0.23, 0.064]),
      part(disc(0.03), 'glow', [-0.01, 0.23, 0.066], true),
      // The tin roof, leaning to the front and out over the porch, patched, a net over it
      part(box(0.42, 0.016, 0.38).rotateX(0.22), 'panel', [-0.08, 0.33, -0.02]),
      part(box(0.13, 0.018, 0.15).rotateX(0.22), 'roof', [0.03, 0.335, 0.02]),
      part(box(0.1, 0.008, 0.16).rotateX(0.22), 'path', [-0.22, 0.343, -0.06]),
      part(
        all(
          [-0.27, 0.11].map((x) => at(box(0.018, 0.19, 0.018), x, 0.195, 0.14)),
        ),
        'wood',
        [0, 0, 0],
      ),
      // A box lantern by the door, a coil of rope, a crate, and buoys hung on the rail
      part(box(0.04, 0.045, 0.04), 'glow', [0.11, 0.245, 0.155], true),
      part(box(0.055, 0.012, 0.055), 'rockDark', [0.11, 0.275, 0.155]),
      part(ring(0.03, 0.012).rotateX(Math.PI / 2), 'cream', [0.2, 0.118, 0.14]),
      part(box(0.07, 0.06, 0.07), 'path', [0.03, 0.14, 0.15]),
      part(
        all([-0.05, -0.15].map((z) => at(ball(0.026, 1.3), 0.272, 0.085, z))),
        'roof',
        [0, 0, 0],
      ),
      // Steps down from the deck's front left corner to the boardwalk
      part(
        all(
          [0, 1, 2].map((k) =>
            at(
              box(0.07, 0.014, 0.13),
              -0.295 - 0.07 * k,
              0.085 - 0.022 * k,
              0.13,
            ),
          ),
        ),
        'wood',
        [0, 0, 0],
      ),
      // A rod left leaning out over the water, its line down
      part(
        box(0.006, 0.34, 0.006).rotateZ(-0.9),
        'rockDark',
        [0.33, 0.2, 0.17],
      ),
      part(box(0.003, 0.18, 0.003), 'cream', [0.46, 0.21, 0.17]),
    ]
    out.push(
      // Seams between the wall boards, the corrugations of the tin, and braces under the deck
      part(
        all([
          ...[0.15, 0.2, 0.25].map((y) =>
            at(box(0.3, 0.004, 0.004), -0.08, y, 0.062),
          ),
          ...[-3, -2, -1, 0, 1, 2, 3].map((k) =>
            at(
              box(0.008, 0.006, 0.38).rotateX(0.22),
              -0.08 + k * 0.06,
              0.341,
              -0.02,
            ),
          ),
          at(box(0.5, 0.012, 0.012).rotateZ(0.3), 0, 0.03, 0.18),
          at(box(0.5, 0.012, 0.012).rotateZ(-0.3), 0, 0.03, -0.18),
          // A tyre hung on the front as a fender
          at(ring(0.03, 0.012), 0.19, 0.095, 0.222),
        ]),
        'rockDark',
        [0, 0, 0],
      ),
      // A rail along the front right of the deck, and a ladder down into the water
      part(
        all([
          at(box(0.014, 0.075, 0.014), 0.12, 0.146, 0.2),
          at(box(0.014, 0.075, 0.014), 0.25, 0.146, 0.2),
          at(box(0.144, 0.012, 0.012), 0.185, 0.185, 0.2),
          at(box(0.008, 0.17, 0.008), 0.268, 0.03, 0.06),
          at(box(0.008, 0.17, 0.008), 0.268, 0.03, 0.12),
          ...[-0.02, 0.025, 0.07].map((y) =>
            at(box(0.008, 0.006, 0.06), 0.268, y, 0.09),
          ),
        ]),
        'wood',
        [0, 0, 0],
      ),
      // A life ring on the side wall, and a barrel by the steps with moss on its lid
      part(
        ring(0.028, 0.011).rotateY(Math.PI / 2),
        'roof',
        [0.076, 0.21, -0.06],
      ),
      part(tube(0.03, 0.07, 8), 'roof', [-0.215, 0.145, 0.17]),
      // Fish hung to dry on a line under the eaves
      part(box(0.38, 0.004, 0.004), 'cream', [-0.08, 0.262, 0.14]),
      part(
        all(
          [-0.2, -0.12, -0.04].map((x) =>
            at(box(0.014, 0.036, 0.006), x, 0.242, 0.14),
          ),
        ),
        'tech',
        [0, 0, 0],
      ),
      // A folding chair, and a plant in a tin
      part(
        all([
          at(box(0.04, 0.006, 0.04), -0.05, 0.14, 0.165),
          at(box(0.04, 0.05, 0.006), -0.05, 0.165, 0.146),
          at(box(0.006, 0.03, 0.006), -0.066, 0.124, 0.18),
          at(box(0.006, 0.03, 0.006), -0.034, 0.124, 0.18),
        ]),
        'panel',
        [0, 0, 0],
      ),
      part(tube(0.016, 0.026, 8), 'tech', [0.145, 0.122, 0.175]),
      part(tuft(0.028, 1), 'leaf', [0.145, 0.155, 0.175]),
      // Moss on the roof's high corner and on the barrel, a vine down the front wall
      part(
        all([
          at(
            new THREE.IcosahedronGeometry(0.04, 0).scale(1, 0.5, 1),
            0.08,
            0.385,
            -0.16,
          ),
          at(
            new THREE.IcosahedronGeometry(0.022, 0).scale(1, 0.5, 1),
            -0.215,
            0.185,
            0.17,
          ),
          at(new THREE.IcosahedronGeometry(0.02, 0), 0.05, 0.2, 0.07),
        ]),
        'lime',
        [0, 0, 0],
      ),
      part(box(0.018, 0.12, 0.01), 'moss', [0.05, 0.25, 0.066]),
    )
    if (tier >= 1)
      out.push(
        part(tube(0.02, 0.12, 8), 'rockDark', [-0.19, 0.4, -0.13]),
        part(tube(0.03, 0.015, 8), 'rock', [-0.19, 0.465, -0.13]),
      )
    if (tier >= 2)
      out.push(
        // A net hung to dry between two poles, and a string of lights along the eaves
        part(
          all(
            [-0.19, -0.02].map((z) =>
              at(box(0.012, 0.2, 0.012), 0.24, 0.21, z),
            ),
          ),
          'wood',
          [0, 0, 0],
        ),
        part(box(0.006, 0.12, 0.16), 'cream', [0.24, 0.24, -0.105]),
        part(
          all(
            [-0.24, -0.15, -0.06, 0.03].map((x) =>
              at(box(0.016, 0.016, 0.016), x, 0.268, 0.165),
            ),
          ),
          'glow',
          [0, 0, 0],
          true,
        ),
      )
    if (tier >= 3)
      out.push(
        // A lean-to shed in faded green, under its own bit of tin
        part(box(0.12, 0.14, 0.15), 'teal', [0.14, 0.18, -0.1]),
        part(
          box(0.15, 0.014, 0.19).rotateZ(-0.2),
          'rockDark',
          [0.14, 0.262, -0.1],
        ),
      )
    return sized(out, tier)
  }
  /**
   * Weathers a building, so nothing on it is one flat colour. Every piece is shaded darker
   * toward the ground and a little unevenly; moss creeps over what people made, most near the
   * ground and on tops; rust blooms on metal and paint. It also grows moss tufts on the biggest
   * tops, hangs vines down the walls and bolts on a couple of rusty patch plates. `seed` picks
   * where, the same at every Item tier, so a building keeps its stains as it grows.
   */
  function weather(design: Part[], seed: number) {
    const size = new THREE.Vector3()
    const mid = new THREE.Vector3()
    const boxOf = (geo: THREE.BufferGeometry) => {
      geo.computeBoundingBox()
      return geo.boundingBox!
    }
    const made = design.filter(
      ({ geometry: { userData: u } }) =>
        u.key && !u.glow && !LIVING.has(u.key) && u.key !== 'water',
    )
    // A box that has not been turned: every corner sits on a corner of its bounds
    const plain = (geo: THREE.BufferGeometry) => {
      const { min, max } = boxOf(geo)
      const at = geo.attributes.position
      const on = (v: number, a: number, b: number) =>
        Math.abs(v - a) < 1e-4 || Math.abs(v - b) < 1e-4
      if (at.count > 36) return false
      for (let v = 0; v < at.count; v++)
        if (
          !on(at.getX(v), min.x, max.x) ||
          !on(at.getY(v), min.y, max.y) ||
          !on(at.getZ(v), min.z, max.z)
        )
          return false
      return true
    }
    const r = (slot: number) => rand(seed + 7, slot)
    const green: THREE.BufferGeometry[] = []
    const plates: THREE.BufferGeometry[] = []
    const area = (geo: THREE.BufferGeometry, front: boolean) => {
      boxOf(geo).getSize(size)
      return size.x * (front ? size.y : size.z)
    }
    // Moss on the four broadest tops, and a vine down the front of the plain ones
    ;[...made]
      .sort((a, b) => area(b.geometry, false) - area(a.geometry, false))
      .slice(0, 4)
      .forEach(({ geometry: geo }, k) => {
        const box = boxOf(geo)
        box.getSize(size)
        box.getCenter(mid)
        const flat = plain(geo)
        if (geo.type === 'BoxGeometry' && !flat) return
        const tuft = Math.min(
          0.06,
          Math.max(0.022, 0.22 * Math.min(size.x, size.z)),
        )
        green.push(
          new THREE.IcosahedronGeometry(tuft, 0)
            .scale(1.3, 0.45, 1)
            .translate(
              mid.x + (flat ? (r(k) - 0.5) * 0.6 * size.x : 0),
              box.max.y,
              mid.z + (flat ? (r(k + 10) - 0.5) * 0.6 * size.z : 0),
            ),
        )
        if (flat && size.y > 0.08) {
          const long = size.y * (0.35 + 0.4 * r(k + 20))
          const vx = mid.x + (r(k + 30) - 0.5) * 0.8 * size.x
          green.push(
            new THREE.BoxGeometry(0.016, long, 0.008)
              .toNonIndexed()
              .translate(vx, box.max.y - long / 2, box.max.z + 0.004),
            new THREE.IcosahedronGeometry(0.016, 0).translate(
              vx,
              box.max.y - long,
              box.max.z + 0.008,
            ),
          )
        }
      })
    // Rusty plates patched onto the two biggest plain fronts
    made
      .filter(({ geometry: geo }) => plain(geo) && geo.userData.key !== 'roof')
      .sort((a, b) => area(b.geometry, true) - area(a.geometry, true))
      .slice(0, 2)
      .forEach(({ geometry: geo }, k) => {
        const box = boxOf(geo)
        box.getSize(size)
        box.getCenter(mid)
        if (size.x < 0.1 || size.y < 0.08) return
        plates.push(
          new THREE.BoxGeometry(size.x * 0.28, size.y * 0.32, 0.006).translate(
            mid.x + (r(k + 40) - 0.5) * 0.55 * size.x,
            mid.y + (r(k + 50) - 0.3) * 0.4 * size.y,
            box.max.z + 0.003,
          ),
        )
      })
    // What people bolted on to keep it standing: boards, a prop, a pipe, loose cables.
    // Only on a real body: a plain box that is deep and tall, not a slab, sail or sign
    const volume = (geo: THREE.BufferGeometry) => {
      boxOf(geo).getSize(size)
      return size.y > 0.4 * size.x && size.z > 0.4 * size.x
        ? size.x * size.y * size.z
        : 0
    }
    const body = made
      .filter(({ geometry: geo }) => plain(geo) && volume(geo) > 0)
      .sort((a, b) => volume(b.geometry) - volume(a.geometry))[0]
    const timber: THREE.BufferGeometry[] = []
    const iron: THREE.BufferGeometry[] = []
    if (body) {
      const wall = boxOf(body.geometry)
      wall.getSize(size)
      wall.getCenter(mid)
      for (const k of [0, 1])
        timber.push(
          new THREE.BoxGeometry(size.x * (0.5 + 0.25 * r(60 + k)), 0.022, 0.01)
            .rotateZ((r(62 + k) - 0.5) * 0.5)
            .translate(
              mid.x + (r(64 + k) - 0.5) * 0.3 * size.x,
              wall.min.y + size.y * (0.3 + 0.2 * k),
              wall.max.z + 0.014,
            ),
        )
      const lean = 0.3
      const long = size.y * 0.8
      timber.push(
        new THREE.BoxGeometry(0.02, long, 0.02)
          .rotateZ(lean)
          .translate(
            wall.max.x + (Math.sin(lean) * long) / 2,
            wall.min.y + (Math.cos(lean) * long) / 2,
            mid.z + (r(66) - 0.5) * 0.4 * size.z,
          ),
      )
      const pz = wall.max.z - 0.03 - 0.2 * r(67) * size.z
      iron.push(
        new THREE.CylinderGeometry(0.012, 0.012, size.y + 0.03, 6).translate(
          wall.min.x - 0.012,
          wall.min.y + (size.y + 0.03) / 2,
          pz,
        ),
        new THREE.CylinderGeometry(0.012, 0.012, 0.06, 6)
          .rotateZ(Math.PI / 2)
          .translate(wall.min.x + 0.018, wall.max.y + 0.03, pz),
      )
      for (const k of [0, 1]) {
        const hang = size.y * (0.2 + 0.25 * r(70 + k))
        iron.push(
          new THREE.BoxGeometry(0.007, hang, 0.007).translate(
            wall.min.x + size.x * (0.2 + 0.5 * k + 0.1 * r(73 + k)),
            wall.max.y - hang / 2,
            wall.max.z + 0.008,
          ),
        )
      }
    }
    if (timber.length)
      design.push(part(mergeGeometries(timber)!, 'wood', [0, 0, 0]))
    if (iron.length)
      design.push(part(mergeGeometries(iron)!, 'rockDark', [0, 0, 0]))
    if (green.length)
      design.push(part(mergeGeometries(green)!, 'moss', [0, 0, 0]))
    if (plates.length)
      design.push(part(mergeGeometries(plates)!, 'roof', [0, 0, 0]))

    // Then the colour, corner by corner
    const all = new THREE.Box3()
    for (const { geometry } of design) all.union(boxOf(geometry))
    const tall = Math.max(1e-3, all.max.y - all.min.y)
    const rust = palette.tech.clone().lerp(palette.roof, 0.4)
    // Each piece leans a little toward its own warm colour, like paint from different tins
    const tins = [palette.gold, palette.tech, palette.flower, palette.cream]
    const step = (a: number, b: number, v: number) => {
      const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
      return t * t * (3 - 2 * t)
    }
    // Smooth blotches, so a stain spreads across a wall instead of speckling it
    const blotch = (x: number, y: number, z: number, f: number, s: number) =>
      0.5 +
      0.3 * Math.sin(x * f + s) * Math.sin(y * f * 1.3 + s * 2.1) +
      0.2 * Math.sin(z * f * 0.9 + s * 0.7 + x * f * 0.5)
    const c = new THREE.Color()
    design.forEach((p, i) => {
      const { key, glow } = p.geometry.userData as {
        key?: keyof Palette
        glow?: boolean
      }
      if (!key || glow || key === 'water') return
      const geo = p.geometry
      const at = geo.attributes.position
      const normal = geo.attributes.normal
      const colours = new Float32Array(at.count * 3)
      const living = LIVING.has(key)
      const shade = 0.97 + 0.1 * rand(seed, i)
      const tin = tins[Math.floor(4 * rand(seed + 31, i))]
      const lean = 0.06 + 0.12 * rand(seed + 32, i)
      for (let v = 0; v < at.count; v++) {
        const [x, y, z] = [at.getX(v), at.getY(v), at.getZ(v)]
        const up = normal ? Math.max(0, normal.getY(v)) : 0
        const low = 1 - (y - all.min.y) / tall
        c.copy(palette[key])
        if (!living) c.lerp(tin, lean)
        c.multiplyScalar(shade * (1 - 0.16 * low * low))
        if (!living) {
          // Tops bleach a little in the sun
          c.lerp(palette.cream, 0.1 * up)
          if (METAL.has(key))
            c.lerp(
              rust,
              0.3 * step(0.5, 0.8, blotch(x, y, z, 17, seed) + 0.2 * low),
            )
          c.lerp(
            palette.moss,
            0.5 *
              step(
                0.56,
                0.82,
                0.6 * blotch(x, y, z, 13, seed * 1.7 + 3) +
                  0.3 * low +
                  0.2 * up,
              ),
          )
        }
        c.toArray(colours, v * 3)
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colours, 3))
      p.material = living ? worn : METAL.has(key) ? rusted : aged
    })
  }

  /** The dock house at each Item tier, a little smaller than the others so the water shows. */
  const dock = Array.from({ length: ITEM_TIERS }, (_, tier) => dockhouse(tier))
  for (const design of dock) {
    weather(design, 23)
    for (const { geometry } of design) geometry.scale(3.2, 3.2, 3.2)
  }

  /** Item objects by building style, Item tier and design. */
  const buildings = Object.fromEntries(
    (['nature', 'tech'] as const).map((style) => [
      style,
      Array.from({ length: ITEM_TIERS }, (_, tier) =>
        kinds(style).map((kind) => kind(tier)),
      ),
    ]),
  ) as Record<BuildingStyle, Part[][][]>
  // Buildings are drawn big: one or two per islet, each a landmark
  for (const [k, tiers] of Object.values(buildings).entries())
    for (const designs of tiers)
      designs.forEach((design, d) => {
        design.push(...overgrow(design))
        weather(design, k * 10 + d + 1)
        for (const { geometry } of design) geometry.scale(3.8, 3.8, 3.8)
      })

  /**
   * What every building shares, whatever its style: a leafy clump at its foot on one side, and
   * on the other a slab of old concrete leaning on the wall by a rusty drum.
   */
  function overgrow(design: Part[]): Part[] {
    const bounds = new THREE.Box3()
    for (const { geometry } of design) {
      geometry.computeBoundingBox()
      bounds.union(geometry.boundingBox!)
    }
    const size = bounds.getSize(new THREE.Vector3())
    const w = Math.max(size.x, size.z)
    return [
      // The clump, and a tuft of the same green on the rubble, as one piece
      part(
        mergeGeometries([
          // Young lotus by the wall: three round leaves on stalks, and grass at their foot
          ...[0, 1, 2].flatMap((j) => {
            const h = w * (0.16 + 0.09 * j)
            const [dx, dz] = [-w * (0.42 + 0.1 * j), w * (0.34 - 0.07 * j)]
            return [
              new THREE.CylinderGeometry(w * 0.008, w * 0.012, h, 4)
                .toNonIndexed()
                .translate(dx, h / 2, dz),
              new THREE.CylinderGeometry(
                w * (0.11 - 0.015 * j),
                w * (0.095 - 0.015 * j),
                w * 0.012,
                9,
                1,
                false,
                0.3 + j * 2,
                Math.PI * 2 - 0.6,
              )
                .toNonIndexed()
                .rotateX(0.3)
                .rotateY(-0.6 + j * 0.5)
                .translate(dx, h, dz),
            ]
          }),
          ...[0, 1, 2, 3, 4, 5].map((j) =>
            new THREE.ConeGeometry(w * 0.012, w * (0.14 + 0.03 * (j % 3)), 3)
              .toNonIndexed()
              .translate(0, w * 0.07, 0)
              .rotateX(0.2 + 0.12 * (j % 3))
              .rotateY(j * 1.1)
              .translate(-w * 0.62, 0, w * 0.4),
          ),
          new THREE.IcosahedronGeometry(w * 0.07, 0)
            .scale(1, 0.5, 1)
            .translate(w * 0.6, w * 0.15, w * 0.22),
        ])!,
        'leaf',
        [0, 0, 0],
      ),
      // Broken concrete: one piece leaning on the wall, one lying where it fell
      part(
        mergeGeometries([
          box(w * 0.2, w * 0.045, w * 0.18)
            .rotateZ(1.0)
            .rotateY(0.3)
            .translate(w * 0.56, w * 0.085, w * 0.2),
          box(w * 0.16, w * 0.04, w * 0.13)
            .rotateZ(0.12)
            .rotateY(0.7)
            .translate(w * 0.6, w * 0.025, w * 0.36),
        ])!,
        'rock',
        [0, 0, 0],
      ),
      // A rusty drum, tipped over
      part(
        tube(w * 0.055, w * 0.15, 8)
          .rotateZ(Math.PI / 2)
          .rotateY(0.5),
        'roof',
        [w * 0.42, w * 0.055, w * 0.47],
      ),
    ]
  }

  /**
   * A closed Item with a positive Outcome, kept as something golden. Two designs, dealt by
   * Item: a golden lotus open on a mossy stone, or a small shrine lantern, stone with a red
   * cap, its light gold.
   */
  const landmarks: Part[][] = [
    [
      part(tuft(0.34, 0.5), 'rock', [0, 0.1, 0]),
      part(tuft(0.14, 0.4), 'moss', [-0.2, 0.12, 0.14]),
      // Three rings of petals in one piece: deep amber at the foot, gold along the blade,
      // pale at the tip, and each ring inward a little paler, round a lit heart
      {
        geometry: mergeGeometries(
          (
            [
              [9, 1.2, 1, 0],
              [7, 0.75, 0.92, 0.2],
              [5, 0.32, 0.8, 0.4],
            ] as const
          ).flatMap(([n, lean, long, pale]) => {
            const foot = palette.tech.clone().offsetHSL(-0.035, 0.2, -0.2)
            const tip = palette.gold.clone().lerp(palette.cream, 0.55)
            const shade = new THREE.Color()
            return Array.from({ length: n }, (_, k) => {
              const a = (k / n) * Math.PI * 2 + lean
              const geo = new THREE.SphereGeometry(1, 7, 6).scale(
                0.1,
                0.21 * long,
                0.035,
              )
              const at = geo.attributes.position
              const colours = new Float32Array(at.count * 3)
              for (let i = 0; i < at.count; i++) {
                // 0 at the petal's foot, 1 at its tip
                const t = (at.getY(i) / (0.21 * long) + 1) / 2
                if (t < 0.45) shade.copy(foot).lerp(palette.gold, t / 0.45)
                else
                  shade.copy(palette.gold).lerp(tip, ((t - 0.45) / 0.55) ** 1.5)
                shade.lerp(tip, pale * 0.35).toArray(colours, i * 3)
              }
              geo.setAttribute('color', new THREE.BufferAttribute(colours, 3))
              const reach = Math.sin(lean) * 0.18
              return geo
                .rotateX(lean)
                .rotateY(a)
                .translate(
                  Math.sin(a) * reach,
                  0.27 + 0.19 * long * Math.cos(lean),
                  Math.cos(a) * reach,
                )
            })
          }),
        )!,
        material: gilt,
      },
      part(ball(0.035), 'cream', [0.05, 0.43, 0.02], true),
      part(ball(0.03), 'cream', [-0.04, 0.42, -0.04], true),
      part(tube(0.07, 0.1, 8), 'tech', [0, 0.36, 0], true),
    ],
    [
      part(box(0.44, 0.1, 0.44), 'rock', [0, 0.05, 0]),
      part(tube(0.08, 0.34, 8), 'rock', [0, 0.27, 0]),
      part(box(0.36, 0.06, 0.36), 'rockDark', [0, 0.47, 0]),
      // The light, behind four stone posts, under a red cap with a gold bead
      part(box(0.2, 0.2, 0.2), 'gold', [0, 0.6, 0], true),
      ...[-1, 1].flatMap((x) =>
        [-1, 1].map((z) =>
          part(box(0.045, 0.2, 0.045), 'rock', [x * 0.12, 0.6, z * 0.12]),
        ),
      ),
      part(roof(0.34, 0.2), 'roof', [0, 0.8, 0]),
      part(ball(0.04), 'gold', [0, 0.92, 0]),
      part(tuft(0.1, 0.4), 'moss', [0.16, 0.12, 0.18]),
    ],
  ]

  // The lotus is the prize: drawn a size up
  for (const { geometry } of landmarks[0]) geometry.scale(1.25, 1.25, 1.25)

  /** A closed Item with any other Outcome: a small flower bed in an old tyre. */
  const garden: Part[] = [
    // Planted in an old tyre
    part(ring(0.29, 0.07).rotateX(Math.PI / 2), 'rockDark', [0, 0.06, 0]),
    part(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 12), 'moss', [0, 0.06, 0]),
    ...[
      [-0.1, -0.08],
      [0.12, -0.05],
      [0, 0.12],
    ].map(([x, z]) =>
      part(new THREE.SphereGeometry(0.08, 8, 6), 'flower', [x, 0.15, z], true),
    ),
  ]

  /** What an islet gains as its Island tier rises. Tier 0 is the plain, lived-in islet. */
  function growth(
    tier: number,
    tree: readonly number[],
    seed: number,
    under: Shelf,
    lamps = true,
  ): THREE.Object3D[] {
    const out: THREE.Object3D[] = []
    if (tier >= 1)
      // Long grass at the foot of the tall plant
      out.push(...grass([tree[0], 0, tree[1]], 0.6, seed))
    if (tier >= 2 && under.pond)
      // Lotuses afloat on the pond on the shelf
      for (const [k, [fx, fz, size]] of [
        [-0.25, -0.12, 0.24],
        [0.03, 0.15, 0.18],
      ].entries()) {
        const [x, z] = pre([under.x + fx, under.z + fz])
        // Loose growth is drawn larger, heights too: undo that for the shelf's depth
        const y = -0.32 - under.drop / DECOR
        out.push(...lotus(x, y, z, size, k ? 'cream' : 'flower', 1, seed + k))
      }
    if (tier >= 3 && lamps)
      // A pair of old street lamps wide of the building's front corners, clear of its walls,
      // arms inward: tall things stay back, and the ground in front of it stays open
      for (const [k, [x, z]] of [pre([-0.75, 0.3]), pre([1.75, 0.3])].entries())
        out.push(streetlamp(x, z, 0.85, k ? -1 : 1))
    return out
  }

  /** A detail earned beyond the top tier: a small salvaged lantern on a rusty post. */
  const detail: Part[] = [
    part(
      new THREE.CylinderGeometry(0.02, 0.025, 0.24, 6),
      'roof',
      [0, 0.12, 0],
    ),
    part(box(0.09, 0.09, 0.09), 'glow', [0, 0.28, 0], true),
    part(
      new THREE.CylinderGeometry(0.05, 0.07, 0.03, 6),
      'rockDark',
      [0, 0.345, 0],
    ),
  ]

  /** What Home earns at and beyond its top tier: a small lotus lamp afloat on its pond. */
  const homeDetail: Part[] = [
    part(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 10), 'leaf', [0, 0, 0]),
    part(
      new THREE.ConeGeometry(0.11, 0.12, 7, 1, true).rotateX(Math.PI),
      'flower',
      [0, 0.07, 0],
    ),
    part(new THREE.SphereGeometry(0.05, 8, 6), 'glow', [0, 0.09, 0], true),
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

  /**
   * A koi that flies round an islet, nose towards +x. Each takes one of the real patterns:
   * white with red patches, the same with black spots, or orange all over with a pale back.
   * Fins are always pale, as on a real koi. It is built in three pieces, front, rear and tail
   * fin, so the rear can swing: `userData.sway` holds the two that turn.
   */
  function koi(seed: number): THREE.Group {
    const [body, patch, spot] = (
      [
        ['cream', 'roof', null],
        ['cream', 'roof', 'rockDark'],
        ['tech', 'cream', null],
      ] as const
    )[Math.floor(rand(seed, 70) * 3)]
    // A length of body: round in section, a little deeper than wide, `pts` its radius from
    // tail end to nose end
    const length = (pts: number[][], key: keyof Palette) =>
      mesh(
        new THREE.LatheGeometry(
          pts.map(([x, r]) => new THREE.Vector2(r, x)),
          10,
        )
          .rotateZ(-Math.PI / 2)
          .scale(1, 0.85, 0.72),
        mat(key),
        [0, 0, 0],
      )
    // A solid fin, pressed thin, growing from its root towards -x
    const fin = (
      at: Spot,
      long: number,
      wide: number,
      // Tilted up or down from straight back
      tilt: number,
      // 0 stands upright; 1 and -1 lie flat and reach out to that side
      side = 0,
    ) => {
      const geo = new THREE.ConeGeometry(wide, long, 5)
        .translate(0, -long / 2, 0)
        .scale(1, 1, 0.16)
        .rotateZ(-Math.PI / 2 - tilt)
      if (side) geo.rotateX(-side * 1.35).rotateY(side * 0.75)
      return mesh(geo, mat('cream'), at)
    }
    const blot = (
      x: number,
      y: number,
      z: number,
      r: number,
      key: keyof Palette,
    ) =>
      mesh(new THREE.SphereGeometry(r, 8, 6).scale(1.3, 0.55, 0.85), mat(key), [
        x,
        y,
        z,
      ])
    const part = (objs: THREE.Object3D[], x: number) => {
      const g = new THREE.Group()
      g.add(...objs)
      g.traverse((o) => (o.castShadow = false))
      const baked = bake(g)
      baked.position.x = x
      return baked
    }
    const front = part(
      [
        // Blunt head, full shoulders, narrowing behind
        length(
          [
            [-0.22, 0],
            [-0.2, 0.2],
            [0, 0.24],
            [0.2, 0.23],
            [0.38, 0.18],
            [0.5, 0.11],
            [0.56, 0],
          ],
          body,
        ),
        // Patches on the back and one on the head
        blot(0.12, 0.13, 0.02, 0.17, patch),
        blot(0.43, 0.09, 0, 0.08, patch),
        ...[-1, 1].map((side) =>
          mesh(new THREE.SphereGeometry(0.035, 6, 5), mat('rockDark'), [
            0.42,
            0.04,
            side * 0.1,
          ]),
        ),
        ...(spot
          ? [
              blot(0.3, 0.15, -0.06, 0.05, spot),
              blot(-0.05, 0.17, 0.07, 0.06, spot),
            ]
          : []),
        // The back fin, low and long, and a flat fin out to each side
        fin([0.12, 0.17, 0], 0.34, 0.07, 0.16),
        fin([0.24, -0.06, 0.13], 0.3, 0.12, 0, 1),
        fin([0.24, -0.06, -0.13], 0.3, 0.12, 0, -1),
      ],
      0,
    )
    const rear = part(
      [
        length(
          [
            [-0.48, 0],
            [-0.46, 0.05],
            [-0.36, 0.09],
            [-0.18, 0.15],
            [0, 0.2],
            [0.06, 0],
          ],
          body,
        ),
        blot(-0.16, 0.09, -0.01, 0.1, patch),
        ...(spot ? [blot(-0.3, 0.07, 0.02, 0.045, spot)] : []),
        // Two small fins under the belly
        fin([-0.05, -0.1, 0.08], 0.2, 0.09, 0, 1),
        fin([-0.05, -0.1, -0.08], 0.2, 0.09, 0, -1),
      ],
      -0.18,
    )
    // A long forked tail, its lobes spread up and down
    const tail = part(
      [fin([0, 0, 0], 0.6, 0.2, 0.42), fin([0, 0, 0], 0.6, 0.2, -0.42)],
      -0.42,
    )
    rear.add(tail)
    const g = new THREE.Group()
    g.add(front, rear)
    g.scale.setScalar(0.8)
    g.userData.sway = [rear, tail]
    return g
  }

  /**
   * Home: the whole islet is one giant pond, held by a grassy lip, with small pads and lotuses
   * drifting on it. In the middle stands the lotus alcove: a great bloom open and flat at the
   * front as its way in, closed behind like a wall, sheltering a quiet sanctuary with a
   * daybed, books, candles, incense, a bud lamp and fireflies.
   */
  function home(tier: number): THREE.Group {
    const g = new THREE.Group()
    const r = 2.8
    const seed = 5
    const base = land(seed, r, true)
    base.scale.x *= LAND
    base.scale.z *= LAND
    g.add(base)
    // The whole top is water, held in the stone basin, following the land's own wobble
    const water = mesh(
      wobbly(new THREE.CylinderGeometry(r * 0.95, r * 0.95, 0.12, 28), seed),
      mat('water'),
      [0, 0.0, 0],
    )
    // Stretch it as wide as the land but not as deep, so its top stays level with the lip
    water.scale.set(base.scale.x, 1, base.scale.z)
    water.rotation.copy(base.rotation)
    g.add(water)
    // Flat stepping stones cross the water from the front left to the alcove's way in
    for (const [x, z, size] of [
      [-1.75, 1.55, 0.2],
      [-1.35, 1.75, 0.17],
      [-0.9, 1.72, 0.19],
      [-0.5, 1.5, 0.16],
      [-0.2, 1.2, 0.18],
    ]) {
      const step = mesh(
        new THREE.CylinderGeometry(size, size * 1.1, 0.07, 7),
        mat('rock'),
        [x, 0.06, z],
      )
      step.rotation.y = x * 5
      g.add(step)
    }
    // Life on the water: ripples round the alcove and where things float, and koi under the
    // surface. On the water itself, only lily pads and lotuses
    const ripple = (x: number, z: number, rr: number) => {
      const ring = mesh(
        new THREE.TorusGeometry(rr, 0.012, 4, 28).rotateX(Math.PI / 2),
        mat('cloud'),
        [x, 0.062, z],
      )
      ring.castShadow = false
      g.add(ring)
    }
    ripple(0, 0, 1.12)
    ripple(0, 0, 1.3)
    for (const [x, z, turn, size, slot] of [
      [0.95, 1.8, 0.6, 0.26, 1],
      [1.25, 1.5, 0.9, 0.2, 2],
      [-1.75, 0.35, -2.2, 0.24, 3],
    ] as const) {
      const fish = koi(slot)
      fish.scale.setScalar(size)
      fish.position.set(x, 0.045, z)
      fish.rotation.y = turn
      g.add(fish)
      ripple(x, z, size * 1.3)
    }
    // A few lily pads, spread out, and lotuses in every stage: buds, half open and full
    const stages = [1, 0.15, 0.6, 0.85, 0.35]
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4 + 0.3
      const k = 1.5 + 0.7 * rand(seed, 60 + i)
      const [x, z] = [Math.sin(a) * k, Math.cos(a) * k]
      // Keep the way in at the front clear
      if (z > 1.2 && Math.abs(x) < 1.0) continue
      const key = (['leaf', 'lime', 'moss'] as const)[i % 3]
      g.add(...pad(x, 0.08, z, 0.18 + 0.16 * rand(seed, 90 + i), key))
      if (i % 2 === 0) ripple(x, z, 0.42)
      if (i % 2 === 0)
        g.add(
          ...lotus(
            x,
            0.1,
            z,
            0.16 + 0.12 * rand(seed, 120 + i),
            i % 3 ? 'flower' : 'cream',
            stages[(i / 2) % stages.length],
            i * 7,
          ),
        )
    }
    // Stands of giant lotus leaves grown up out of the water, at the back and sides so the
    // alcove's open front stays clear. Home grows one more with each tier.
    for (const [x, z, scale, kind, slot] of (
      [
        [2.1, 0.2, 0.85, 1, 260],
        [1.6, -1.15, 1.1, 0, 210],
        [-1.55, -1.3, 1.25, 3, 200],
      ] as const
    ).slice(0, tier))
      g.add(
        ...stand(
          [x, 0, z],
          1.3 * scale,
          seed + slot,
          kind ? 'flower' : 'cream',
          7,
        ),
      )
    // The lotus alcove: a bud opened at the front into a quiet sanctuary. The front petals
    // lie flat as the way in, rise round the sides, and stand closed behind the daybed.
    const house = new THREE.Group()
    house.scale.setScalar(0.72)
    g.add(house)
    const foot = palette.cream.clone().lerp(WHITE, 0.7)
    const deep = palette.flower.clone().offsetHSL(-0.02, 0.15, -0.12)
    const soft = palette.flower.clone().lerp(WHITE, 0.35)
    // A petal: a broad oval with a soft point, cupped toward the middle, shading up from its foot
    const petal = (
      w: number,
      h: number,
      from: THREE.Color,
      to: THREE.Color,
      material: THREE.Material,
    ) => {
      const geo = new THREE.SphereGeometry(1, 14, 12)
      const at = geo.attributes.position
      const colours = new Float32Array(at.count * 3)
      const shade = new THREE.Color()
      for (let i = 0; i < at.count; i++) {
        const u = (at.getY(i) + 1) / 2
        const x = at.getX(i) * w * 1.3 * Math.sin(Math.PI * u ** 0.62) ** 0.55
        const z = at.getZ(i) * 0.08 - (x * x) / (w * 2.6) + 0.08 * h * u * u
        at.setXYZ(i, x, h * u * 1.84, z)
        shade.copy(from).lerp(to, Math.min(1, u ** 1.6 * 1.15))
        shade.toArray(colours, i * 3)
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colours, 3))
      geo.computeVertexNormals()
      const m = new THREE.Mesh(geo, material)
      m.castShadow = true
      return m
    }
    // 1 at the front, 0 at the back
    const frontness = (a: number) => ((1 + Math.cos(a)) / 2) ** 1.6
    const layer = (
      n: number,
      r: number,
      y: number,
      w: number,
      h: number,
      [flat, upright]: [number, number],
      turn: number,
      kind: 'sepal' | 'mixed' | 'soft' | 'deep',
      backOnly = false,
    ) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + turn
        const f = frontness(a)
        if (backOnly && f > 0.3) continue
        const p =
          kind === 'sepal'
            ? petal(w, h, palette.moss, palette.lime, sepals)
            : petal(
                w * (0.9 + 0.2 * (1 - f)),
                h * (0.85 + 0.3 * (1 - f)),
                foot,
                kind === 'soft' || (kind === 'mixed' && i % 2) ? soft : deep,
                petals,
              )
        p.position.set(Math.sin(a) * r, y, Math.cos(a) * r)
        p.rotation.set(upright + (flat - upright) * f, a, 0, 'YXZ')
        house.add(p)
      }
    }
    layer(6, 1.0, 0.05, 0.4, 0.5, [1.62, 1.45], 0.3, 'sepal')
    layer(14, 1.02, 0.08, 0.4, 0.6, [1.5, 0.4], 0, 'mixed')
    layer(12, 0.96, 0.1, 0.38, 0.7, [1.3, 0.1], 0.26, 'soft')
    layer(10, 0.88, 0.12, 0.36, 0.82, [1.2, -0.2], 0.1, 'deep', true)
    const cyl = (
      r: number,
      h: number,
      key: keyof Palette,
      at: [number, number, number],
      glow = false,
    ) => mesh(new THREE.CylinderGeometry(r, r, h, 20), mat(key, glow), at)
    const box = (
      w: number,
      h: number,
      d: number,
      key: keyof Palette,
      at: [number, number, number],
    ) => mesh(new THREE.BoxGeometry(w, h, d), mat(key), at)
    const ball = (
      r: number,
      key: keyof Palette,
      at: [number, number, number],
      glow = false,
    ) => mesh(new THREE.SphereGeometry(r, 10, 8), mat(key, glow), at)
    // The floor, a rug, and a ring of golden stamens round it, like the flower's own heart
    house.add(
      cyl(0.95, 0.08, 'cream', [0, 0.12, 0]),
      cyl(0.7, 0.02, 'roof', [0, 0.15, 0]),
      cyl(0.52, 0.025, 'gold', [0, 0.155, 0]),
    )
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2
      house.add(
        cyl(0.012, 0.12, 'gold', [
          Math.sin(a) * 0.84,
          0.22,
          Math.cos(a) * 0.84,
        ]),
      )
    }
    // The daybed against the closed back, a blanket and cushions on it
    house.add(
      box(0.95, 0.16, 0.42, 'wood', [0, 0.22, -0.35]),
      box(0.92, 0.1, 0.4, 'cream', [0, 0.34, -0.35]),
      box(0.5, 0.04, 0.42, 'flower', [0.2, 0.4, -0.34]),
    )
    for (const [x, z, key, s] of [
      [-0.36, -0.42, 'gold', 0.9],
      [-0.15, -0.47, 'teal', 0.8],
    ] as const) {
      const c = ball(0.17 * s, key, [x, 0.42, z])
      c.scale.y = 0.45
      house.add(c)
    }
    // Books, candles, incense with its smoke, and a lamp like a bud on its stem
    ;(['roof', 'teal', 'gold', 'panel', 'flower'] as const).forEach(
      (key, i) => {
        const b = box(0.05, 0.18 + 0.03 * (i % 2), 0.13, key, [
          0.55 + Math.cos(0.5) * i * 0.055,
          0.25,
          0.25 - Math.sin(0.5) * i * 0.055,
        ])
        b.rotation.y = 0.5
        house.add(b)
      },
    )
    for (const [x, z, h] of [
      [0.45, -0.05, 0.1],
      [0.55, -0.12, 0.16],
    ]) {
      house.add(cyl(0.035, h, 'cream', [x, 0.16 + h / 2, z]))
      const flame = ball(0.022, 'glow', [x, 0.19 + h, z], true)
      flame.scale.y = 1.6
      house.add(flame)
    }
    house.add(
      cyl(0.055, 0.05, 'gold', [-0.25, 0.18, 0.35]),
      cyl(0.004, 0.22, 'wood', [-0.25, 0.3, 0.35]),
    )
    for (let i = 0; i < 5; i++)
      house.add(
        ball(0.025 + 0.01 * i, 'cloud', [
          -0.25 + 0.03 * Math.sin(i * 1.3),
          0.45 + 0.09 * i,
          0.35 + 0.02 * Math.cos(i),
        ]),
      )
    const stem = new THREE.CatmullRomCurve3(
      [
        [-0.6, 0.16, 0.1],
        [-0.65, 0.6, 0.05],
        [-0.5, 0.95, -0.05],
      ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    )
    house.add(
      mesh(new THREE.TubeGeometry(stem, 16, 0.025, 6), mat('moss'), [0, 0, 0]),
      ball(0.1, 'glow', [-0.48, 0.98, -0.06], true),
      cyl(0.055, 0.03, 'gold', [-0.48, 1.08, -0.06]),
    )
    // Fireflies drifting in the alcove
    for (let i = 0; i < 18; i++) {
      const a = i * 2.4
      const r = 0.15 + 0.045 * i
      const fly = ball(
        0.024,
        'glow',
        [Math.sin(a) * r, 0.55 + 0.07 * (i % 6), Math.cos(a) * r - 0.15],
        true,
      )
      fly.castShadow = false
      house.add(fly)
    }
    return bake(g)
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
    dock,
    landmarks,
    garden,
    cluster,
    detail,
    homeDetail,
    dispose,
  }
}

/** How much an islet's land shrinks, and how much the things standing on it grow. */
const LAND = 0.82
/** How high the terrace at the back of an islet stands. */
const DECOR = 1.35
type Shelf = ReturnType<typeof shelf>
/** Where water leaves the islet: on the rim, above the shelf's place. */
const mouth = ({ x, z }: { x: number; z: number }) => [x * 0.87, z * 0.87]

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
    0.04 * Math.sin(a * 3 + seed) +
    0.03 * Math.sin(a * 5 + seed * 2.3) +
    0.02 * Math.sin(a * 9 + seed * 0.7)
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
