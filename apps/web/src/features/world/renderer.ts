import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { World } from './describeWorld'
import { createTheme, readPalette, type Part } from './theme'

/** A label drawn as HTML over the canvas, kept over its point in the World. */
export type Label = { el: HTMLElement; x: number; y: number; z: number }

type Options = {
  /** Called when an islet itself is clicked. */
  onZone: (trackerId: number) => void
}

const OFFSET = new THREE.Vector3(0, 30, 30)

/** Draws a World description with three.js. It never sees Trackers, only the description. */
export function renderWorld(
  container: HTMLElement,
  world: World,
  labels: Label[],
  { onZone }: Options,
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

  const theme = createTheme(readPalette(container))
  const islands: THREE.Group[] = []
  const hits: THREE.Object3D[] = []
  world.islands.forEach((island, i) => {
    const g = new THREE.Group()
    island.zones.forEach((zone, k) => {
      const islet = theme.islet(zone.role, zone.stageId)
      islet.add(...theme.growth(island.tier))
      islet.position.set(zone.x, 0, zone.z)
      islet.traverse((o) => (o.userData.trackerId = island.trackerId))
      // A Dormant Island opens nothing; its label offers Restore.
      if (!island.dormant) hits.push(islet)
      g.add(islet)
      const prev = island.zones[k - 1]
      if (prev)
        for (const t of [0.4, 0.5, 0.6]) {
          const s = theme.stone()
          s.position.set(
            prev.x + (zone.x - prev.x) * t,
            -0.25,
            prev.z + (zone.z - prev.z) * t,
          )
          g.add(s)
        }
    })
    g.userData.phase = i * 1.3
    islands.push(g)
    scene.add(g)
  })

  // Every Item object, and every Cluster, in one draw call per Island. Each sits on its islet,
  // so it bobs with its Island.
  const instanced = (
    parent: THREE.Object3D,
    parts: Part[],
    at: { x: number; z: number }[],
  ) => {
    if (!at.length) return
    const m = new THREE.Matrix4()
    for (const { geometry, material } of parts) {
      const mesh = new THREE.InstancedMesh(geometry, material, at.length)
      at.forEach((p, k) => mesh.setMatrixAt(k, m.makeTranslation(p.x, 0, p.z)))
      mesh.castShadow = mesh.receiveShadow = true
      parent.add(mesh)
    }
  }
  world.islands.forEach((island, i) => {
    const zones = island.zones
    theme.tiers.forEach((parts, tier) =>
      instanced(
        islands[i],
        parts,
        zones.flatMap((z) => z.objects.filter((o) => o.tier === tier)),
      ),
    )
    instanced(islands[i], theme.detail, island.details)
    instanced(
      islands[i],
      theme.cluster,
      zones.flatMap((z) => (z.cluster ? [z.cluster] : [])),
    )
    const features = zones.flatMap((z) => z.features)
    instanced(
      islands[i],
      theme.landmark,
      features.filter((f) => f.kind === 'landmark'),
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
        c.color?.lerp(mist, 0.7)
        c.emissive?.multiplyScalar(0.2)
        fadedMaterials.push(c)
        return c
      }
      o.material = Array.isArray(o.material)
        ? o.material.map(faded)
        : faded(o.material)
    })
  })

  // Frame the whole World
  const box = new THREE.Box3()
  islands.forEach((g) => box.expandByObject(g))
  const centre = box.isEmpty()
    ? new THREE.Vector3()
    : box.getCenter(new THREE.Vector3())
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500)
  const controls = new OrbitControls(camera, renderer.domElement)
  Object.assign(controls, {
    enableDamping: !calm,
    enableRotate: false,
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
    const span = box.isEmpty()
      ? new THREE.Vector3(10, 0, 10)
      : box.getSize(new THREE.Vector3())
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

  // A click on an islet opens its Tracker's Board, unless the pointer moved (that was a pan)
  const ray = new THREE.Raycaster()
  let down: { x: number; y: number } | null = null
  const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY })
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return
    const r = renderer.domElement.getBoundingClientRect()
    ray.setFromCamera(
      new THREE.Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      ),
      camera,
    )
    const hit = ray.intersectObjects(hits, true)[0]
    if (hit) onZone(hit.object.userData.trackerId)
  }
  renderer.domElement.addEventListener('pointerdown', onDown)
  renderer.domElement.addEventListener('pointerup', onUp)

  const v = new THREE.Vector3()
  renderer.setAnimationLoop((ms) => {
    if (!calm)
      islands.forEach((g) => {
        if (!g.userData.dormant)
          g.position.y = Math.sin(ms / 1600 + g.userData.phase) * 0.15
      })
    controls.update()
    renderer.render(scene, camera)
    const w = container.clientWidth
    const h = container.clientHeight
    for (const label of labels) {
      v.set(label.x, label.y, label.z).project(camera)
      label.el.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`
    }
  })

  return {
    /** Centres the view on one Island and zooms in on it. */
    focus(trackerId: number) {
      const g =
        islands[world.islands.findIndex((i) => i.trackerId === trackerId)]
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
    dispose() {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      controls.dispose()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose()
      })
      theme.dispose()
      fadedMaterials.forEach((m) => m.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}

export type WorldView = ReturnType<typeof renderWorld>
