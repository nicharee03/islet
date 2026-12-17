import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import { describeWorld, isletSpan, type Layout } from './describeWorld'
import { HomePanel } from './HomePanel'
import { useWaiting } from './useWaiting'
import type { Label, WorldView } from './renderer'
import styles from './WorldPage.module.css'

type Data = {
  trackers: Schemas['Tracker'][]
  items: Schemas['Item'][]
  positions: Schemas['IslandPosition'][]
}

const portrait = () => matchMedia('(orientation: portrait)')
// How far above the ground Home's name and an Island's float, and a full-size building's
const HOME_LABEL_Y = 2.6
const ISLAND_LABEL_Y = 2.2
const BUILDING_LABEL_Y = 2.4
// How far under the front of an Islet's rim its Board link sits, in pixels
const BOARD_DROP = 44

/**
 * Where choosing a Stage building goes.
 * shortcut: the Board at that Stage, until the Zone view is there to open instead (issue 275).
 */
const zonePath = (trackerId: number, stageId: number) =>
  `/trackers/${trackerId}?stage=${stageId}`

export function WorldPage() {
  const navigate = useNavigate()
  const [data, setData] = useState<Data | 'error' | null>(null)
  const [layout, setLayout] = useState<Layout>(
    portrait().matches ? 'down' : 'across',
  )
  const stage = useRef<HTMLDivElement>(null)
  const labels = useRef(new Map<string, HTMLElement>())
  const view = useRef<WorldView | null>(null)

  // Bumped to fetch again, e.g. after a Dormant Island's Tracker is restored.
  const [loads, setLoads] = useState(0)

  useEffect(() => {
    let cancelled = false
    // Fetched each time the World opens, so it always matches the conventional views.
    Promise.all([
      api.GET('/api/trackers/'),
      // Archived Trackers rest as Dormant Islands
      api.GET('/api/trackers/', { params: { query: { archived: true } } }),
      api.GET('/api/items/'),
      api.GET('/api/world/islands/'),
      api.GET('/api/world/home/'),
    ])
      .then(([trackers, archived, items, positions, home]) =>
        trackers.data &&
        archived.data &&
        items.data &&
        positions.data &&
        home.data
          ? {
              trackers: [...trackers.data, ...archived.data],
              items: items.data,
              positions: positions.data,
              home: home.data,
            }
          : ('error' as const),
      )
      .catch(() => 'error' as const)
      .then((result) => !cancelled && setData(result))
    return () => {
      cancelled = true
    }
  }, [loads])

  // Home, opened: Suggestions and upcoming Tasks. Suggestions are counted again as they go.
  const [homeOpen, setHomeOpen] = useState(false)
  // The Island being looked at: only its Stages are named, so the World reads clear
  const [shown, setShown] = useState<number | null>(null)
  const [resolved, setResolved] = useState(0)
  const homeButton = useRef<HTMLButtonElement>(null)
  const { sources, waiting } = useWaiting(
    data && data !== 'error'
      ? data.trackers.filter((t) => !t.archived_at).map((t) => t.id)
      : [],
    resolved,
  )

  const [saveFailed, setSaveFailed] = useState(false)
  // Saved as it lands; the World isn't rebuilt, since the Island is already there.
  const save = useCallback(
    async (trackerId: number, at: { x: number; z: number }) => {
      const { data } = await api.PUT('/api/world/islands/{tracker_id}/', {
        params: { path: { tracker_id: trackerId } },
        body: at,
      })
      setSaveFailed(!data)
    },
    [],
  )

  useEffect(() => {
    const query = portrait()
    const onChange = () => setLayout(query.matches ? 'down' : 'across')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  // shortcut: moves since the last fetch are lost if the layout turns before a reload; fine
  // while arranging is done on one screen.
  const world = useMemo(
    () => (data && data !== 'error' ? describeWorld(data, layout) : null),
    [data, layout],
  )

  useEffect(() => {
    if (!world || !stage.current) return
    const container = stage.current
    const homeLabel: Label = {
      el: labels.current.get('home')!,
      ...world.home,
      y: world.home.y + HOME_LABEL_Y,
    }
    const placed: Label[] = [
      homeLabel,
      ...world.islands.flatMap((island) => {
        const deep = isletSpan(island.design).z / 2
        return [
          {
            // Over the Islet's back rim, clear of the buildings on its high ground
            el: labels.current.get(`island-${island.trackerId}`)!,
            x: island.x,
            y: island.y + ISLAND_LABEL_Y,
            z: island.z - deep,
          },
          // A Dormant Island has no Board link: it offers to be restored instead
          ...(island.dormant
            ? []
            : [
                {
                  el: labels.current.get(`board-${island.trackerId}`)!,
                  // At the front of the Islet, under its rim: clear of the Stage names, and in
                  // view whenever the Islet is
                  x: island.x,
                  y: island.y,
                  z: island.z + deep,
                  lift: -BOARD_DROP,
                },
              ]),
          ...island.zones.map((zone) => ({
            el: labels.current.get(`zone-${zone.stageId}`)!,
            x: zone.x,
            y: zone.y + BUILDING_LABEL_Y * zone.scale,
            z: zone.z,
          })),
        ].map((label) => ({ ...label, trackerId: island.trackerId }))
      }),
    ]
    let cancelled = false
    // three.js loads only here, so the other views never pay for it.
    import('./renderer').then(({ renderWorld }) => {
      if (cancelled) return
      view.current = renderWorld(container, world, placed, {
        onIsland: (id) => {
          view.current?.focus(id)
          setShown(id)
        },
        onZone: (id, stageId) => navigate(zonePath(id, stageId)),
        onMoveIsland: save,
      })
    })
    return () => {
      cancelled = true
      view.current?.dispose()
      view.current = null
    }
  }, [world, navigate, save])

  if (data === null) return <p role="status">Loading the World…</p>
  if (data === 'error' || !world)
    return <p role="alert">The World couldn&apos;t be loaded.</p>

  function nudge(e: React.KeyboardEvent, trackerId: number) {
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    const by = step[e.key]
    if (!by) return
    e.preventDefault()
    const at = view.current?.moveIsland(trackerId, ...by)
    if (at) save(trackerId, at)
  }

  async function restore(trackerId: number) {
    const { data } = await api.POST('/api/trackers/{id}/restore/', {
      params: { path: { id: trackerId } },
    })
    if (data) setLoads((n) => n + 1)
    else setData('error')
  }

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
    <section className={styles.page} data-fill>
      <h2 className={styles.hidden}>World</h2>
      {world.islands.length === 0 && (
        <p>No Trackers yet. Create one, and its Island appears beside Home.</p>
      )}
      {saveFailed && (
        <p role="alert">
          Couldn&apos;t save where the Island was moved. Try again.
        </p>
      )}
      <div className={styles.frame}>
        <div className={styles.tools}>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => view.current?.zoom(1.25)}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => view.current?.zoom(0.8)}
          >
            −
          </button>
          <button
            type="button"
            aria-label="Show all"
            title="Show all"
            onClick={() => {
              view.current?.home()
              setShown(null)
            }}
          >
            ⤢
          </button>
        </div>
        <div
          ref={stage}
          className={styles.stage}
          tabIndex={0}
          role="region"
          aria-label="World. Drag to turn it, right-drag to pan. Arrow keys pan, plus and minus zoom, 0 shows all. Drag an Island, or arrow keys on its name, to move it."
          onKeyDown={onKey}
        >
          <button
            type="button"
            className={`${styles.label} ${styles.island}`}
            ref={(el) => {
              homeButton.current = el
              if (el) labels.current.set('home', el)
            }}
            onClick={() => {
              view.current?.focus('home')
              setHomeOpen(true)
            }}
            aria-expanded={homeOpen}
            // Drawn as a corner badge by the stylesheet, so the label stays its own width
            data-waiting={waiting || undefined}
            aria-label={`Open Home, your own Island${
              waiting
                ? `. ${waiting} ${waiting === 1 ? 'Suggestion' : 'Suggestions'} waiting`
                : ''
            }`}
          >
            Home
          </button>
          {world.islands.map((island) => (
            <div key={island.trackerId} role="group" aria-label={island.name}>
              {island.dormant ? (
                <button
                  type="button"
                  className={`${styles.label} ${styles.island} ${styles.dormant}`}
                  ref={(el) => {
                    if (el) labels.current.set(`island-${island.trackerId}`, el)
                  }}
                  onClick={() => restore(island.trackerId)}
                  onKeyDown={(e) => nudge(e, island.trackerId)}
                  aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                  aria-label={`Restore ${island.name}, a Dormant Island`}
                >
                  {island.name} · Dormant. Restore?
                </button>
              ) : (
                <button
                  type="button"
                  className={`${styles.label} ${styles.island}`}
                  ref={(el) => {
                    if (el) labels.current.set(`island-${island.trackerId}`, el)
                  }}
                  onClick={() => {
                    view.current?.focus(island.trackerId)
                    setShown(island.trackerId)
                  }}
                  aria-expanded={shown === island.trackerId}
                  onKeyDown={(e) => nudge(e, island.trackerId)}
                  aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                  aria-label={`Focus on ${island.name}`}
                >
                  {island.name}
                </button>
              )}
              {!island.dormant && (
                <button
                  type="button"
                  className={styles.label}
                  hidden={shown !== island.trackerId}
                  ref={(el) => {
                    if (el) labels.current.set(`board-${island.trackerId}`, el)
                  }}
                  onClick={() => navigate(`/trackers/${island.trackerId}`)}
                  aria-label={`Open the Board of ${island.name}`}
                >
                  Open Board
                </button>
              )}
              {island.zones.map((zone) => (
                // Sits over the Stage building, so clicking the building clicks this. It
                // shows the Stage's name once its Island is chosen
                <button
                  key={zone.stageId}
                  type="button"
                  className={
                    shown === island.trackerId ? styles.label : styles.object
                  }
                  ref={(el) => {
                    if (el) labels.current.set(`zone-${zone.stageId}`, el)
                  }}
                  onClick={() =>
                    navigate(zonePath(island.trackerId, zone.stageId))
                  }
                  aria-label={`${zone.name}, ${zone.open} open ${zone.open === 1 ? 'Item' : 'Items'}`}
                >
                  {shown === island.trackerId && zone.name}
                </button>
              ))}
            </div>
          ))}
        </div>
        {homeOpen && (
          <HomePanel
            sources={sources}
            waiting={waiting}
            onResolved={() => setResolved((n) => n + 1)}
            // An accepted Suggestion changes the World: fetch it again
            onAccepted={() => setLoads((n) => n + 1)}
            onClose={() => {
              setHomeOpen(false)
              homeButton.current?.focus()
            }}
          />
        )}
      </div>
    </section>
  )
}
