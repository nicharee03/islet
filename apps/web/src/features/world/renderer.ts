import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import {
  landThings,
  shelf,
  trailStones,
  WAY_IN,
  WAY_OUT,
  type World,
} from './describeWorld'
import { buildingStyle, createTheme, readPalette, type Part } from './theme'

/** A label drawn as HTML over the canvas, kept over its point in the World, and on its Island. */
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
  /** Called when an islet itself is clicked, with its Zone's Stage; `first` when it is its Island's first, nearest Home. */
  onZone: (trackerId: number, stageId: number, first: boolean) => void
  /** Called when an Island is dropped somewhere new, with where it now sits. */
  onMoveIsland: (trackerId: number, at: { x: number; z: number }) => void
}

const OFFSET = new THREE.Vector3(0, 30, 30)

/** Draws a World description with three.js. It never sees Trackers, only the description. */
export function renderWorld(
  container: HTMLElement,
  world: World,
  labels: Label[],
  { onZone, onMoveIsland }: Options,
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
  const islands: THREE.Group[] = []
  const hits: THREE.Object3D[] = []
  // Each Zone's islet, by its Stage, for the Zone view
  const zoneIslets = new Map<number, THREE.Object3D>()
  world.islands.forEach((island, i) => {
    const g = new THREE.Group()
    island.zones.forEach((zone, k) => {
      const islet = theme.islet(
        zone.role,
        zone.stageId,
        island.tier,
        zone.objects.length + (zone.cluster ? 1 : 0),
        // The harbour's dock house stands at the water, not in front of the back stand
        zone.role === 'last'
          ? 0
          : Math.max(
              0,
              ...zone.objects.map((o) => {
                const designs =
                  theme.buildings[buildingStyle(island.trackerId)][o.tier]
                return Math.max(
                  ...designs[o.itemId % designs.length].map((part) => {
                    part.geometry.computeBoundingBox()
                    return part.geometry.boundingBox!.max.y
                  }),
                )
              }),
            ),
      )
      islet.position.set(zone.x, zone.y, zone.z)
      islet.traverse((o) => {
        o.userData.trackerId = island.trackerId
        o.userData.stageId = zone.stageId
        o.userData.first = k === 0
      })
      zoneIslets.set(zone.stageId, islet)
      hits.push(islet)
      g.add(islet)
      const prev = island.zones[k - 1]
      if (prev) {
        // Lily pads from one islet's way out to the next one's way in, sagging to the front
        // and growing as they near the pond, so the line bends instead of ruling straight.
        // shortcut: islets aren't turned with their Island, so only a step to the right meets
        // the ways in and out; other steps run centre to centre. Turn the paths if it shows.
        const across = zone.x - prev.x > Math.abs(zone.z - prev.z)
        const [ax, az] = across ? WAY_OUT : [0, 0]
        const pond = shelf(
          zone.stageId,
          landThings(zone.role, zone.objects.length + (zone.cluster ? 1 : 0)),
        )
        const [bx, bz] = !across
          ? [0, 0]
          : pond.pond
            ? [pond.x, pond.z]
            : WAY_IN
        for (const t of across ? [0.2, 0.4, 0.6, 0.8] : [0.4, 0.5, 0.6]) {
          const s = theme.stone(zone.stageId + t * 10)
          // Between two islets: left out of a Zone view, which would cut it in half
          s.userData.between = true
          s.scale.setScalar(0.7 + 0.5 * t)
          s.position.set(
            prev.x + ax + (zone.x + bx - prev.x - ax) * t,
            prev.y + (zone.y - prev.y) * t - 0.25,
            prev.z +
              az +
              (zone.z + bz - prev.z - az) * t +
              (across ? 0.5 * Math.sin(Math.PI * t) : 0),
          )
          g.add(s)
        }
      }
    })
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

  // Every Item object, and every Cluster, in one draw call per Island. Each sits on its islet,
  // so it bobs with its Island.
  const instanced = (
    parent: THREE.Object3D,
    parts: Part[],
    at: { x: number; y: number; z: number }[],
  ) => {
    if (!at.length) return
    const m = new THREE.Matrix4()
    for (const { geometry, material } of parts) {
      const mesh = new THREE.InstancedMesh(geometry, material, at.length)
      at.forEach((p, k) =>
        mesh.setMatrixAt(k, m.makeTranslation(p.x, p.y, p.z)),
      )
      mesh.castShadow = mesh.receiveShadow = true
      parent.add(mesh)
    }
  }
  instanced(scene, theme.homeDetail, world.home.details)
  world.islands.forEach((island, i) => {
    const zones = island.zones
    // Each Item takes one of its tier's designs, so neighbours look different. On the last
    // Stage's islet, the harbour, every Item is the dock house instead
    theme.buildings[buildingStyle(island.trackerId)].forEach((designs, tier) =>
      designs.forEach((parts, d) =>
        instanced(
          islands[i],
          parts,
          zones.flatMap((z) =>
            z.role === 'last'
              ? []
              : z.objects.filter(
                  (o) => o.tier === tier && o.itemId % designs.length === d,
                ),
          ),
        ),
      ),
    )
    theme.dock.forEach((parts, tier) =>
      instanced(
        islands[i],
        parts,
        zones.flatMap((z) =>
          z.role === 'last' ? z.objects.filter((o) => o.tier === tier) : [],
        ),
      ),
    )
    instanced(islands[i], theme.detail, island.details)
    instanced(
      islands[i],
      theme.cluster,
      zones.flatMap((z) => (z.cluster ? [z.cluster] : [])),
    )
    const features = zones.flatMap((z) => z.features)
    theme.landmarks.forEach((parts, d) =>
      instanced(
        islands[i],
        parts,
        features.filter(
          (f) =>
            f.kind === 'landmark' && f.itemId % theme.landmarks.length === d,
        ),
      ),
    )
    instanced(
      islands[i],
      theme.garden,
      features.filter((f) => f.kind === 'garden'),
    )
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
    layTrail(
      i,
      trailStones(world.home, world.islands[i].zones, island.position),
    )
  }

  // Frame the whole World
  // A boat that has left its harbour is not part of the frame: taken off while measuring
  const frameOf = (objects: THREE.Object3D[]) => {
    const adrift: [THREE.Object3D, THREE.Object3D][] = []
    for (const g of objects)
      g.traverse((o) => {
        if (o.userData.adrift && o.parent) adrift.push([o, o.parent])
      })
    adrift.forEach(([o]) => o.removeFromParent())
    const box = new THREE.Box3()
    objects.forEach((g) => box.expandByObject(g))
    adrift.forEach(([o, parent]) => parent.add(o))
    return box
  }
  const box = frameOf([homeIslet, ...islands])
  const clouds = theme.clouds(box)
  // Clouds stay white: no islet's shadow falls on them
  clouds.traverse((o) => (o.receiveShadow = false))
  scene.add(clouds)

  // Koi swim round every other islet, just below its grass. They ride on the Island, so they move and bob with it.
  // No two swim alike: each has its own way round, its own pace and its own reach
  const koi = world.islands.flatMap((island, i) =>
    island.dormant
      ? []
      : island.zones.flatMap((zone, k) => {
          if (k % 2) return []
          const fish = theme.koi(zone.stageId)
          islands[i].add(fish)
          const phase = zone.stageId * 2.4
          const own = (n: number) => (Math.sin(phase * n) + 1) / 2
          return [
            {
              fish,
              x: zone.x,
              y: zone.y - 1.1,
              z: zone.z,
              phase,
              way: zone.stageId % 2 ? -1 : 1,
              pace: 0.8 + 0.5 * own(1.7),
              reach: 0.35 + 0.35 * own(2.9),
              // Where it points, how far through its tail beat it is, and when that was
              heading: NaN,
              beat: phase,
              then: 0,
            },
          ]
        }),
  )
  // Not a steady circle. A koi dashes, eases off and now and then turns back the way it
  // came; it swings out wide and cuts in close, and rises and sinks
  const course = (ms: number, k: (typeof koi)[number]) => {
    const t = ms * k.pace
    const a = k.phase + k.way * (t / 6000 + 0.9 * Math.sin(t / 3100 + k.phase))
    const r = 2.9 + k.reach * Math.sin(t / 1700 + k.phase * 1.7)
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
    maxZoom: 5,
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

  // Dragging an islet moves its Island. A click without moving shows the Island or opens its Board,
  // and dragging the sea pans.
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
    stageId: number
    first: boolean
    from: THREE.Vector3 | null
    start: THREE.Vector3
  } | null = null
  const onDown = (e: PointerEvent) => {
    // In a Zone view nothing else can be chosen or moved: a drag only turns the view
    if (zone) return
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
      stageId: hit?.object.userData.stageId ?? 0,
      first: !!hit?.object.userData.first,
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
    // An islet opens its Zone view; a Dormant Island's first islet shows its Island
    else if (was.first || !was.island.userData.dormant)
      onZone(was.island.userData.trackerId, was.stageId, was.first)
  }
  // Capture runs before OrbitControls' own listener, so grabbing an Island never starts a pan.
  renderer.domElement.addEventListener('pointerdown', onDown, true)
  renderer.domElement.addEventListener('pointermove', onMove)
  renderer.domElement.addEventListener('pointerup', onUp)

  // The Zone view: the World drawn, faded under a veil of sky, then the one islet drawn
  // again over it, cut out of the World by four walls round it. A cut, not a camera flight.
  type Zone = { planes: THREE.Plane[]; island: THREE.Group }
  let zone: Zone | null = null
  let before: {
    target: THREE.Vector3
    position: THREE.Vector3
    zoom: number
  } | null = null
  const veil = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({
      color: palette.sky,
      transparent: true,
      opacity: 0.78,
      depthTest: false,
      depthWrite: false,
    }),
  )
  const veilScene = new THREE.Scene()
  veilScene.add(veil)
  const veilCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const drawZone = (z: Zone) => {
    renderer.autoClear = false
    renderer.clear()
    renderer.render(scene, camera)
    renderer.render(veilScene, veilCamera)
    renderer.clearDepth()
    // Only the Zone's Island, cut to its islet, and lit by the shadows already cast
    const shown = scene.children.map((o) => o.visible)
    scene.children.forEach((o) => {
      if (o !== z.island && !(o instanceof THREE.Light)) o.visible = false
    })
    const between = z.island.children.filter((o) => o.userData.between)
    between.forEach((o) => (o.visible = false))
    renderer.shadowMap.autoUpdate = false
    renderer.clippingPlanes = z.planes
    renderer.render(scene, camera)
    renderer.clippingPlanes = []
    renderer.shadowMap.autoUpdate = true
    between.forEach((o) => (o.visible = true))
    scene.children.forEach((o, k) => (o.visible = shown[k]))
    renderer.autoClear = true
  }

  const v = new THREE.Vector3()
  renderer.setAnimationLoop((ms) => {
    if (!calm)
      islands.forEach((g) => {
        if (!g.userData.dormant)
          g.position.y = Math.sin(ms / 1600 + g.userData.phase) * 0.15
      })
    if (!calm) swim(ms)
    controls.update()
    if (zone) drawZone(zone)
    else renderer.render(scene, camera)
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
    /** Centres the view on one Island and zooms in on it. */
    focus(trackerId: number | 'home') {
      const g =
        trackerId === 'home'
          ? homeIslet
          : islands[world.islands.findIndex((i) => i.trackerId === trackerId)]
      if (!g) return
      const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3())
      controls.target.copy(c)
      camera.position.copy(c).add(OFFSET)
      camera.zoom = 1.8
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
    /**
     * Opens a Zone view: that Zone's islet alone, close up, with the rest of the World faded.
     * `inset` is how many pixels at the top are covered, so the islet is centred below them.
     */
    enterZone(stageId: number, inset = 0) {
      const islet = zoneIslets.get(stageId)
      const island = islet?.parent
      if (!islet || !(island instanceof THREE.Group)) return
      if (!zone)
        before = {
          target: controls.target.clone(),
          position: camera.position.clone(),
          zoom: camera.zoom,
        }
      const b = frameOf([islet])
      const m = 0.6
      zone = {
        island,
        planes: [
          new THREE.Plane(new THREE.Vector3(1, 0, 0), -(b.min.x - m)),
          new THREE.Plane(new THREE.Vector3(-1, 0, 0), b.max.x + m),
          new THREE.Plane(new THREE.Vector3(0, 0, 1), -(b.min.z - m)),
          new THREE.Plane(new THREE.Vector3(0, 0, -1), b.max.z + m),
        ],
      }
      const c = b.getCenter(new THREE.Vector3())
      const span = b.getSize(new THREE.Vector3())
      const h = container.clientHeight || 1
      const free = Math.max(0.3, 1 - inset / h)
      // Close up: the islet fills most of the view left free, whichever way the screen is
      // turned. Tilted 45°, its depth and height each show at about 0.7
      const zoom = Math.min(
        (camera.top * 2 * free * 0.8) / ((span.z + span.y) * 0.7),
        (camera.right * 2 * 0.8) / span.x,
      )
      controls.maxZoom = Math.max(5, zoom * 2)
      controls.target.copy(c)
      camera.position.copy(c).add(OFFSET)
      camera.zoom = zoom
      camera.updateProjectionMatrix()
      controls.update()
      // Lift the view by half the covered strip, so the islet sits in the middle of what's left
      const up = new THREE.Vector3(0, 1, 0)
        .applyQuaternion(camera.quaternion)
        .multiplyScalar(((inset / 2) * (camera.top * 2)) / zoom / h)
      controls.target.add(up)
      camera.position.add(up)
      controls.update()
    },
    /** Leaves the Zone view, back to the World as it was. */
    leaveZone() {
      zone = null
      controls.maxZoom = 5
      if (!before) return
      controls.target.copy(before.target)
      camera.position.copy(before.position)
      camera.zoom = before.zoom
      camera.updateProjectionMatrix()
      controls.update()
      before = null
    },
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
      theme.dispose()
      veil.geometry.dispose()
      veil.material.dispose()
      fadedMaterials.forEach((m) => m.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}

export type WorldView = ReturnType<typeof renderWorld>
