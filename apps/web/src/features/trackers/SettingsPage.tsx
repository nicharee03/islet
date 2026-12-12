import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import form from '../../shared/forms/Form.module.css'
import { FieldsEditor } from './FieldsEditor'
import { StagesEditor } from './StagesEditor'

type Loaded = { tracker: Schemas['TrackerDetail']; items: Schemas['Item'][] }

/** A Tracker's settings: its Stages and Fields. */
export function SettingsPage() {
  const id = Number(useParams().id)
  const [loaded, setLoaded] = useState<Loaded | 'missing' | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.GET('/api/trackers/{id}/', { params: { path: { id } } }),
      api.GET('/api/items/', { params: { query: { tracker: id } } }),
    ])
      .then(([tracker, items]) =>
        tracker.data && items.data
          ? { tracker: tracker.data, items: items.data }
          : 'missing',
      )
      .catch(() => 'missing' as const)
      .then((result) => {
        if (!cancelled) setLoaded(result)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  if (loaded === null) return <p role="status">Loading settings…</p>
  if (loaded === 'missing' || loaded.tracker.archived_at)
    return <p role="alert">This Tracker doesn&apos;t exist.</p>

  const { tracker, items } = loaded
  const itemCounts: Record<number, number> = {}
  for (const item of items)
    if (item.stage) itemCounts[item.stage] = (itemCounts[item.stage] ?? 0) + 1

  return (
    <section>
      <div className={form.links}>
        <h2>{tracker.name}: settings</h2>
        <Link to={`/trackers/${tracker.id}`}>Board</Link>
      </div>
      <StagesEditor
        tracker={tracker.id}
        stages={tracker.stages}
        itemCounts={itemCounts}
        onChange={(stages) =>
          setLoaded({ ...loaded, tracker: { ...tracker, stages } })
        }
      />
      <FieldsEditor
        tracker={tracker.id}
        fields={tracker.fields}
        onChange={(fields) =>
          setLoaded({ ...loaded, tracker: { ...tracker, fields } })
        }
      />
    </section>
  )
}
