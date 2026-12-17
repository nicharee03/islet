import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import { formatDate } from '../../shared/due'
import { describeWorld, type Layout, type WorldObject } from './describeWorld'
import { HomePanel } from './HomePanel'
import { useWaiting } from './useWaiting'
import type { Label, WorldView } from './renderer'
import styles from './WorldPage.module.css'

type Data = {
  trackers: Schemas['Tracker'][]
  items: Schemas['Item'][]
  tasks: Schemas['UpcomingTask'][]
  positions: Schemas['IslandPosition'][]
}

const portrait = () => matchMedia('(orientation: portrait)')
const ZONE_LABEL_Y = 2.6

export function WorldPage() {
  const navigate = useNavigate()
  const [data, setData] = useState<Data | 'error' | null>(null)
  const [layout, setLayout] = useState<Layout>(
    portrait().matches ? 'down' : 'across',
  )
  const stage = useRef<HTMLDivElement>(null)
  const labels = useRef(new Map<string, HTMLElement>())
  const view = useRef<WorldView | null>(null)
  const [active, setActive] = useState<{
    object: WorldObject
    at: string
  } | null>(null)

  // Bumped to fetch again, e.g. after a Dormant Island's Tracker is restored.
  const [loads, setLoads] = useState(0)

  useEffect(() => {
    let cancelled = false
    // Fetched each time the World opens, so it always matches the conventional views.
    Promise.all([
      api.GET('/api/trackers/'),
      // Archived Trackers rest as Dormant Islands
      api.GET('/api/trackers/', { params: { query: { archived: true } } }),
      // Closed Items too: they stay as Outcome features
      api.GET('/api/items/'),
      api.GET('/api/tasks/upcoming/'),
      api.GET('/api/world/islands/'),
      api.GET('/api/world/home/'),
    ])
      .then(([trackers, archived, items, tasks, positions, home]) =>
        trackers.data &&
        archived.data &&
        items.data &&
        tasks.data &&
        positions.data &&
        home.data
          ? {
              trackers: [...trackers.data, ...archived.data],
              items: items.data,
              tasks: tasks.data,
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
  // The Island being looked at: only its Stage names past the first show, so the World reads clear
  const [shown, setShown] = useState<number | null>(null)
  // The Zone open close up, if any. It has no address of its own: a reload shows the World
  const [zoneOpen, setZoneOpen] = useState<{
    trackerId: number
    stageId: number
  } | null>(null)
  const backButton = useRef<HTMLButtonElement>(null)
  const zoneBar = useRef<HTMLDivElement>(null)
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
      y: world.home.y + ZONE_LABEL_Y,
    }
    const placed: Label[] = [
      homeLabel,
      ...world.islands.flatMap((island) =>
        [
          {
            el: labels.current.get(`island-${island.trackerId}`)!,
            x: island.zones[0]?.x ?? 0,
            y: ZONE_LABEL_Y + (island.zones[0]?.y ?? 0),
            z: island.zones[0]?.z ?? 0,
            // Sits right above the first Zone's label, on screen rather than in the World
            lift: 40,
          },
          ...island.zones.flatMap((zone) => [
            {
              el: labels.current.get(`zone-${zone.stageId}`)!,
              x: zone.x,
              y: ZONE_LABEL_Y + zone.y,
              z: zone.z,
            },
            ...[...zone.objects, ...zone.features].map((o) => ({
              el: labels.current.get(`item-${o.itemId}`)!,
              x: o.x,
              y: o.y,
              z: o.z,
            })),
            ...(zone.cluster
              ? [
                  {
                    el: labels.current.get(`cluster-${zone.stageId}`)!,
                    ...zone.cluster,
                  },
                ]
              : []),
          ]),
        ].map((label) => ({ ...label, trackerId: island.trackerId })),
      ),
    ]
    let cancelled = false
    // three.js loads only here, so the other views never pay for it.
    import('./renderer').then(({ renderWorld }) => {
      if (cancelled) return
      view.current = renderWorld(container, world, placed, {
        onZone: (trackerId, stageId) => {
          const island = world.islands.find((i) => i.trackerId === trackerId)
          // A Dormant Island's islet shows its Island; any other opens its Zone view
          if (island?.dormant) {
            view.current?.focus(trackerId)
            setShown(trackerId)
            return
          }
          setZoneOpen({ trackerId, stageId })
        },
        onMoveIsland: save,
      })
    })
    return () => {
      cancelled = true
      view.current?.dispose()
      view.current = null
    }
  }, [world, navigate, save])

  // Opening and leaving a Zone view moves the camera and the focus
  useEffect(() => {
    if (!zoneOpen) return
    const bar = zoneBar.current
    view.current?.enterZone(
      zoneOpen.stageId,
      bar ? bar.offsetTop + bar.offsetHeight : 0,
    )
    backButton.current?.focus()
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') leaveZone()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
    // leaveZone only reads refs and setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneOpen])

  /** Back to the World as it was, with focus on the Zone's name, which is what was chosen. */
  function leaveZone() {
    if (!zoneOpen) return
    view.current?.leaveZone()
    setShown(zoneOpen.trackerId)
    setZoneOpen(null)
    // Once the Zone's name is shown again
    requestAnimationFrame(() =>
      labels.current.get(`zone-${zoneOpen.stageId}`)?.focus(),
    )
  }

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

  // The summary sits just above the object, where its hit area is right now.
  function show(object: WorldObject, el: HTMLElement) {
    setActive({ object, at: `${el.style.transform} translateY(-36px)` })
  }

  const open = zoneOpen && {
    island: world.islands.find((i) => i.trackerId === zoneOpen.trackerId)!,
    zone: world.islands
      .flatMap((i) => i.zones)
      .find((z) => z.stageId === zoneOpen.stageId)!,
  }
  // In a Zone view only that Zone's Items and Cluster can be chosen
  const away = (stageId: number) => !!zoneOpen && zoneOpen.stageId !== stageId

  function onKey(e: React.KeyboardEvent) {
    const v = view.current
    if (!v || e.target !== e.currentTarget) return
    // Show all is for the World; a Zone view is left by Back to World
    if (zoneOpen && e.key === '0') return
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
              view.current?.leaveZone()
              setZoneOpen(null)
              view.current?.home()
              setShown(null)
            }}
          >
            ⤢
          </button>
        </div>
        {open && (
          <div
            ref={zoneBar}
            className={styles.zoneBar}
            role="group"
            aria-label={`Zone view of ${open.zone.name}`}
          >
            <button type="button" ref={backButton} onClick={leaveZone}>
              ← Back to World
            </button>
            <h3>
              {open.zone.name}
              <span className={styles.zoneIsland}> · {open.island.name}</span>
            </h3>
            <Link
              to={`/trackers/${open.island.trackerId}?stage=${open.zone.stageId}`}
            >
              Open the Board at {open.zone.name}
            </Link>
          </div>
        )}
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
            hidden={!!zoneOpen}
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
                  hidden={!!zoneOpen}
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
                  hidden={!!zoneOpen}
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
              {island.zones.map((zone, k) => (
                <div key={zone.stageId} role="group" aria-label={zone.name}>
                  <button
                    type="button"
                    className={styles.label}
                    hidden={!!zoneOpen || (k > 0 && shown !== island.trackerId)}
                    ref={(el) => {
                      if (el) labels.current.set(`zone-${zone.stageId}`, el)
                    }}
                    // A Dormant Island has no Zone view yet: its Zones still open the Board
                    onClick={() =>
                      island.dormant
                        ? navigate(`/trackers/${island.trackerId}`)
                        : setZoneOpen({
                            trackerId: island.trackerId,
                            stageId: zone.stageId,
                          })
                    }
                  >
                    {zone.name}
                  </button>
                  {zone.objects.map((o) => (
                    // Sits over the Item's object, so clicking the object clicks this
                    <button
                      key={o.itemId}
                      type="button"
                      className={styles.object}
                      hidden={away(zone.stageId)}
                      aria-label={o.title}
                      aria-describedby={
                        active?.object === o ? 'world-summary' : undefined
                      }
                      ref={(el) => {
                        if (el) labels.current.set(`item-${o.itemId}`, el)
                      }}
                      onClick={() => navigate(`/items/${o.itemId}`)}
                      onPointerEnter={(e) => show(o, e.currentTarget)}
                      onFocus={(e) => show(o, e.currentTarget)}
                      onPointerLeave={() => setActive(null)}
                      onBlur={() => setActive(null)}
                    />
                  ))}
                  {zone.features.map((f) => (
                    <button
                      key={f.itemId}
                      type="button"
                      className={styles.object}
                      hidden={away(zone.stageId)}
                      aria-label={`${f.title}, ${f.outcome}`}
                      ref={(el) => {
                        if (el) labels.current.set(`item-${f.itemId}`, el)
                      }}
                      onClick={() => navigate(`/items/${f.itemId}`)}
                    />
                  ))}
                  {zone.cluster && (
                    <button
                      type="button"
                      className={`${styles.label} ${styles.cluster}`}
                      hidden={away(zone.stageId)}
                      aria-label={`${zone.cluster.count} more Items in ${zone.name}`}
                      ref={(el) => {
                        if (el)
                          labels.current.set(`cluster-${zone.stageId}`, el)
                      }}
                      onClick={() =>
                        navigate(
                          `/trackers/${island.trackerId}?stage=${zone.stageId}`,
                        )
                      }
                    >
                      +{zone.cluster.count}
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
          {active && (
            <div
              id="world-summary"
              role="tooltip"
              className={styles.summary}
              style={{ transform: active.at }}
            >
              <strong>{active.object.title}</strong>
              {active.object.summary.fields.map((f) => (
                <span key={f.name}>
                  {f.name}: {f.value}
                </span>
              ))}
              <span>
                {active.object.summary.nextTask
                  ? `Next: ${active.object.summary.nextTask.title}, ${formatDate(active.object.summary.nextTask.day)}`
                  : 'No dated Tasks'}
              </span>
            </div>
          )}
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
