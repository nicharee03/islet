import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import { describeWorld, type Layout } from './describeWorld'
import type { Label, WorldView } from './renderer'
import styles from './WorldPage.module.css'

const portrait = () => matchMedia('(orientation: portrait)')
const ZONE_LABEL_Y = 2.6
const ISLAND_LABEL_Y = 6

export function WorldPage() {
  const navigate = useNavigate()
  const [trackers, setTrackers] = useState<
    Schemas['Tracker'][] | 'error' | null
  >(null)
  const [layout, setLayout] = useState<Layout>(
    portrait().matches ? 'down' : 'across',
  )
  const stage = useRef<HTMLDivElement>(null)
  const labels = useRef(new Map<string, HTMLElement>())
  const view = useRef<WorldView | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .GET('/api/trackers/')
      .then(({ data }) => !cancelled && setTrackers(data ?? 'error'))
      .catch(() => !cancelled && setTrackers('error'))
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const query = portrait()
    const onChange = () => setLayout(query.matches ? 'down' : 'across')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const world = useMemo(
    () => (Array.isArray(trackers) ? describeWorld(trackers, layout) : null),
    [trackers, layout],
  )

  useEffect(() => {
    if (!world || !stage.current) return
    const container = stage.current
    const placed: Label[] = world.islands.flatMap((island) => [
      {
        el: labels.current.get(`island-${island.trackerId}`)!,
        x: island.zones[0]?.x ?? 0,
        y: ISLAND_LABEL_Y,
        z: island.zones[0]?.z ?? 0,
      },
      ...island.zones.map((zone) => ({
        el: labels.current.get(`zone-${zone.stageId}`)!,
        x: zone.x,
        y: ZONE_LABEL_Y,
        z: zone.z,
      })),
    ])
    let cancelled = false
    // three.js loads only here, so the other views never pay for it.
    import('./renderer').then(({ renderWorld }) => {
      if (cancelled) return
      view.current = renderWorld(container, world, placed, {
        onZone: (id) => navigate(`/trackers/${id}`),
      })
    })
    return () => {
      cancelled = true
      view.current?.dispose()
      view.current = null
    }
  }, [world, navigate])

  if (trackers === null) return <p role="status">Loading the World…</p>
  if (trackers === 'error' || !world)
    return <p role="alert">The World couldn&apos;t be loaded.</p>

  function onKey(e: React.KeyboardEvent) {
    const v = view.current
    if (!v || e.target !== e.currentTarget) return
    const keys: Record<string, () => void> = {
      ArrowLeft: () => v.pan(-1, 0),
      ArrowRight: () => v.pan(1, 0),
      ArrowUp: () => v.pan(0, -1),
      ArrowDown: () => v.pan(0, 1),
      '+': () => v.zoom(1.25),
      '=': () => v.zoom(1.25),
      '-': () => v.zoom(0.8),
      '0': () => v.home(),
    }
    if (keys[e.key]) {
      e.preventDefault()
      keys[e.key]()
    }
  }

  return (
    <section className={styles.page}>
      <h2>World</h2>
      {world.islands.length === 0 ? (
        <p>No Trackers yet. Create one, and its Island appears here.</p>
      ) : (
        <>
          <div className={styles.tools}>
            <button type="button" onClick={() => view.current?.zoom(1.25)}>
              Zoom in
            </button>
            <button type="button" onClick={() => view.current?.zoom(0.8)}>
              Zoom out
            </button>
            <button type="button" onClick={() => view.current?.home()}>
              Show all
            </button>
          </div>
          <div
            ref={stage}
            className={styles.stage}
            tabIndex={0}
            role="region"
            aria-label="World. Arrow keys pan, plus and minus zoom, 0 shows all."
            onKeyDown={onKey}
          >
            {world.islands.map((island) => (
              <div key={island.trackerId} role="group" aria-label={island.name}>
                <button
                  type="button"
                  className={`${styles.label} ${styles.island}`}
                  ref={(el) => {
                    if (el) labels.current.set(`island-${island.trackerId}`, el)
                  }}
                  onClick={() => view.current?.focus(island.trackerId)}
                  aria-label={`Focus on ${island.name}`}
                >
                  {island.name}
                </button>
                {island.zones.map((zone) => (
                  <button
                    key={zone.stageId}
                    type="button"
                    className={styles.label}
                    ref={(el) => {
                      if (el) labels.current.set(`zone-${zone.stageId}`, el)
                    }}
                    onClick={() => navigate(`/trackers/${island.trackerId}`)}
                  >
                    {zone.name}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
