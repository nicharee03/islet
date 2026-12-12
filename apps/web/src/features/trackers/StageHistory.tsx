import { useEffect, useState } from 'react'
import { api, type Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

/** An Item's Stage history, oldest first. Change `version` to load it again. */
export function StageHistory({
  item,
  stages,
  version,
}: {
  item: number
  stages: Schemas['Stage'][]
  version: number
}) {
  const [changes, setChanges] = useState<
    Schemas['StageChange'][] | 'error' | null
  >(null)

  useEffect(() => {
    let cancelled = false
    api
      .GET('/api/items/{id}/stage-changes/', { params: { path: { id: item } } })
      .then(({ data }) => data ?? 'error')
      .catch(() => 'error' as const)
      .then((result) => {
        if (!cancelled) setChanges(result)
      })
    return () => {
      cancelled = true
    }
  }, [item, version])

  const name = (id: number | null | undefined) =>
    stages.find((s) => s.id === id)?.name ?? 'a removed Stage'

  return (
    <section aria-labelledby="history-heading">
      <h3 id="history-heading">Stage history</h3>
      {changes === null && <p role="status">Loading Stage history…</p>}
      {changes === 'error' && (
        <p role="alert">Stage history couldn&apos;t be loaded.</p>
      )}
      {Array.isArray(changes) && (
        <ol aria-label="Stage history">
          {changes.map((change) => (
            <li key={change.id}>
              {change.from_stage
                ? `Moved from ${name(change.from_stage)} to ${name(change.to_stage)}`
                : `Added to ${name(change.to_stage)}`}{' '}
              <time dateTime={change.at} className={styles.muted}>
                {when(change.at)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
