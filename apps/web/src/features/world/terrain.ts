/**
 * The ground of an Island's Islet: its shape, levels, water, path and the level plot each
 * Stage building stands on. Ported from the terrain design in
 * `docs/prototypes/islet-terrain/terrain.ts`, which is the source: the designs and the maths
 * here are its own, unchanged. Nothing here draws: see terrainMesh.ts.
 */
// Terrain only: land and water. x is right, z is towards the eye, y is up.
export type P = [number, number]
export type Sdf = (x: number, z: number) => number
export type Design = {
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

/** An islet's radius before its design stretches it. */
export const R = 2.8
/** How far a plot reaches from its middle, by its size: small, medium, large. */
export const SIZES = [0.28, 0.42, 0.66]

const circle =
  (cx: number, cz: number, r: number): Sdf =>
  (x, z) =>
    Math.hypot(x - cx, z - cz) - r
// The side of a line: all points where (ax, az) . p > d
const half = (ax: number, az: number, d: number): Sdf => {
  const l = Math.hypot(ax, az)
  return (x, z) => d - (x * ax + z * az) / l
}
const both =
  (a: Sdf, b: Sdf): Sdf =>
  (x, z) =>
    Math.max(a(x, z), b(x, z))
export const step = (t: number) => {
  const u = Math.min(Math.max(t, 0), 1)
  return u * u * (3 - 2 * u)
}
const toLine = (x: number, z: number, pts: P[]) => {
  let best = Infinity
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[i + 1]
    const [dx, dz] = [bx - ax, bz - az]
    const t = Math.min(
      Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0),
      1,
    )
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t))
  }
  return best
}

// What is not in a shape, and a shape with a hole cut out of it
const not =
  (a: Sdf): Sdf =>
  (x, z) =>
    -a(x, z)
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
export const designs: Design[] = [
  {
    name: 'Cove and knoll',
    role: 'Small: 1 to 3 Stages',
    seed: 1,
    why: 'The path comes in at the front left across a low meadow, climbs a grassy ramp to one knoll at the back left, then runs down a long slope into the harbour cove at the back right. A spring behind the knoll falls into the cove and fills the dock pond, which spills off the rim.',
    shape: { sx: 0.8, sz: 0.8, lobes: [[0.05, 3, 1]] },
    levels: [
      { h: 0.2, in: not(coveA) },
      { h: 0.4, in: cut(circle(-0.75, -1.0, 1.0), coveA) },
    ],
    ramps: [
      { from: [-0.85, 0.35], to: [-0.75, -0.3], w: 0.5 },
      { from: [0.4, -0.75], to: [-0.2, -0.85], w: 0.45 },
    ],
    rivers: [
      {
        pts: [
          [-0.25, -1.75],
          [0.5, -1.65],
          [1.2, -1.45],
          [1.7, -1.25],
        ],
        w: 0.26,
      },
      {
        pts: [
          [1.7, -1.25],
          [2.4, -1.9],
        ],
        w: 0.36,
      },
    ],
    ponds: [
      { at: [-0.25, -1.75], r: 0.26 },
      { at: [1.7, -1.25], r: 0.45 },
    ],
    plots: [
      [-0.95, 1.05, 1],
      [-0.75, -0.95, 1],
      [0.95, -0.35, 1],
    ],
    path: [
      [-1.6, 1.7],
      [-0.9, 0.5],
      [-0.2, -0.85],
      [0.5, -0.7],
      [1.6, -0.6],
      [2.1, -0.4],
    ],
  },
  {
    name: 'Green ridge',
    role: 'Small: 1 to 3 Stages',
    seed: 2,
    why: 'A wide, shallow islet with no cliff on the way up: the ground swells gently into a ridge at the back, and the path walks straight over it. The stream runs down the far side of the ridge to the dock pond in a cove at the right end.',
    shape: { sx: 0.95, sz: 0.75, lobes: [[0.05, 2, 0.4]] },
    levels: [
      { h: 0.2, in: not(coveB) },
      { h: 0.45, in: cut(circle(-0.8, -1.25, 1.5), coveB), soft: 0.9 },
    ],
    rivers: [
      {
        pts: [
          [0.1, -1.55],
          [0.75, -1.15],
          [1.4, -0.95],
          [2.05, -0.7],
        ],
        w: 0.26,
      },
      {
        pts: [
          [2.05, -0.7],
          [3.0, -1.1],
        ],
        w: 0.36,
      },
    ],
    ponds: [
      { at: [0.1, -1.55], r: 0.25 },
      { at: [2.05, -0.7], r: 0.42 },
    ],
    plots: [
      [-1.5, 0.95, 1],
      [-0.8, -0.95, 1],
      [1.2, -0.05, 1],
    ],
    path: [
      [-2.2, 1.3],
      [-1.1, 0.4],
      [-0.3, -0.5],
      [0.6, -0.3],
      [1.8, 0.1],
      [2.5, 0.2],
    ],
  },
  {
    name: 'Three terraces',
    role: 'Medium: 4 to 6 Stages',
    seed: 3,
    why: 'The S in three steps. A sunk meadow at the front left holds the first two Stages. A ramp lifts the path to the terrace for the next two, and a second ramp to the top at the back left, the Stage before last. From there one long slope drops to the harbour cove. The stream springs on the top and takes two falls to the dock pond.',
    shape: { sx: 1.05, sz: 1.05, lobes: [[0.06, 3, 0.4]] },
    levels: [
      { h: 0.2, in: not(coveC) },
      { h: 0.3, in: cut(not(bowlC), coveC) },
      { h: 0.35, in: circle(-1.3, -1.2, 1.15) },
    ],
    ramps: [
      { from: [0.35, 1.55], to: [1.05, 1.2], w: 0.5 },
      { from: [-0.05, -0.35], to: [-0.65, -0.75], w: 0.5 },
      { from: [0.75, -1.2], to: [-0.5, -1.2], w: 0.45 },
    ],
    rivers: [
      {
        pts: [
          [-0.9, -2.05],
          [0.0, -2.05],
          [0.9, -1.95],
          [2.0, -1.85],
        ],
        w: 0.26,
      },
      {
        pts: [
          [2.0, -1.85],
          [2.9, -2.6],
        ],
        w: 0.38,
      },
    ],
    ponds: [
      { at: [-0.9, -2.05], r: 0.26 },
      { at: [2.0, -1.85], r: 0.45 },
    ],
    plots: [
      [-1.7, 1.0, 1],
      [-0.3, 1.9, 1],
      [1.6, 0.9, 1],
      [0.3, -0.1, 1],
      [-1.4, -1.1, 2],
      [1.25, -1.05, 1],
    ],
    path: [
      [-2.4, 1.7],
      [-1.0, 1.5],
      [0.35, 1.55],
      [1.05, 1.2],
      [1.0, 0.3],
      [-0.05, -0.35],
      [-0.65, -0.75],
      [-0.5, -1.2],
      [0.75, -1.2],
      [1.9, -1.0],
      [2.6, -0.9],
    ],
  },
  {
    name: 'Long bank',
    role: 'Medium: 4 to 6 Stages',
    seed: 4,
    why: 'A wide islet. The low meadow at the front left is a bowl under a curved bank; the path climbs out of it at the front, sweeps round the right end, and doubles back up to a broad top in the middle of the back. The spring on the top runs along the back rim and falls twice on its way to the dock pond.',
    shape: { sx: 1.2, sz: 0.9, lobes: [[0.05, 2, 1.2]] },
    levels: [
      { h: 0.2, in: not(coveD) },
      { h: 0.3, in: cut(not(bowlD), coveD) },
      { h: 0.35, in: circle(-0.6, -1.1, 1.3) },
    ],
    ramps: [
      { from: [-0.35, 1.3], to: [0.2, 1.3], w: 0.5 },
      { from: [0.7, -0.05], to: [0.15, -0.5], w: 0.5 },
      { from: [1.15, -1.0], to: [0.45, -1.05], w: 0.45 },
    ],
    rivers: [
      {
        pts: [
          [0.05, -1.75],
          [0.8, -1.65],
          [1.6, -1.6],
          [2.5, -1.5],
        ],
        w: 0.26,
      },
      {
        pts: [
          [2.5, -1.5],
          [3.4, -2.0],
        ],
        w: 0.38,
      },
    ],
    ponds: [
      { at: [0.05, -1.75], r: 0.26 },
      { at: [2.5, -1.5], r: 0.45 },
    ],
    plots: [
      [-2.15, 0.8, 1],
      [-1.1, 1.4, 1],
      [0.6, 1.35, 1],
      [1.6, 0.7, 1],
      [-0.8, -0.9, 2],
      [1.75, -0.9, 1],
    ],
    path: [
      [-3.1, 1.2],
      [-1.8, 0.85],
      [-0.35, 0.95],
      [0.2, 0.95],
      [1.1, 0.6],
      [0.7, -0.05],
      [0.15, -0.5],
      [0.45, -1.05],
      [1.15, -1.0],
      [2.4, -0.7],
      [3.1, -0.5],
    ],
  },
  {
    name: 'Bowl, shelf and summit',
    role: 'Large: 7 or 8 Stages',
    seed: 5,
    why: 'Four levels, each with a job. Two Stages in the sunk meadow, two on the front shelf, two on the wide middle terrace where the path turns back, and the Stage before last alone on the summit at the back left. A long slope then drops to the harbour. The stream leaves the summit along the back rim in two falls. On the left the terraces end together in one tall rock face.',
    shape: { sx: 1.4, sz: 1.2, lobes: [[0.05, 3, 0.9]] },
    levels: [
      { h: 0.15, in: not(coveE) },
      { h: 0.2, in: cut(not(bowlE), coveE) },
      { h: 0.2, in: cut(cut(half(0, -1, -1.05), bowlE), coveE) },
      { h: 0.25, in: circle(-1.3, -1.1, 1.2) },
    ],
    ramps: [
      { from: [-0.85, 2.2], to: [-0.2, 2.25], w: 0.5 },
      { from: [2.2, 1.4], to: [2.35, 0.75], w: 0.5 },
      { from: [0.0, -0.45], to: [-0.5, -0.7], w: 0.5 },
      { from: [1.2, -1.5], to: [-0.3, -1.4], w: 0.45 },
    ],
    rivers: [
      {
        pts: [
          [-0.9, -2.05],
          [0.0, -2.2],
          [1.2, -2.3],
          [2.7, -2.2],
        ],
        w: 0.28,
      },
      {
        pts: [
          [2.7, -2.2],
          [3.6, -2.9],
        ],
        w: 0.4,
      },
    ],
    ponds: [
      { at: [-0.9, -2.05], r: 0.27 },
      { at: [2.7, -2.2], r: 0.5 },
    ],
    plots: [
      [-2.6, 1.1, 1],
      [-1.5, 2.0, 1],
      [0.2, 2.2, 1],
      [1.5, 1.9, 1],
      [2.6, 0.2, 1],
      [0.8, -0.1, 2],
      [-1.4, -1.05, 2],
      [1.8, -1.5, 1],
    ],
    path: [
      [-3.4, 1.6],
      [-2.1, 1.7],
      [-0.85, 2.6],
      [-0.2, 2.65],
      [0.9, 2.6],
      [2.2, 1.4],
      [2.35, 0.75],
      [1.8, 0.4],
      [0.0, -0.45],
      [-0.5, -0.7],
      [-0.3, -1.4],
      [1.2, -1.5],
      [2.7, -1.2],
      [3.5, -0.9],
    ],
  },
  {
    name: 'Pool and isle',
    role: 'Large: 7 or 8 Stages',
    seed: 3,
    why: 'A pool with a small isle sits in the middle and the path makes its S round it. Four Stages ring the front shore, facing the water. A ramp at the right climbs to the terrace behind the pool for the next two, and a second ramp to the knoll at the back, the Stage before last. From there a slope drops to the harbour. A spring on the terrace falls into the pool, and the pool spills off the front.',
    shape: { sx: 1.3, sz: 1.25, lobes: [[0.05, 3, 0.4]] },
    levels: [
      { h: 0.15, in: not(coveF) },
      { h: 0.3, in: cut(half(0, -1, 0.1), coveF) },
      { h: 0.3, in: circle(-0.4, -2.4, 1.08) },
    ],
    ramps: [
      { from: [2.3, 0.3], to: [2.35, -0.4], w: 0.5 },
      { from: [-1.6, -1.9], to: [-1.15, -2.1], w: 0.45 },
      { from: [1.4, -2.25], to: [0.4, -2.4], w: 0.45 },
    ],
    rivers: [
      {
        pts: [
          [-0.3, -0.8],
          [-0.15, -0.3],
          [-0.1, 0.2],
        ],
        w: 0.28,
      },
      {
        pts: [
          [0.05, 1.9],
          [0.1, 3.9],
        ],
        w: 0.32,
      },
      {
        pts: [
          [2.65, -2.4],
          [3.4, -3.0],
        ],
        w: 0.38,
      },
    ],
    ponds: [
      { at: [-0.3, -0.8], r: 0.28 },
      { at: [0, 1.0], r: 1.0, isle: 0.42 },
      { at: [2.65, -2.4], r: 0.45 },
    ],
    plots: [
      [-2.3, 1.3, 1],
      [-1.2, 2.4, 1],
      [1.1, 2.4, 1],
      [2.3, 1.2, 1],
      [1.0, -1.0, 1],
      [-1.7, -1.1, 2],
      [-0.4, -2.45, 2],
      [1.9, -1.8, 1],
    ],
    path: [
      [-3.1, 1.9],
      [-1.8, 1.9],
      [0.05, 2.5],
      [1.8, 1.9],
      [2.3, 0.3],
      [2.35, -0.4],
      [1.7, -0.6],
      [-0.8, -1.0],
      [-1.6, -1.9],
      [-1.15, -2.1],
      [0.4, -2.4],
      [1.4, -2.25],
      [2.7, -1.6],
      [3.4, -1.2],
    ],
  },
]

export const noise = (x: number, z: number, s: number) =>
  Math.sin(x * 2.1 + s) * Math.cos(z * 1.7 + s * 1.3) * 0.5 +
  Math.sin(x * 4.3 - s) * Math.sin(z * 3.9 + s) * 0.25
export const rim = (t: number, d: Design) =>
  R *
  (1 +
    (
      d.shape?.lobes ?? [
        [0.06, 2, d.seed],
        [0.05, 3, 2 * d.seed],
      ]
    ).reduce((sum, [amp, n, where]) => sum + amp * Math.sin(n * t + where), 0) +
    0.03 * Math.sin(5 * t + 3 * d.seed))
export const stretch = (d: Design) => [d.shape?.sx ?? 1, d.shape?.sz ?? 1]
// How far out a point is: 0 at the middle, 1 on the rim
export const reach = (d: Design, x: number, z: number) => {
  const [sx, sz] = stretch(d)
  return Math.hypot(x / sx, z / sz) / rim(Math.atan2(x / sx, z / sz), d)
}
// How high the ground is before water cuts into it
const steps = (d: Design, x: number, z: number) =>
  d.levels.reduce(
    (y, l) =>
      y +
      1.45 *
        l.h *
        step(
          0.5 -
            (l.in(x, z) + 0.2 * noise(x * 0.8, z * 0.8, d.seed)) /
              (l.soft ?? 0.05),
        ),
    0,
  )
export const ground = (d: Design, x: number, z: number) => {
  let y = steps(d, x, z)
  for (const r of d.ramps ?? []) {
    const [dx, dz] = [r.to[0] - r.from[0], r.to[1] - r.from[1]]
    const t = Math.min(
      Math.max(
        ((x - r.from[0]) * dx + (z - r.from[1]) * dz) / (dx * dx + dz * dz),
        0,
      ),
      1,
    )
    const off = Math.hypot(x - r.from[0] - dx * t, z - r.from[1] - dz * t)
    const [lo, hi] = [steps(d, ...r.from), steps(d, ...r.to)]
    // Its sides ease into the ground as grassy banks
    y += (lo + (hi - lo) * t - y) * step((r.w / 2 + 0.1 - off) / 0.2)
  }
  return y
}
// 1 in water, 0 on land, between on the bank
export const wet = (d: Design, x: number, z: number) => {
  let m = 0
  for (const r of d.rivers)
    m = Math.max(m, step((r.w / 2 + 0.05 - toLine(x, z, r.pts)) / 0.1))
  for (const p of d.ponds) {
    const far = Math.hypot(x - p.at[0], z - p.at[1])
    const pool = step(
      (p.r + 0.05 - far - 0.05 * noise(x * 2, z * 2, d.seed)) / 0.1,
    )
    m = Math.max(m, p.isle ? Math.min(pool, step((far - p.isle) / 0.1)) : pool)
  }
  return m
}
export const landY = (d: Design, x: number, z: number) =>
  ground(d, x, z) - 0.18 * wet(d, x, z)

// Each plot must be level, dry, inside the rim and clear of the others
export function check(d: Design) {
  const bad: string[] = []
  d.plots.forEach(([x, z, size], i) => {
    const r = SIZES[size]
    const spots = [
      [x, z],
      ...Array.from({ length: 12 }, (_, k) => [
        x + Math.cos(k * 0.5236) * r,
        z + Math.sin(k * 0.5236) * r,
      ]),
    ]
    const ys = spots.map(([px, pz]) => ground(d, px, pz))
    if (Math.max(...ys) - Math.min(...ys) > 0.03)
      bad.push(
        `${i} not level (${(Math.max(...ys) - Math.min(...ys)).toFixed(2)})`,
      )
    if (spots.some(([px, pz]) => wet(d, px, pz) > 0)) bad.push(`${i} in water`)
    if (spots.some(([px, pz]) => reach(d, px, pz) > 0.95))
      bad.push(`${i} off the rim`)
    d.plots.forEach(([ox, oz, os], j) => {
      if (j > i && Math.hypot(ox - x, oz - z) < r + SIZES[os] + 0.06)
        bad.push(`${i} touches ${j}`)
    })
  })
  // The ground climbs Stage by Stage, tops out at the Stage before last, then drops to the harbour
  const ys = d.plots.map(([x, z]) => ground(d, x, z))
  ys.slice(0, -1).forEach((y, i) => {
    if (i && y < ys[i - 1] - 0.01) bad.push(`${i} lower than ${i - 1}`)
  })
  if (ys[ys.length - 1] > Math.min(...ys) + 0.01)
    bad.push('dock house is not on the lowest ground')
  if (
    !d.ponds.some(
      (p) =>
        Math.hypot(
          p.at[0] - d.plots[d.plots.length - 1][0],
          p.at[1] - d.plots[d.plots.length - 1][1],
        ) <
        p.r + 0.75,
    )
  )
    bad.push('dock house has no pond')
  const [a, b] = [d.path[0], d.path[d.path.length - 1]]
  if (!(a[0] < 0 && a[1] > 0 && b[0] > 0 && b[1] < a[1]))
    bad.push('path is not in at the front left, out at the right')
  return bad
}
