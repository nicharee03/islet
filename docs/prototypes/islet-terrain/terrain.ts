import '../../../apps/web/src/shared/styles/tokens.css'
import * as THREE from 'three'

// Terrain only: land and water. x is right, z is towards the eye, y is up.
type P = [number, number]
type Sdf = (x: number, z: number) => number
type Design = {
  name: string
  role: string
  why: string
  seed: number
  // Raised ground: each adds `h` inside its shape
  // The outline: stretched, and pushed in and out in lobes of [depth, how many, where]
  shape?: { sx?: number; sz?: number; lobes?: number[][] }
  // `soft` makes the edge a slope that wide, not a cliff
  levels: { h: number; in: Sdf; soft?: number }[]
  // Grassy ramps from a low point up to a high one
  ramps?: { from: P; to: P; w: number }[]
  rivers: { pts: P[]; w: number }[]
  ponds: { at: P; r: number; isle?: number }[]
  // Flat places for things: [x, z, size] with size 0 small, 1 medium, 2 large
  plots: [number, number, number][]
  // The path, from the way in at the front left to the way out at the back right
  path: P[]
}

const R = 2.8
const SIZES = [0.28, 0.42, 0.66]
const css = getComputedStyle(document.documentElement)
const col = (name: string) => new THREE.Color(css.getPropertyValue('--world-' + name).trim())
const C = { grass: col('grass'), dark: col('grass-dark'), rock: col('rock'), rockDark: col('rock-dark'), earth: col('wood'), sand: col('path'), water: col('water'), teal: col('teal'), foam: col('cloud'), sky: col('sky'), roof: col('roof'), gold: col('gold'), cream: col('cream') }

const circle = (cx: number, cz: number, r: number): Sdf => (x, z) => Math.hypot(x - cx, z - cz) - r
// The side of a line: all points where (ax, az) . p > d
const half = (ax: number, az: number, d: number): Sdf => { const l = Math.hypot(ax, az); return (x, z) => d - (x * ax + z * az) / l }
const both = (a: Sdf, b: Sdf): Sdf => (x, z) => Math.max(a(x, z), b(x, z))
const step = (t: number) => { const u = Math.min(Math.max(t, 0), 1); return u * u * (3 - 2 * u) }
const toLine = (x: number, z: number, pts: P[]) => {
  let best = Infinity
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1]
    const [dx, dz] = [bx - ax, bz - az]
    const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0), 1)
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t))
  }
  return best
}

// What is not in a shape, and a shape with a hole cut out of it
const not = (a: Sdf): Sdf => (x, z) => -a(x, z)
const cut = (a: Sdf, hole: Sdf): Sdf => both(a, not(hole))

// Each islet is one Island. Plots are its Stage buildings in Stage order; the last is the dock house.
const coveA = circle(1.4, -0.8, 1.3)
const coveB = circle(1.75, -0.35, 1.25)
const coveC = circle(1.8, -1.6, 1.5)
const coveD = circle(2.3, -1.4, 1.4)
const coveE = circle(2.4, -2.0, 1.5)
const coveF = circle(2.4, -2.2, 1.25)
const bowlC = circle(-1.6, 2.6, 2.6)
const bowlD = circle(-2.2, 1.9, 2.2)
const bowlE = circle(-3.0, 2.6, 2.6)
const designs: Design[] = [
  {
    name: 'Cove and knoll', role: 'Small: 1 to 3 Stages', seed: 1,
    why: 'The path comes in at the front left across a low meadow, climbs a grassy ramp to one knoll at the back left, then runs down a long slope into the harbour cove at the back right. A spring behind the knoll falls into the cove and fills the dock pond, which spills off the rim.',
    shape: { sx: 0.8, sz: 0.8, lobes: [[0.05, 3, 1]] },
    levels: [{ h: 0.2, in: not(coveA) }, { h: 0.4, in: cut(circle(-0.75, -1.0, 1.0), coveA) }],
    ramps: [{ from: [-0.85, 0.35], to: [-0.75, -0.3], w: 0.5 }, { from: [0.4, -0.75], to: [-0.2, -0.85], w: 0.45 }],
    rivers: [{ pts: [[-0.25, -1.75], [0.5, -1.65], [1.2, -1.45], [1.7, -1.25]], w: 0.26 }, { pts: [[1.7, -1.25], [2.4, -1.9]], w: 0.36 }],
    ponds: [{ at: [-0.25, -1.75], r: 0.26 }, { at: [1.7, -1.25], r: 0.45 }],
    plots: [[-0.95, 1.05, 1], [-0.75, -0.95, 1], [0.95, -0.35, 1]],
    path: [[-1.6, 1.7], [-0.9, 0.5], [-0.2, -0.85], [0.5, -0.7], [1.6, -0.6], [2.1, -0.4]],
  },
  {
    name: 'Green ridge', role: 'Small: 1 to 3 Stages', seed: 2,
    why: 'A wide, shallow islet with no cliff on the way up: the ground swells gently into a ridge at the back, and the path walks straight over it. The stream runs down the far side of the ridge to the dock pond in a cove at the right end.',
    shape: { sx: 0.95, sz: 0.75, lobes: [[0.05, 2, 0.4]] },
    levels: [{ h: 0.2, in: not(coveB) }, { h: 0.45, in: cut(circle(-0.8, -1.25, 1.5), coveB), soft: 0.9 }],
    rivers: [{ pts: [[0.1, -1.55], [0.75, -1.15], [1.4, -0.95], [2.05, -0.7]], w: 0.26 }, { pts: [[2.05, -0.7], [3.0, -1.1]], w: 0.36 }],
    ponds: [{ at: [0.1, -1.55], r: 0.25 }, { at: [2.05, -0.7], r: 0.42 }],
    plots: [[-1.5, 0.95, 1], [-0.8, -0.95, 1], [1.2, -0.05, 1]],
    path: [[-2.2, 1.3], [-1.1, 0.4], [-0.3, -0.5], [0.6, -0.3], [1.8, 0.1], [2.5, 0.2]],
  },
  {
    name: 'Three terraces', role: 'Medium: 4 to 6 Stages', seed: 3,
    why: 'The S in three steps. A sunk meadow at the front left holds the first two Stages. A ramp lifts the path to the terrace for the next two, and a second ramp to the top at the back left, the Stage before last. From there one long slope drops to the harbour cove. The stream springs on the top and takes two falls to the dock pond.',
    shape: { sx: 1.05, sz: 1.05, lobes: [[0.06, 3, 0.4]] },
    levels: [{ h: 0.2, in: not(coveC) }, { h: 0.3, in: cut(not(bowlC), coveC) }, { h: 0.35, in: circle(-1.3, -1.2, 1.15) }],
    ramps: [{ from: [0.35, 1.55], to: [1.05, 1.2], w: 0.5 }, { from: [-0.05, -0.35], to: [-0.65, -0.75], w: 0.5 }, { from: [0.75, -1.2], to: [-0.5, -1.2], w: 0.45 }],
    rivers: [{ pts: [[-0.9, -2.05], [0.0, -2.05], [0.9, -1.95], [2.0, -1.85]], w: 0.26 }, { pts: [[2.0, -1.85], [2.9, -2.6]], w: 0.38 }],
    ponds: [{ at: [-0.9, -2.05], r: 0.26 }, { at: [2.0, -1.85], r: 0.45 }],
    plots: [[-1.7, 1.0, 1], [-0.3, 1.9, 1], [1.6, 0.9, 1], [0.3, -0.1, 1], [-1.4, -1.1, 2], [1.25, -1.05, 1]],
    path: [[-2.4, 1.7], [-1.0, 1.5], [0.35, 1.55], [1.05, 1.2], [1.0, 0.3], [-0.05, -0.35], [-0.65, -0.75], [-0.5, -1.2], [0.75, -1.2], [1.9, -1.0], [2.6, -0.9]],
  },
  {
    name: 'Long bank', role: 'Medium: 4 to 6 Stages', seed: 4,
    why: 'A wide islet. The low meadow at the front left is a bowl under a curved bank; the path climbs out of it at the front, sweeps round the right end, and doubles back up to a broad top in the middle of the back. The spring on the top runs along the back rim and falls twice on its way to the dock pond.',
    shape: { sx: 1.2, sz: 0.9, lobes: [[0.05, 2, 1.2]] },
    levels: [{ h: 0.2, in: not(coveD) }, { h: 0.3, in: cut(not(bowlD), coveD) }, { h: 0.35, in: circle(-0.6, -1.1, 1.3) }],
    ramps: [{ from: [-0.35, 1.3], to: [0.2, 1.3], w: 0.5 }, { from: [0.7, -0.05], to: [0.15, -0.5], w: 0.5 }, { from: [1.15, -1.0], to: [0.45, -1.05], w: 0.45 }],
    rivers: [{ pts: [[0.05, -1.75], [0.8, -1.65], [1.6, -1.6], [2.5, -1.5]], w: 0.26 }, { pts: [[2.5, -1.5], [3.4, -2.0]], w: 0.38 }],
    ponds: [{ at: [0.05, -1.75], r: 0.26 }, { at: [2.5, -1.5], r: 0.45 }],
    plots: [[-2.15, 0.8, 1], [-1.1, 1.4, 1], [0.6, 1.35, 1], [1.6, 0.7, 1], [-0.8, -0.9, 2], [1.75, -0.9, 1]],
    path: [[-3.1, 1.2], [-1.8, 0.85], [-0.35, 0.95], [0.2, 0.95], [1.1, 0.6], [0.7, -0.05], [0.15, -0.5], [0.45, -1.05], [1.15, -1.0], [2.4, -0.7], [3.1, -0.5]],
  },
  {
    name: 'Bowl, shelf and summit', role: 'Large: 7 or 8 Stages', seed: 5,
    why: 'Four levels, each with a job. Two Stages in the sunk meadow, two on the front shelf, two on the wide middle terrace where the path turns back, and the Stage before last alone on the summit at the back left. A long slope then drops to the harbour. The stream leaves the summit along the back rim in two falls. On the left the terraces end together in one tall rock face.',
    shape: { sx: 1.4, sz: 1.2, lobes: [[0.05, 3, 0.9]] },
    levels: [{ h: 0.15, in: not(coveE) }, { h: 0.2, in: cut(not(bowlE), coveE) }, { h: 0.2, in: cut(cut(half(0, -1, -1.05), bowlE), coveE) }, { h: 0.25, in: circle(-1.3, -1.1, 1.2) }],
    ramps: [{ from: [-0.85, 2.2], to: [-0.2, 2.25], w: 0.5 }, { from: [2.2, 1.4], to: [2.35, 0.75], w: 0.5 }, { from: [0.0, -0.45], to: [-0.5, -0.7], w: 0.5 }, { from: [1.2, -1.5], to: [-0.3, -1.4], w: 0.45 }],
    rivers: [{ pts: [[-0.9, -2.05], [0.0, -2.2], [1.2, -2.3], [2.7, -2.2]], w: 0.28 }, { pts: [[2.7, -2.2], [3.6, -2.9]], w: 0.4 }],
    ponds: [{ at: [-0.9, -2.05], r: 0.27 }, { at: [2.7, -2.2], r: 0.5 }],
    plots: [[-2.6, 1.1, 1], [-1.5, 2.0, 1], [0.2, 2.2, 1], [1.5, 1.9, 1], [2.6, 0.2, 1], [0.8, -0.1, 2], [-1.4, -1.05, 2], [1.8, -1.5, 1]],
    path: [[-3.4, 1.6], [-2.1, 1.7], [-0.85, 2.6], [-0.2, 2.65], [0.9, 2.6], [2.2, 1.4], [2.35, 0.75], [1.8, 0.4], [0.0, -0.45], [-0.5, -0.7], [-0.3, -1.4], [1.2, -1.5], [2.7, -1.2], [3.5, -0.9]],
  },
  {
    name: 'Pool and isle', role: 'Large: 7 or 8 Stages', seed: 3,
    why: 'A pool with a small isle sits in the middle and the path makes its S round it. Four Stages ring the front shore, facing the water. A ramp at the right climbs to the terrace behind the pool for the next two, and a second ramp to the knoll at the back, the Stage before last. From there a slope drops to the harbour. A spring on the terrace falls into the pool, and the pool spills off the front.',
    shape: { sx: 1.3, sz: 1.25, lobes: [[0.05, 3, 0.4]] },
    levels: [{ h: 0.15, in: not(coveF) }, { h: 0.3, in: cut(half(0, -1, 0.1), coveF) }, { h: 0.3, in: circle(-0.4, -2.4, 1.08) }],
    ramps: [{ from: [2.3, 0.3], to: [2.35, -0.4], w: 0.5 }, { from: [-1.6, -1.9], to: [-1.15, -2.1], w: 0.45 }, { from: [1.4, -2.25], to: [0.4, -2.4], w: 0.45 }],
    rivers: [{ pts: [[-0.3, -0.8], [-0.15, -0.3], [-0.1, 0.2]], w: 0.28 }, { pts: [[0.05, 1.9], [0.1, 3.9]], w: 0.32 }, { pts: [[2.65, -2.4], [3.4, -3.0]], w: 0.38 }],
    ponds: [{ at: [-0.3, -0.8], r: 0.28 }, { at: [0, 1.0], r: 1.0, isle: 0.42 }, { at: [2.65, -2.4], r: 0.45 }],
    plots: [[-2.3, 1.3, 1], [-1.2, 2.4, 1], [1.1, 2.4, 1], [2.3, 1.2, 1], [1.0, -1.0, 1], [-1.7, -1.1, 2], [-0.4, -2.45, 2], [1.9, -1.8, 1]],
    path: [[-3.1, 1.9], [-1.8, 1.9], [0.05, 2.5], [1.8, 1.9], [2.3, 0.3], [2.35, -0.4], [1.7, -0.6], [-0.8, -1.0], [-1.6, -1.9], [-1.15, -2.1], [0.4, -2.4], [1.4, -2.25], [2.7, -1.6], [3.4, -1.2]],
  },
]

const noise = (x: number, z: number, s: number) => Math.sin(x * 2.1 + s) * Math.cos(z * 1.7 + s * 1.3) * 0.5 + Math.sin(x * 4.3 - s) * Math.sin(z * 3.9 + s) * 0.25
const rim = (t: number, d: Design) => R * (1 + (d.shape?.lobes ?? [[0.06, 2, d.seed], [0.05, 3, 2 * d.seed]]).reduce((sum, [amp, n, where]) => sum + amp * Math.sin(n * t + where), 0) + 0.03 * Math.sin(5 * t + 3 * d.seed))
const stretch = (d: Design) => [d.shape?.sx ?? 1, d.shape?.sz ?? 1]
// How far out a point is: 0 at the middle, 1 on the rim
const reach = (d: Design, x: number, z: number) => { const [sx, sz] = stretch(d); return Math.hypot(x / sx, z / sz) / rim(Math.atan2(x / sx, z / sz), d) }
// How high the ground is before water cuts into it
const steps = (d: Design, x: number, z: number) => d.levels.reduce((y, l) => y + 1.45 * l.h * step(0.5 - (l.in(x, z) + 0.2 * noise(x * 0.8, z * 0.8, d.seed)) / (l.soft ?? 0.05)), 0)
const ground = (d: Design, x: number, z: number) => {
  let y = steps(d, x, z)
  for (const r of d.ramps ?? []) {
    const [dx, dz] = [r.to[0] - r.from[0], r.to[1] - r.from[1]]
    const t = Math.min(Math.max(((x - r.from[0]) * dx + (z - r.from[1]) * dz) / (dx * dx + dz * dz), 0), 1)
    const off = Math.hypot(x - r.from[0] - dx * t, z - r.from[1] - dz * t)
    const [lo, hi] = [steps(d, ...r.from), steps(d, ...r.to)]
    // Its sides ease into the ground as grassy banks
    y += (lo + (hi - lo) * t - y) * step((r.w / 2 + 0.1 - off) / 0.2)
  }
  return y
}
// 1 in water, 0 on land, between on the bank
const wet = (d: Design, x: number, z: number) => {
  let m = 0
  for (const r of d.rivers) m = Math.max(m, step((r.w / 2 + 0.05 - toLine(x, z, r.pts)) / 0.1))
  for (const p of d.ponds) {
    const far = Math.hypot(x - p.at[0], z - p.at[1])
    const pool = step((p.r + 0.05 - far - 0.05 * noise(x * 2, z * 2, d.seed)) / 0.1)
    m = Math.max(m, p.isle ? Math.min(pool, step((far - p.isle) / 0.1)) : pool)
  }
  return m
}
const landY = (d: Design, x: number, z: number) => ground(d, x, z) - 0.18 * wet(d, x, z)

// Each plot must be level, dry, inside the rim and clear of the others
function check(d: Design) {
  const bad: string[] = []
  d.plots.forEach(([x, z, size], i) => {
    const r = SIZES[size]
    const spots = [[x, z], ...Array.from({ length: 12 }, (_, k) => [x + Math.cos(k * 0.5236) * r, z + Math.sin(k * 0.5236) * r])]
    const ys = spots.map(([px, pz]) => ground(d, px, pz))
    if (Math.max(...ys) - Math.min(...ys) > 0.03) bad.push(`${i} not level (${(Math.max(...ys) - Math.min(...ys)).toFixed(2)})`)
    if (spots.some(([px, pz]) => wet(d, px, pz) > 0)) bad.push(`${i} in water`)
    if (spots.some(([px, pz]) => reach(d, px, pz) > 0.95)) bad.push(`${i} off the rim`)
    d.plots.forEach(([ox, oz, os], j) => { if (j > i && Math.hypot(ox - x, oz - z) < r + SIZES[os] + 0.06) bad.push(`${i} touches ${j}`) })
  })
  // The ground climbs Stage by Stage, tops out at the Stage before last, then drops to the harbour
  const ys = d.plots.map(([x, z]) => ground(d, x, z))
  ys.slice(0, -1).forEach((y, i) => { if (i && y < ys[i - 1] - 0.01) bad.push(`${i} lower than ${i - 1}`) })
  if (ys[ys.length - 1] > Math.min(...ys) + 0.01) bad.push('dock house is not on the lowest ground')
  if (!d.ponds.some((p) => Math.hypot(p.at[0] - d.plots[d.plots.length - 1][0], p.at[1] - d.plots[d.plots.length - 1][1]) < p.r + 0.75)) bad.push('dock house has no pond')
  const [a, b] = [d.path[0], d.path[d.path.length - 1]]
  if (!(a[0] < 0 && a[1] > 0 && b[0] > 0 && b[1] < a[1])) bad.push('path is not in at the front left, out at the right')
  return bad
}

const hash = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v) }
// The edge of a raised level, as it is used in ground()
const edgeOf = (d: Design, l: Design['levels'][number]): Sdf => (x, z) => l.in(x, z) + 0.2 * noise(x * 0.8, z * 0.8, d.seed)
// Where a field crosses zero, as short straight pieces (marching squares)
function contour(f: Sdf) {
  const [N, S] = [150, 3.4]
  const c = (2 * S) / N
  const v = Array.from({ length: (N + 1) * (N + 1) }, (_, k) => f(-S + (k % (N + 1)) * c, -S + Math.floor(k / (N + 1)) * c))
  const out: [P, P][] = []
  const PAIRS: number[][][] = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]], [[2, 3]], [[2, 0]], [[0, 1], [2, 3]], [[2, 1]], [[1, 3]], [[1, 0]], [[0, 3]], []]
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => ({ x: -S + a * c, z: -S + b * c, f: v[b * (N + 1) + a] }))
      const bits = q.reduce((n, p, k) => n + (p.f < 0 ? 1 << k : 0), 0)
      const cut = (e: number): P => { const [a, b] = [q[e], q[(e + 1) % 4]]; const t = a.f / (a.f - b.f); return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t] }
      for (const [a, b] of PAIRS[bits]) out.push([cut(a), cut(b)])
    }
  return out
}

type End = { x: number; z: number; nx: number; nz: number; top: number; bot: number; wet: number }
const TONE = {
  lip: C.grass.clone().lerp(C.cream, 0.28),
  under: C.dark.clone().lerp(C.rockDark, 0.35),
  earth: C.earth.clone().lerp(C.sand, 0.15),
  earthDark: C.earth.clone().lerp(C.rockDark, 0.3),
  deep: C.teal.clone().lerp(C.water, 0.3),
}

function build(d: Design) {
  const g = new THREE.Group()
  const [NR, NT] = [110, 320]
  const [sx, sz] = stretch(d)
  const at = (i: number, j: number): P => { const t = (j / NT) * Math.PI * 2; const r = (i / NR) * rim(t, d); return [Math.sin(t) * r * sx, Math.cos(t) * r * sz] }
  // The top: one smooth sheet, coloured point by point in flat tones
  const [tp, tc, ti, wp, wc, wi]: number[][] = [[], [], [], [], [], []]
  for (let i = 0; i <= NR; i++)
    for (let j = 0; j <= NT; j++) {
      const [x, z] = at(i, j)
      const here = ground(d, x, z)
      const m = wet(d, x, z)
      const near = [[0.24, 0], [-0.24, 0], [0, 0.24], [0, -0.24], [0.17, -0.17], [-0.17, -0.17], [0.17, 0.17], [-0.17, 0.17]].map(([dx, dz]) => ground(d, x + dx, z + dz) - here)
      const below = Math.max(...near) > 0.2
      // Grass in three flat tones, like paint: pale patches, the plain green, and a darker
      // green in the lee of a cliff
      const t = noise(x * 1.25, z * 1.25, d.seed + 9) + 0.5 * noise(x * 3.1, z * 3.1, d.seed + 4)
      const grass = below ? C.dark : t > 0.42 ? TONE.lip : t < -0.5 ? C.grass.clone().lerp(C.dark, 0.55) : C.grass
      const k = grass.clone().lerp(C.sand, step(m / 0.3))
      tp.push(x, landY(d, x, z), z)
      tc.push(k.r, k.g, k.b)
      // Water: pale in the shallows, deep in the middle, white where a fall lands
      const w = C.water.clone().lerp(C.foam, 0.35 * (1 - step((m - 0.35) / 0.3))).lerp(TONE.deep, step((m - 0.8) / 0.2)).lerp(C.foam, below && noise(x * 9, z * 9, d.seed) > -0.25 ? 0.95 : 0)
      wp.push(x, here - 0.07, z)
      wc.push(w.r, w.g, w.b)
    }
  for (let i = 0; i < NR; i++)
    for (let j = 0; j < NT; j++) {
      const [a, b, c, f] = [i * (NT + 1) + j, (i + 1) * (NT + 1) + j, (i + 1) * (NT + 1) + j + 1, i * (NT + 1) + j + 1]
      ti.push(a, b, c, a, c, f)
      if (Math.max(...[at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)].map(([x, z]) => wet(d, x, z))) > 0.2) wi.push(a, b, c, a, c, f)
    }
  const sheet = (pos: number[], cols: number[], idx: number[] | null, flat = false) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
    if (idx) geo.setIndex(idx)
    geo.computeVertexNormals()
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: flat }))
    m.castShadow = m.receiveShadow = true
    return m
  }
  const sea = sheet(wp, wc, wi)
  sea.castShadow = false
  g.add(sheet(tp, tc, ti), sea)

  // Cliffs and the rim are walls, built in bands from the top down: a pale grass lip that
  // hangs over in scallops, its dark underside, a band of earth, then rock in blocks
  const [vp, vc, fp, fc]: number[][] = [[], [], [], []]
  const quad = (pos: number[], cols: number[], a: number[], b: number[], c: number[], e: number[], k: THREE.Color, k2 = k) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...e)
    for (const col of [k, k, k2, k, k2, k2]) cols.push(col.r, col.g, col.b)
  }
  const rows = (e: End) => {
    const h = e.top - e.bot
    const lip = Math.min(0.14, h * 0.28)
    const earth = Math.min(0.24, h * 0.3)
    const sc = 0.05 * Math.abs(Math.sin(e.x * 8 + e.z * 6.2)) * Math.min(1, h / 0.4)
    const block = (k: number) => 0.045 * Math.round(2 * hash(Math.floor(e.x * 2.6 + k), Math.floor(e.z * 2.6 - k)))
    const rock = h - lip - earth
    return [
      [0.05, e.top + 0.012],
      [0.07, e.top - lip - sc],
      [0.02, e.top - lip - sc + 0.012],
      [0.03 + 0.5 * block(0), e.top - lip - earth - 0.03 * hash(Math.floor(e.x * 5), Math.floor(e.z * 5))],
      [0.05 + block(1), e.top - lip - earth - rock * 0.34],
      [0.07 + block(2), e.top - lip - earth - rock * 0.68],
      [0.09 + block(3), e.bot - 0.03],
    ].map(([off, y]) => [e.x + e.nx * off, y, e.z + e.nz * off])
  }
  const wall = (A: End, B: End, fallTo: (e: End) => number) => {
    if (Math.max(A.top - A.bot, B.top - B.bot) < 0.08) return
    const [ra, rb] = [rows(A), rows(B)]
    const falls = Math.min(A.wet, B.wet) > 0.3
    const mix = hash(Math.floor(A.x * 2.6), Math.floor(A.z * 2.6))
    const bands = [TONE.lip, TONE.under, mix > 0.5 ? TONE.earth : TONE.earthDark, C.rock.clone().lerp(C.rockDark, 0.15 + 0.3 * mix), C.rock.clone().lerp(C.rockDark, 0.45 + 0.3 * hash(mix, 2)), C.rockDark.clone().lerp(C.rock, 0.25 * hash(mix, 3))]
    for (let k = falls ? 2 : 0; k < 6; k++) quad(vp, vc, ra[k], ra[k + 1], rb[k + 1], rb[k], bands[k])
    if (!falls) return
    // Falling water hangs in front of the rock: white where it breaks, streaked below
    const pt = (e: End, y: number, off: number) => [e.x + e.nx * off, y, e.z + e.nz * off]
    const streak = hash(Math.floor(A.x * 9), Math.floor(A.z * 9)) > 0.45 ? C.foam : C.water.clone().lerp(C.foam, 0.35)
    const [ya, yb] = [A.top - 0.06, B.top - 0.06]
    const [ma, mb] = [ya - 0.16, yb - 0.16]
    quad(fp, fc, pt(A, ya, 0.03), pt(A, ma, 0.16), pt(B, mb, 0.16), pt(B, yb, 0.03), C.foam)
    quad(fp, fc, pt(A, ma, 0.16), pt(A, fallTo(A), 0.2), pt(B, fallTo(B), 0.2), pt(B, mb, 0.16), streak, streak.clone().lerp(C.water, 0.4))
  }
  const grad = (f: Sdf, x: number, z: number) => { const [gx, gz] = [f(x + 0.02, z) - f(x - 0.02, z), f(x, z + 0.02) - f(x, z - 0.02)]; const l = Math.hypot(gx, gz) || 1; return [gx / l, gz / l] }
  for (const l of d.levels) {
    if (l.soft) continue
    const f = edgeOf(d, l)
    // A sunk level has its high side outside: the wall then faces the other way
    const end = ([x, z]: P): End => { const [gx, gz] = grad(f, x, z); const flip = l.h < 0 ? -1 : 1; const [nx, nz] = [gx * flip, gz * flip]; return { x, z, nx, nz, top: ground(d, x - nx * 0.09, z - nz * 0.09), bot: ground(d, x + nx * 0.09, z + nz * 0.09), wet: wet(d, x, z) } }
    for (const [p, q] of contour(f)) {
      const [mx, mz] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      if (reach(d, mx, mz) > 0.985) continue
      wall(end(p), end(q), (e) => e.bot - 0.05)
    }
  }
  // The rim: the islet is a thick chunk of ground, cut sheer, then drawn down to a point
  const DEEP = -1.25
  const edge = (j: number): End => { const [x, z] = at(NR, j); const l = Math.hypot(x, z); const [ix, iz] = at(NR - 2, j); return { x, z, nx: x / l, nz: z / l, top: ground(d, ix, iz), bot: DEEP, wet: wet(d, x, z) } }
  for (let j = 0; j < NT; j++) wall(edge(j), edge(j + 1), (e) => e.top - 2.7 - 0.7 * hash(Math.floor(e.x * 9), Math.floor(e.z * 9)))
  const rings = [[1.03, DEEP - 0.03], [0.82, -1.9], [0.6, -2.5], [0.34, -3.1], [0.12, -3.6], [0, -3.85]]
  const NS = 28
  const under = (k: number, j: number) => {
    const t = ((j % NS) / NS) * Math.PI * 2
    const r = rim(t, d) * rings[k][0] * (k ? 0.82 + 0.36 * hash(j % NS, k + d.seed) : 1)
    return [Math.sin(t) * r * sx, rings[k][1] - (k ? 0.25 * hash(k, (j % NS) + d.seed) : 0), Math.cos(t) * r * sz]
  }
  for (let j = 0; j < NS; j++)
    for (let k = 0; k + 1 < rings.length; k++) quad(vp, vc, under(k, j), under(k + 1, j), under(k + 1, j + 1), under(k, j + 1), C.rockDark.clone().lerp(C.rock, 0.45 * hash(j + k * 7, d.seed)))
  // Loose rocks adrift below, broken off the underside
  for (let k = 0; k < 6; k++) {
    const t = hash(k, d.seed) * Math.PI * 2
    const far = 1.4 + 1.5 * hash(k, d.seed + 1)
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14 + 0.16 * hash(k, d.seed + 2), 0), new THREE.MeshLambertMaterial({ color: C.rockDark.clone().lerp(C.rock, 0.4 * hash(k, 5)), flatShading: true }))
    rock.position.set(Math.sin(t) * far, -1.9 - 1.3 * hash(k, d.seed + 3), Math.cos(t) * far)
    rock.rotation.set(k, k * 2, k * 3)
    g.add(rock)
  }
  const falls = sheet(fp, fc, null, true)
  falls.castShadow = false
  g.add(sheet(vp, vc, null, true), falls)
  // Ripples: thin pale arcs on still water
  for (const p of d.ponds)
    for (let k = 0; k < (p.r > 0.8 ? 5 : 2); k++) {
      const r = p.r * (p.isle ? 0.62 + 0.1 * k : 0.35 + 0.22 * k)
      const arc = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.028, 28, 1, hash(k, d.seed) * 6.28, 0.7 + hash(k, d.seed + 7)).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: C.foam, transparent: true, opacity: 0.75 }))
      arc.position.set(p.at[0], ground(d, p.at[0], p.at[1]) - 0.06, p.at[1])
      g.add(arc)
    }
  const marks = new THREE.Group()
  for (const [x, z, size] of d.plots) {
    const y = ground(d, x, z) + 0.03
    const disc = new THREE.Mesh(new THREE.CircleGeometry(SIZES[size], 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: [C.cream, C.gold, C.roof][size], transparent: true, opacity: 0.78, depthWrite: false }))
    const ring = new THREE.Mesh(new THREE.RingGeometry(SIZES[size] - 0.035, SIZES[size], 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a2620 }))
    disc.position.set(x, y, z)
    ring.position.set(x, y + 0.005, z)
    marks.add(disc, ring)
  }
  // The path: a row of dots along a smooth line through its points
  const line = new THREE.CatmullRomCurve3(d.path.map(([x, z]) => new THREE.Vector3(x, 0, z))).getSpacedPoints(Math.round(d.path.reduce((n, p, i) => n + (i ? Math.hypot(p[0] - d.path[i - 1][0], p[1] - d.path[i - 1][1]) : 0), 0) / 0.16))
  for (const p of line) {
    if (reach(d, p.x, p.z) > 1 || d.plots.some(([x, z, size]) => Math.hypot(p.x - x, p.z - z) < SIZES[size])) continue
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.05, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a2620, depthTest: false }))
    dot.position.set(p.x, ground(d, p.x, p.z) + 0.04, p.z)
    marks.add(dot)
  }
  g.add(marks)
  return { g, marks }
}

const [W, H] = [640, 600]
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setSize(W, H)
renderer.setPixelRatio(1.5)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
const shot = (g: THREE.Group, plan: boolean) => {
  const scene = new THREE.Scene()
  scene.background = C.sky.clone().lerp(new THREE.Color('white'), 0.25)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa68a, 1.9))
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.0)
  sun.position.set(-7, 9, 6)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 30 })
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.002
  scene.add(sun, g)
  const half = plan ? 4.3 : 4.5
  const cam = new THREE.OrthographicCamera((-half * W) / H, (half * W) / H, half, -half, 0.1, 200)
  if (plan) { cam.position.set(0, 40, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0) }
  else { cam.position.set(0, 30, 30); cam.lookAt(0, -0.6, 0) }
  renderer.render(scene, cam)
  return renderer.domElement.toDataURL('image/jpeg', 0.9)
}

const out = document.getElementById('out')!
const report: Record<string, string[]> = {}
designs.forEach((d, i) => {
  const bad = check(d)
  report[d.name] = bad
  const { g, marks } = build(d)
  const pics = [false, true].flatMap((on) => { marks.visible = on; return [shot(g, false), shot(g, true)] })
  const count = [2, 1, 0].map((s) => d.plots.filter((p) => p[2] === s).length)
  const fig = document.createElement('figure')
  fig.innerHTML = `<div class="views">${pics.map((src, k) => `<img class="${k < 2 ? 'bare' : 'marked'}" src="${src}" alt="${d.name}, ${k % 2 ? 'from above' : 'as the World shows it'}${k < 2 ? '' : ', places marked'}">`).join('')}</div>
<figcaption><b><span class="id">${i + 1}</span>${d.name}</b><em>${d.role}</em><span>${d.why}</span><span class="room">Level room for ${d.plots.length} Stage buildings along the path: ${count[0]} large, ${count[1]} medium${bad.length ? ' · CHECK FAILED: ' + bad.join('; ') : ''}</span></figcaption>`
  out.append(fig)
})
const big = document.getElementById('big') as HTMLDialogElement
out.addEventListener('click', (e) => { const t = e.target as HTMLElement; if (t.tagName === 'IMG') { big.querySelector('img')!.src = (t as HTMLImageElement).src; big.showModal() } })
big.addEventListener('click', () => big.close())
document.getElementById('mark')!.addEventListener('change', (e) => document.body.classList.toggle('show', (e.target as HTMLInputElement).checked))
;(window as any).report = report
;(window as any).done = true
