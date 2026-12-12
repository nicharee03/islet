import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import styles from './BoardPage.module.css'

/** A Tracker's Board: one column per Stage, in order. */
export function BoardPage() {
  const id = Number(useParams().id)
  const [tracker, setTracker] = useState<
    Schemas['TrackerDetail'] | 'missing' | null
  >(null)

  useEffect(() => {
    let cancelled = false
    api
      .GET('/api/trackers/{id}/', { params: { path: { id } } })
      .then(({ data }) => data ?? 'missing')
      .catch(() => 'missing' as const)
      .then((result) => {
        if (!cancelled) setTracker(result)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  if (tracker === null) return <p role="status">Loading Board…</p>
  if (tracker === 'missing')
    return <p role="alert">This Tracker doesn&apos;t exist.</p>

  return (
    <section>
      <h2>{tracker.name}</h2>
      <ol className={styles.board} aria-label="Stages">
        {tracker.stages.map((stage) => (
          <li key={stage.id} className={styles.column}>
            <h3 className={styles.stage}>{stage.name}</h3>
            <p className={styles.empty}>No Items</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
