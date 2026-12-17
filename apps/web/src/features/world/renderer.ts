import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { isletSpan, trailStones, type World } from './describeWorld'
import { designs, ground as groundAt } from './terrain'
import { terrainMesh } from './terrainMesh'
import { buildingStyle, createTheme, readPalette, type Part } from './theme'

/** A label drawn as HTML over the canvas, kept over its point in the World, and on its Island. */
/** How far behind an Islet's back rim the frame keeps clear, for the Island's name over it. */
const NAME_ROOM = 3

export type Label = {
  el: HTMLElement
  x: number
  y: number
  z: number
  /** Left out for a label on Home, which never moves. */
  trackerId?: number
  /** Pixels to lift the label on screen, so stacked labels stay apart from any angle. */
  lift?: number
}

type Options = {
  /** Called when an Islet's ground is clicked. */
  onIsland: (trackerId: number) => void
  /** Called when a Stage building is clicked, with its Stage. */
  onZone: (trackerId: number, stageId: number) => void
  /** Called when an Island is dropped somewhere new, with where it now sits. */
  onMoveIsland: (trackerId: number, at: { x: number; z: number }) => void
}

const OFFSET = new THREE.Vector3(0, 30, 30)
/**
 * How many world units the view takes in when it is on one Island, for an Islet of a given
 * span. Across, the Islet rim to rim, so a narrow screen is filled and Stage names stand
 * apart; down, the Islet as the tilted camera sees it, with sea above and below, where its
 * name and its Board link go.
 */
const isletView = (span: { x: number; z: number }) => ({
  across: span.x + 0.6,
  down: span.z * 0.75 + 4.5,
})

/** Draws a World description with three.js. It never sees Trackers, only the description. */
export function renderWorld(
  container: HTMLElement,
  world: World,
  labels: Label[],
  { onIsland, onZone, onMoveIsland }: Options,
) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.domElement.setAttribute('aria-hidden', 'true')
  container.prepend(renderer.domElement)

  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xfff6e6, 0x8a7a72, 1.6))
  const sun = new THREE.DirectionalLight(0xfff0d6, 2)
  sun.position.set(20, 50, 15)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, {
    left: -50,
    right: 50,
    top: 50,
    bottom: -50,
  })
  scene.add(sun)

  const palette = readPalette(container)
  const theme = createTheme(palette)
  // The ground of each terrain design in use, built once
  const grounds = new Map<number, THREE.Group>()
  const islands: THREE.Group[] = []
  const hits: THREE.Object3D[] = []
  world.islands.forEach((island, i) => {
    const g = new THREE.Group()
    // One Islet to an Island: the ground of its terrain design. Islands of one design share
    // its shapes
    const design = designs[island.design]
    if (!grounds.has(island.design))
      grounds.set(island.design, terrainMesh(design, palette))
    const islet = grounds.get(island.design)!.clone()
    // The boat, moored on the harbour's pond: the one by the last Stage's plot, on the side
    // away from the dock house
    const [px, pz] = design.plots[design.plots.length - 1]
    const pond = design.ponds.reduce((best, p) =>
      Math.hypot(p.at[0] - px, p.at[1] - pz) <
      Math.hypot(best.at[0] - px, best.at[1] - pz)
        ? p
        : best,
    )
    const away = Math.atan2(pond.at[0] - px, pond.at[1] - pz)
    const boat = theme.boat()
    boat.scale.setScalar(pond.r * 1.6)
    boat.position.set(
      pond.at[0] + Math.sin(away) * pond.r * 0.25,
      groundAt(design, pond.at[0], pond.at[1]) - 0.03,
      pond.at[1] + Math.cos(away) * pond.r * 0.25,
    )
    boat.rotation.y = away
    islet.add(boat)
    islet.position.set(island.x, island.y, island.z)
    islet.traverse((o) => (o.userData.trackerId = island.trackerId))
    hits.push(islet)
    g.add(islet)
    g.userData.phase = i * 1.3
    g.userData.trackerId = island.trackerId
    islands.push(g)
    scene.add(g)
  })

  // Home stays put: it isn't dragged and doesn't bob, so it's never in the way.
  const homeIslet = theme.home(world.home.tier)
  homeIslet.scale.setScalar(1.3)
  homeIslet.position.set(world.home.x, world.home.y, world.home.z)
  scene.add(homeIslet)

  // Each kind of thing in one draw call per Island. Each sits on its Islet, so it bobs with
  // its Island. `stageIds`, when given, makes the things Stage buildings that can be chosen.
  const instanced = (
    parent: THREE.Object3D,
    parts: Part[],
    at: {
      x: number
      y: number
      z: number
      stageId?: number
      scale?: number
    }[],
  ) => {
    if (!at.length) return
    const m = new THREE.Matrix4()
    for (const { geometry, material } of parts) {
      const mesh = new THREE.InstancedMesh(geometry, material, at.length)
      at.forEach((p, k) =>
        mesh.setMatrixAt(
          k,
          m
            .makeScale(p.scale ?? 1, p.scale ?? 1, p.scale ?? 1)
            .setPosition(p.x, p.y, p.z),
        ),
      )
      mesh.castShadow = mesh.receiveShadow = true
      if (at[0].stageId !== undefined) {
        mesh.userData.trackerId = parent.userData.trackerId
        mesh.userData.stageIds = at.map((p) => p.stageId)
        hits.push(mesh)
      }
      parent.add(mesh)
    }
  }
  instanced(scene, theme.homeDetail, world.home.details)
  world.islands.forEach((island, i) => {
    // One building to a Stage, built up by the Stage's place. Each takes the next of its
    // tier's designs, so neighbours look different; the last Stage's is the dock house
    const stages = island.zones.map((zone, k) => ({ ...zone, k }))
    theme.buildings[buildingStyle(island.trackerId)].forEach((designs, tier) =>
      designs.forEach((parts, d) =>
        instanced(
          islands[i],
          parts,
          stages.filter(
            (z) => !z.last && z.tier === tier && z.k % designs.length === d,
          ),
        ),
      ),
    )
    theme.dock.forEach((parts, tier) =>
      instanced(
        islands[i],
        parts,
        stages.filter((z) => z.last && z.tier === tier),
      ),
    )
    instanced(islands[i], theme.detail, island.details)
  })

  // Dormant Islands rest: faded toward the mist, and still.
  const mist = new THREE.Color(0x9aa3ab)
  const fadedMaterials: THREE.Material[] = []
  world.islands.forEach((island, i) => {
    if (!island.dormant) return
    islands[i].userData.dormant = true
    islands[i].traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      const faded = (m: THREE.Material) => {
        const c = m.clone() as THREE.MeshStandardMaterial
        if (m.userData.worn) {
          // Its colour is in its corners, not in `color`: dim those and add the mist as light
          c.color.setScalar(0.32)
          c.emissive = mist.clone().multiplyScalar(0.55)
        } else {
          c.color?.lerp(mist, 0.7)
          c.emissive?.multiplyScalar(0.2)
        }
        fadedMaterials.push(c)
        return c
      }
      o.material = Array.isArray(o.material)
        ? o.material.map(faded)
        : faded(o.material)
    })
  })

  // A trail of lily pads from Home to each Island, laid again whenever its Island moves.
  // They lie still on the sea: they don't bob with the Island.
  const trails = world.trails.map(() => {
    const g = new THREE.Group()
    scene.add(g)
    return g
  })
  const fadedStone = new Map<THREE.Material, THREE.Material>()
  const layTrail = (i: number, stones = world.trails[i].stones) => {
    const g = trails[i]
    for (const old of [...g.children]) {
      ;(old as THREE.Mesh).geometry.dispose()
      g.remove(old)
    }
    stones.forEach((p, k) => {
      const s = theme.stone(world.trails[i].trackerId * 7 + k * 3)
      if (world.trails[i].dormant) {
        const m = s.material as THREE.MeshToonMaterial
        if (!fadedStone.has(m)) {
          const c = m.clone()
          c.color.lerp(mist, 0.7)
          fadedStone.set(m, c)
          fadedMaterials.push(c)
        }
        s.material = fadedStone.get(m)!
      }
      s.scale.setScalar(0.75)
      s.position.set(p.x, p.y, p.z)
      s.receiveShadow = true
      g.add(s)
    })
  }
  trails.forEach((_, i) => layTrail(i))
  const followTrail = (island: THREE.Group) => {
    const i = islands.indexOf(island)
    layTrail(i, trailStones(world.home, world.islands[i], island.position))
  }

  // Frame the whole World
  // A boat that has left its harbour is not part of the frame: taken off while measuring
  const adrift: [THREE.Object3D, THREE.Object3D][] = []
  for (const g of islands)
    g.traverse((o) => {
      if (o.userData.adrift && o.parent) adrift.push([o, o.parent])
    })
  adrift.forEach(([o]) => o.removeFromParent())
  const box = new THREE.Box3().setFromObject(homeIslet)
  islands.forEach((g) => box.expandByObject(g))
  // Room for each Island's name, which floats over its back rim
  for (const island of world.islands)
    box.expandByPoint(
      new THREE.Vector3(
        island.x,
        island.y,
        island.z - isletSpan(island.design).z / 2 - NAME_ROOM,
      ),
    )
  adrift.forEach(([o, parent]) => parent.add(o))
  const clouds = theme.clouds(box)
  // Clouds stay white: no islet's shadow falls on them
  clouds.traverse((o) => (o.receiveShadow = false))
  scene.add(clouds)

  // A koi swims round every Islet, off its rim and just below its grass. It rides on the Island, so it moves and bobs with it.
  // No two swim alike: each has its own way round, its own pace and its own reach
  const koi = world.islands.flatMap((island, i) => {
    if (island.dormant) return []
    const fish = theme.koi(island.trackerId)
    islands[i].add(fish)
    const phase = island.trackerId * 2.4
    const own = (n: number) => (Math.sin(phase * n) + 1) / 2
    return [
      {
        fish,
        x: island.x,
        y: island.y - 1.1,
        z: island.z,
        // Clear of the rim all the way round
        far:
          Math.max(isletSpan(island.design).x, isletSpan(island.design).z) / 2,
        phase,
        way: island.trackerId % 2 ? -1 : 1,
        pace: 0.8 + 0.5 * own(1.7),
        reach: 0.35 + 0.35 * own(2.9),
        // Where it points, how far through its tail beat it is, and when that was
        heading: NaN,
        beat: phase,
        then: 0,
      },
    ]
  })
  // Not a steady circle. A koi dashes, eases off and now and then turns back the way it
  // came; it swings out wide and cuts in close, and rises and sinks
  const course = (ms: number, k: (typeof koi)[number]) => {
    const t = ms * k.pace
    const a = k.phase + k.way * (t / 6000 + 0.9 * Math.sin(t / 3100 + k.phase))
    const r = k.far + 0.6 + k.reach * Math.sin(t / 1700 + k.phase * 1.7)
    return [
      k.x + Math.sin(a) * r,
      k.y + 0.3 * Math.sin(t / 2100 + k.phase) + 0.15 * Math.sin(a * 2.3),
      k.z + Math.cos(a) * r,
    ]
  }
  const swim = (ms: number) =>
    koi.forEach((k) => {
      const [x, y, z] = course(ms, k)
      const [nx, ny, nz] = course(ms + 60, k)
      const dt = ms - k.then
      k.then = ms
      k.fish.position.set(x, y, z)
      // How fast it goes, against its usual pace: about 0.2 in a glide, 2 in a dash
      const flat = Math.hypot(nx - x, nz - z)
      const speed = Math.min(Math.max(flat / 60 / 0.0007, 0.2), 2)
      // Its nose follows its course, but it cannot spin on the spot: it comes round
      if (flat > 0.003) {
        const to = Math.atan2(z - nz, nx - x)
        const turn = Math.atan2(
          Math.sin(to - k.heading),
          Math.cos(to - k.heading),
        )
        k.heading = Number.isNaN(k.heading)
          ? to
          : k.heading + turn * Math.min(1, dt / 220)
      }
      // The tail drives it: a fast, wide beat in a dash, a slow, small one in a glide. The
      // fin trails the rear, so a wave runs down the body
      k.beat += (dt / 300) * (0.4 + speed)
      const wide = 0.35 + 0.65 * (speed / 2)
      k.fish.rotation.set(
        0,
        (Number.isNaN(k.heading) ? 0 : k.heading) -
          Math.sin(k.beat) * 0.09 * wide,
        Math.atan2(ny - y, flat || 1),
      )
      const [rear, tail] = k.fish.userData.sway as THREE.Object3D[]
      rear.rotation.y = Math.sin(k.beat) * 0.42 * wide
      tail.rotation.y = Math.sin(k.beat - 0.9) * 0.6 * wide
    })
  swim(0)
  const centre = box.getCenter(new THREE.Vector3())
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500)
  const controls = new OrbitControls(camera, renderer.domElement)
  Object.assign(controls, {
    enableDamping: !calm,
    // Drag turns the World all the way round; the tilt stays above the horizon so it never flips under.
    minPolarAngle: 0.15,
    maxPolarAngle: Math.PI * 0.42,
    screenSpacePanning: true,
    minZoom: 0.5,
    // Close enough to fill the view with one Islet, however wide the World has grown
    maxZoom: 8,
    zoomToCursor: true,
  })
  const home = () => {
    controls.target.copy(centre)
    camera.position.copy(centre).add(OFFSET)
    camera.zoom = 1
    camera.updateProjectionMatrix()
  }

  const size = () => {
    const w = container.clientWidth
    const h = container.clientHeight
    renderer.setSize(w, h)
    const span = box.getSize(new THREE.Vector3())
    // Tilted 45°, so depth shrinks on screen by about 0.7
    const half = Math.max((span.z * 0.75 + 6) / 2, (span.x + 4) / 2 / (w / h))
    Object.assign(camera, {
      left: (-half * w) / h,
      right: (half * w) / h,
      top: half,
      bottom: -half,
    })
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(size)
  observer.observe(container)
  size()
  home()

  const byTracker = new Map(islands.map((g) => [g.userData.trackerId, g]))
  const anchorOf = new Map(world.islands.map((i) => [i.trackerId, i]))
  // The Island's group is offset from where the description put it; its new anchor adds that.
  const anchor = (g: THREE.Group) => {
    const a = anchorOf.get(g.userData.trackerId)!
    return { x: a.x + g.position.x, z: a.z + g.position.z }
  }

  // Dragging an Islet, by its ground or a building, moves its Island. A click without moving
  // chooses the Stage building under it, or else the Island; dragging the sea pans.
  const ray = new THREE.Raycaster()
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  const point = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect()
    ray.setFromCamera(
      new THREE.Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      ),
      camera,
    )
    return ray.ray.intersectPlane(ground, new THREE.Vector3())
  }
  let down: {
    x: number
    y: number
    island: THREE.Group | null
    stageId: number | undefined
    from: THREE.Vector3 | null
    start: THREE.Vector3
  } | null = null
  const onDown = (e: PointerEvent) => {
    const from = point(e)
    const hit = ray.intersectObjects(hits, true)[0]
    const island = hit ? byTracker.get(hit.object.userData.trackerId)! : null
    if (island) {
      controls.enabled = false
      renderer.domElement.setPointerCapture(e.pointerId)
    }
    down = {
      x: e.clientX,
      y: e.clientY,
      island,
      stageId: hit?.object.userData.stageIds?.[hit.instanceId ?? -1],
      from,
      start: island ? island.position.clone() : new THREE.Vector3(),
    }
  }
  const onMove = (e: PointerEvent) => {
    if (!down?.island || !down.from) return
    const to = point(e)
    if (!to) return
    down.island.position.x = down.start.x + to.x - down.from.x
    down.island.position.z = down.start.z + to.z - down.from.z
    followTrail(down.island)
  }
  const onUp = (e: PointerEvent) => {
    const was = down
    down = null
    controls.enabled = true
    if (!was?.island) return
    if (Math.hypot(e.clientX - was.x, e.clientY - was.y) > 5)
      onMoveIsland(was.island.userData.trackerId, anchor(was.island))
    // A Dormant Island rests: its buildings open nothing, and choosing it shows it
    else if (was.stageId === undefined || was.island.userData.dormant)
      onIsland(was.island.userData.trackerId)
    else onZone(was.island.userData.trackerId, was.stageId)
  }
  // Capture runs before OrbitControls' own listener, so grabbing an Island never starts a pan.
  renderer.domElement.addEventListener('pointerdown', onDown, true)
  renderer.domElement.addEventListener('pointermove', onMove)
  renderer.domElement.addEventListener('pointerup', onUp)

  const v = new THREE.Vector3()
  renderer.setAnimationLoop((ms) => {
    if (!calm)
      islands.forEach((g) => {
        if (!g.userData.dormant)
          g.position.y = Math.sin(ms / 1600 + g.userData.phase) * 0.15
      })
    if (!calm) swim(ms)
    controls.update()
    renderer.render(scene, camera)
    const w = container.clientWidth
    const h = container.clientHeight
    for (const label of labels) {
      const g = byTracker.get(label.trackerId)
      v.set(
        label.x + (g?.position.x ?? 0),
        label.y,
        label.z + (g?.position.z ?? 0),
      ).project(camera)
      label.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, calc(-100% - ${label.lift ?? 0}px))`
    }
  })

  return {
    /** Centres the view on Home or one Island and zooms in on it: an Island's Islet fills the view, so its Stage buildings and their names stand apart. */
    focus(trackerId: number | 'home') {
      const g =
        trackerId === 'home'
          ? homeIslet
          : islands[world.islands.findIndex((i) => i.trackerId === trackerId)]
      if (!g) return
      const island = world.islands.find((i) => i.trackerId === trackerId)
      // An Islet is centred on its ground, where it is now, not on the rock that hangs under it
      const c = island
        ? new THREE.Vector3(
            island.x + g.position.x,
            island.y + g.position.y,
            island.z + g.position.z,
          )
        : new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3())
      controls.target.copy(c)
      camera.position.copy(c).add(OFFSET)
      const perUnit = container.clientHeight / (camera.top - camera.bottom)
      const view = island && isletView(isletSpan(island.design))
      camera.zoom = view
        ? THREE.MathUtils.clamp(
            Math.min(
              container.clientWidth / view.across,
              container.clientHeight / view.down,
            ) / perUnit,
            1.8,
            controls.maxZoom,
          )
        : 1.8
      camera.updateProjectionMatrix()
    },
    zoom(by: number) {
      camera.zoom = THREE.MathUtils.clamp(
        camera.zoom * by,
        controls.minZoom,
        controls.maxZoom,
      )
      camera.updateProjectionMatrix()
    },
    pan(dx: number, dz: number) {
      const step = new THREE.Vector3(dx, 0, dz).multiplyScalar(4 / camera.zoom)
      controls.target.add(step)
      camera.position.add(step)
    },
    home,
    /** Nudges an Island by whole world units, as the keyboard does, and returns where it now sits. */
    moveIsland(trackerId: number, dx: number, dz: number) {
      const g = byTracker.get(trackerId)
      if (!g) return null
      g.position.x += dx
      g.position.z += dz
      followTrail(g)
      return anchor(g)
    },
    dispose() {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      controls.dispose()
      renderer.domElement.removeEventListener('pointerdown', onDown, true)
      renderer.domElement.removeEventListener('pointermove', onMove)
      renderer.domElement.removeEventListener('pointerup', onUp)
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose()
      })
      // The terrain's materials are its own, not the theme's
      grounds.forEach((g) =>
        g.traverse((o) => {
          if (o instanceof THREE.Mesh)
            for (const m of [o.material].flat()) m.dispose()
        }),
      )
      theme.dispose()
      fadedMaterials.forEach((m) => m.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}

export type WorldView = ReturnType<typeof renderWorld>
