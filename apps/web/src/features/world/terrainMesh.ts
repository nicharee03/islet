import * as THREE from 'three'
import {
  type Design,
  ground,
  landY,
  noise,
  type P,
  reach,
  rim,
  type Sdf,
  SIZES,
  step,
  stretch,
  wet,
} from './terrain'
import type { readPalette } from './theme'

type Palette = ReturnType<typeof readPalette>

const hash = (a: number, b: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return v - Math.floor(v)
}
// The edge of a raised level, as it is used in ground()
const edgeOf =
  (d: Design, l: Design['levels'][number]): Sdf =>
  (x, z) =>
    l.in(x, z) + 0.2 * noise(x * 0.8, z * 0.8, d.seed)
// Where a field crosses zero, as short straight pieces (marching squares)
function contour(f: Sdf) {
  const [N, S] = [150, 3.4]
  const c = (2 * S) / N
  const v = Array.from({ length: (N + 1) * (N + 1) }, (_, k) =>
    f(-S + (k % (N + 1)) * c, -S + Math.floor(k / (N + 1)) * c),
  )
  const out: [P, P][] = []
  const PAIRS: number[][][] = [
    [],
    [[3, 0]],
    [[0, 1]],
    [[3, 1]],
    [[1, 2]],
    [
      [3, 0],
      [1, 2],
    ],
    [[0, 2]],
    [[3, 2]],
    [[2, 3]],
    [[2, 0]],
    [
      [0, 1],
      [2, 3],
    ],
    [[2, 1]],
    [[1, 3]],
    [[1, 0]],
    [[0, 3]],
    [],
  ]
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const q = [
        [i, j],
        [i + 1, j],
        [i + 1, j + 1],
        [i, j + 1],
      ].map(([a, b]) => ({
        x: -S + a * c,
        z: -S + b * c,
        f: v[b * (N + 1) + a],
      }))
      const bits = q.reduce((n, p, k) => n + (p.f < 0 ? 1 << k : 0), 0)
      const cut = (e: number): P => {
        const [a, b] = [q[e], q[(e + 1) % 4]]
        const t = a.f / (a.f - b.f)
        return [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t]
      }
      for (const [a, b] of PAIRS[bits]) out.push([cut(a), cut(b)])
    }
  return out
}

/**
 * The worn yard in front of each plot's door, leaning towards the next Stage. Yards, steps
 * and stones are all that marks the way: nothing is paved between them, the eye joins them.
 */
export const yards = (d: Design) =>
  d.plots.map(([x, z, size], i) => {
    const [nx, nz] = d.plots[Math.min(i + 1, d.plots.length - 1)]
    const l = Math.hypot(nx - x, nz - z) || 1
    // Doors face the eye, so the yard is in front, pulled part of the way to the next plot
    const [ux, uz] = [(0.7 * (nx - x)) / l, 1 + (0.7 * (nz - z)) / l]
    const far = (1.1 * SIZES[size]) / Math.hypot(ux, uz)
    return {
      x: x + ux * far,
      z: z + uz * far,
      r: 0.85 * SIZES[size],
      level: ground(d, x, z),
    }
  })

/** Stepping stones: where the path crosses water, clear of the rim. */
export function stones(d: Design): P[] {
  const out: P[] = []
  for (let i = 0; i + 1 < d.path.length; i++) {
    const [[ax, az], [bx, bz]] = [d.path[i], d.path[i + 1]]
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.22)
    for (let k = 0; k < n; k++) {
      const [x, z] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]
      if (wet(d, x, z) > 0.3 && reach(d, x, z) < 0.9) out.push([x, z])
    }
  }
  return out
}

type End = {
  x: number
  z: number
  nx: number
  nz: number
  top: number
  bot: number
  wet: number
}
/**
 * Draws one terrain design: its top as one smooth sheet in flat tones, its water, the cliffs
 * between its levels, the rim cut sheer and drawn down to a point, and loose rocks below.
 * Land and water only: what stands on it is added by the renderer.
 */
export function terrainMesh(d: Design, palette: Palette): THREE.Group {
  const C = {
    grass: palette.grass,
    dark: palette.grassDark,
    rock: palette.rock,
    rockDark: palette.rockDark,
    earth: palette.wood,
    sand: palette.path,
    water: palette.water,
    teal: palette.teal,
    foam: palette.cloud,
    cream: palette.cream,
  }
  const TONE = {
    lip: C.grass.clone().lerp(C.cream, 0.28),
    under: C.dark.clone().lerp(C.rockDark, 0.35),
    earth: C.earth.clone().lerp(C.sand, 0.15),
    earthDark: C.earth.clone().lerp(C.rockDark, 0.3),
    deep: C.teal.clone().lerp(C.water, 0.3),
    worn: C.grass.clone().lerp(C.sand, 0.55),
    stone: C.rock.clone().lerp(C.cream, 0.4),
  }
  const doors = yards(d)
  const g = new THREE.Group()
  // shortcut: a coarser sheet than the design page's 110 by 320, to keep triangles down with
  // many Islands; raise it if level edges look stepped up close.
  const [NR, NT] = [80, 240]
  const [sx, sz] = stretch(d)
  const at = (i: number, j: number): P => {
    const t = (j / NT) * Math.PI * 2
    const r = (i / NR) * rim(t, d)
    return [Math.sin(t) * r * sx, Math.cos(t) * r * sz]
  }
  // The top: one smooth sheet, coloured point by point in flat tones
  const [tp, tc, ti, wp, wc, wi]: number[][] = [[], [], [], [], [], []]
  for (let i = 0; i <= NR; i++)
    for (let j = 0; j <= NT; j++) {
      const [x, z] = at(i, j)
      const here = ground(d, x, z)
      const m = wet(d, x, z)
      const near = [
        [0.24, 0],
        [-0.24, 0],
        [0, 0.24],
        [0, -0.24],
        [0.17, -0.17],
        [-0.17, -0.17],
        [0.17, 0.17],
        [-0.17, 0.17],
      ].map(([dx, dz]) => ground(d, x + dx, z + dz) - here)
      const below = Math.max(...near) > 0.2
      // Grass in three flat tones, like paint: pale patches, the plain green, and a darker
      // green in the lee of a cliff
      const t =
        noise(x * 1.25, z * 1.25, d.seed + 9) +
        0.5 * noise(x * 3.1, z * 3.1, d.seed + 4)
      // How far into the nearest yard on its own level: under 1 is inside, with a ragged edge
      const yard = Math.min(
        ...doors.map((y) =>
          Math.abs(here - y.level) < 0.05
            ? (Math.hypot(x - y.x, z - y.z) +
                0.12 * noise(x * 2.3, z * 2.3, d.seed + 2)) /
              y.r
            : 9,
        ),
      )
      const grass = below
        ? C.dark
        : yard < 0.7
          ? TONE.worn
          : yard < 1 || t > 0.42
            ? TONE.lip
            : t < -0.5
              ? C.grass.clone().lerp(C.dark, 0.55)
              : C.grass
      const k = grass.clone().lerp(C.sand, step(m / 0.3))
      tp.push(x, landY(d, x, z), z)
      tc.push(k.r, k.g, k.b)
      // Water: pale in the shallows, deep in the middle, white where a fall lands
      const w = C.water
        .clone()
        .lerp(C.foam, 0.35 * (1 - step((m - 0.35) / 0.3)))
        .lerp(TONE.deep, step((m - 0.8) / 0.2))
        .lerp(C.foam, below && noise(x * 9, z * 9, d.seed) > -0.25 ? 0.95 : 0)
      wp.push(x, here - 0.07, z)
      wc.push(w.r, w.g, w.b)
    }
  for (let i = 0; i < NR; i++)
    for (let j = 0; j < NT; j++) {
      const [a, b, c, f] = [
        i * (NT + 1) + j,
        (i + 1) * (NT + 1) + j,
        (i + 1) * (NT + 1) + j + 1,
        i * (NT + 1) + j + 1,
      ]
      ti.push(a, b, c, a, c, f)
      if (
        Math.max(
          ...[at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)].map(
            ([x, z]) => wet(d, x, z),
          ),
        ) > 0.2
      )
        wi.push(a, b, c, a, c, f)
    }
  const sheet = (
    pos: number[],
    cols: number[],
    idx: number[] | null,
    flat = false,
  ) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
    if (idx) geo.setIndex(idx)
    geo.computeVertexNormals()
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        flatShading: flat,
      }),
    )
    m.castShadow = m.receiveShadow = true
    // Its colour is in its corners: a Dormant Island fades it as the renderer fades worn things
    m.material.userData.worn = true
    return m
  }
  const sea = sheet(wp, wc, wi)
  sea.castShadow = false
  // The top takes shadows but casts none: under the World's one wide sun it would shade
  // itself in stripes
  const top = sheet(tp, tc, ti)
  top.castShadow = false
  g.add(top, sea)

  // Cliffs and the rim are walls, built in bands from the top down: a pale grass lip that
  // hangs over in scallops, its dark underside, a band of earth, then rock in blocks
  const [vp, vc, fp, fc]: number[][] = [[], [], [], []]
  const quad = (
    pos: number[],
    cols: number[],
    a: number[],
    b: number[],
    c: number[],
    e: number[],
    k: THREE.Color,
    k2 = k,
  ) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...e)
    for (const col of [k, k, k2, k, k2, k2]) cols.push(col.r, col.g, col.b)
  }
  const rows = (e: End) => {
    const h = e.top - e.bot
    const lip = Math.min(0.14, h * 0.28)
    const earth = Math.min(0.24, h * 0.3)
    const sc =
      0.05 * Math.abs(Math.sin(e.x * 8 + e.z * 6.2)) * Math.min(1, h / 0.4)
    const block = (k: number) =>
      0.045 *
      Math.round(2 * hash(Math.floor(e.x * 2.6 + k), Math.floor(e.z * 2.6 - k)))
    const rock = h - lip - earth
    return [
      [0.05, e.top + 0.012],
      [0.07, e.top - lip - sc],
      [0.02, e.top - lip - sc + 0.012],
      [
        0.03 + 0.5 * block(0),
        e.top -
          lip -
          earth -
          0.03 * hash(Math.floor(e.x * 5), Math.floor(e.z * 5)),
      ],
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
    const bands = [
      TONE.lip,
      TONE.under,
      mix > 0.5 ? TONE.earth : TONE.earthDark,
      C.rock.clone().lerp(C.rockDark, 0.15 + 0.3 * mix),
      C.rock.clone().lerp(C.rockDark, 0.45 + 0.3 * hash(mix, 2)),
      C.rockDark.clone().lerp(C.rock, 0.25 * hash(mix, 3)),
    ]
    for (let k = falls ? 2 : 0; k < 6; k++)
      quad(vp, vc, ra[k], ra[k + 1], rb[k + 1], rb[k], bands[k])
    if (!falls) return
    // Falling water hangs in front of the rock: white where it breaks, streaked below
    const pt = (e: End, y: number, off: number) => [
      e.x + e.nx * off,
      y,
      e.z + e.nz * off,
    ]
    const streak =
      hash(Math.floor(A.x * 9), Math.floor(A.z * 9)) > 0.45
        ? C.foam
        : C.water.clone().lerp(C.foam, 0.35)
    const [ya, yb] = [A.top - 0.06, B.top - 0.06]
    const [ma, mb] = [ya - 0.16, yb - 0.16]
    quad(
      fp,
      fc,
      pt(A, ya, 0.03),
      pt(A, ma, 0.16),
      pt(B, mb, 0.16),
      pt(B, yb, 0.03),
      C.foam,
    )
    quad(
      fp,
      fc,
      pt(A, ma, 0.16),
      pt(A, fallTo(A), 0.2),
      pt(B, fallTo(B), 0.2),
      pt(B, mb, 0.16),
      streak,
      streak.clone().lerp(C.water, 0.4),
    )
  }
  const grad = (f: Sdf, x: number, z: number) => {
    const [gx, gz] = [
      f(x + 0.02, z) - f(x - 0.02, z),
      f(x, z + 0.02) - f(x, z - 0.02),
    ]
    const l = Math.hypot(gx, gz) || 1
    return [gx / l, gz / l]
  }
  for (const l of d.levels) {
    if (l.soft) continue
    const f = edgeOf(d, l)
    // A sunk level has its high side outside: the wall then faces the other way
    const end = ([x, z]: P): End => {
      const [gx, gz] = grad(f, x, z)
      const flip = l.h < 0 ? -1 : 1
      const [nx, nz] = [gx * flip, gz * flip]
      return {
        x,
        z,
        nx,
        nz,
        top: ground(d, x - nx * 0.09, z - nz * 0.09),
        bot: ground(d, x + nx * 0.09, z + nz * 0.09),
        wet: wet(d, x, z),
      }
    }
    for (const [p, q] of contour(f)) {
      const [mx, mz] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      if (reach(d, mx, mz) > 0.985) continue
      wall(end(p), end(q), (e) => e.bot - 0.05)
    }
  }
  // A low stone slab, `len` across (ax, az) and `deep` along the way
  const slab = (
    x: number,
    z: number,
    y: number,
    ax: number,
    az: number,
    len: number,
    deep: number,
  ) => {
    const c = (s: number, t: number, h = y) => [
      x + ax * len * s - az * deep * t,
      h,
      z + az * len * s + ax * deep * t,
    ]
    const top = [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)]
    quad(vp, vc, top[0], top[1], top[2], top[3], TONE.stone)
    top.forEach((p, k) => {
      const q = top[(k + 1) % 4]
      quad(
        vp,
        vc,
        p,
        q,
        [q[0], y - 0.1, q[2]],
        [p[0], y - 0.1, p[2]],
        TONE.stone.clone().lerp(C.rockDark, 0.4),
      )
    })
  }
  // Steps only where the ground steps: a few slabs up each grassy ramp
  for (const r of d.ramps ?? []) {
    const [dx, dz] = [r.to[0] - r.from[0], r.to[1] - r.from[1]]
    const l = Math.hypot(dx, dz)
    for (const t of [0.2, 0.4, 0.6, 0.8]) {
      const [x, z] = [r.from[0] + dx * t, r.from[1] + dz * t]
      slab(x, z, landY(d, x, z) + 0.035, -dz / l, dx / l, 0.3 * r.w, 0.05)
    }
  }
  // Stones only where the way crosses water
  stones(d).forEach(([x, z], k) => {
    const a = hash(k, d.seed) * 3
    slab(x, z, ground(d, x, z) - 0.04, Math.cos(a), Math.sin(a), 0.1, 0.08)
  })
  // The rim: the islet is a thick chunk of ground, cut sheer, then drawn down to a point
  const DEEP = -1.25
  const edge = (j: number): End => {
    const [x, z] = at(NR, j)
    const l = Math.hypot(x, z)
    const [ix, iz] = at(NR - 2, j)
    return {
      x,
      z,
      nx: x / l,
      nz: z / l,
      top: ground(d, ix, iz),
      bot: DEEP,
      wet: wet(d, x, z),
    }
  }
  for (let j = 0; j < NT; j++)
    wall(
      edge(j),
      edge(j + 1),
      (e) => e.top - 2.7 - 0.7 * hash(Math.floor(e.x * 9), Math.floor(e.z * 9)),
    )
  const rings = [
    [1.03, DEEP - 0.03],
    [0.82, -1.9],
    [0.6, -2.5],
    [0.34, -3.1],
    [0.12, -3.6],
    [0, -3.85],
  ]
  const NS = 28
  const under = (k: number, j: number) => {
    const t = ((j % NS) / NS) * Math.PI * 2
    const r =
      rim(t, d) * rings[k][0] * (k ? 0.82 + 0.36 * hash(j % NS, k + d.seed) : 1)
    return [
      Math.sin(t) * r * sx,
      rings[k][1] - (k ? 0.25 * hash(k, (j % NS) + d.seed) : 0),
      Math.cos(t) * r * sz,
    ]
  }
  for (let j = 0; j < NS; j++)
    for (let k = 0; k + 1 < rings.length; k++)
      quad(
        vp,
        vc,
        under(k, j),
        under(k + 1, j),
        under(k + 1, j + 1),
        under(k, j + 1),
        C.rockDark.clone().lerp(C.rock, 0.45 * hash(j + k * 7, d.seed)),
      )
  // Loose rocks adrift below, broken off the underside
  for (let k = 0; k < 6; k++) {
    const t = hash(k, d.seed) * Math.PI * 2
    const far = 1.4 + 1.5 * hash(k, d.seed + 1)
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.14 + 0.16 * hash(k, d.seed + 2), 0),
      new THREE.MeshLambertMaterial({
        color: C.rockDark.clone().lerp(C.rock, 0.4 * hash(k, 5)),
        flatShading: true,
      }),
    )
    rock.position.set(
      Math.sin(t) * far,
      -1.9 - 1.3 * hash(k, d.seed + 3),
      Math.cos(t) * far,
    )
    rock.rotation.set(k, k * 2, k * 3)
    g.add(rock)
  }
  const falls = sheet(fp, fc, null, true)
  falls.castShadow = false
  // Like the top, the walls cast no shadow, or they stripe themselves
  const walls = sheet(vp, vc, null, true)
  walls.castShadow = false
  g.add(walls, falls)
  // Ripples: thin pale arcs on still water
  for (const p of d.ponds)
    for (let k = 0; k < (p.r > 0.8 ? 5 : 2); k++) {
      const r = p.r * (p.isle ? 0.62 + 0.1 * k : 0.35 + 0.22 * k)
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(
          r,
          r + 0.028,
          28,
          1,
          hash(k, d.seed) * 6.28,
          0.7 + hash(k, d.seed + 7),
        ).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: C.foam,
          transparent: true,
          opacity: 0.75,
        }),
      )
      arc.position.set(p.at[0], ground(d, p.at[0], p.at[1]) - 0.06, p.at[1])
      g.add(arc)
    }
  return g
}
