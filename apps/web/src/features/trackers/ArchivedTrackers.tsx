import { useState } from 'react'
import { api, type Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'
import list from './TrackersPage.module.css'

type Tracker = Schemas['Tracker']

/** Archived Trackers, each with Restore and a confirmed permanent delete. */
export function ArchivedTrackers({
  trackers,
  onRestored,
  onDeleted,
}: {
  trackers: Tracker[]
  onRestored: (tracker: Tracker) => void
  onDeleted: (id: number) => void
}) {
  const [deleting, setDeleting] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  const [failed, setFailed] = useState(false)

  async function restore(tracker: Tracker) {
    const { data } = await api.POST('/api/trackers/{id}/restore/', {
      params: { path: { id: tracker.id } },
    })
    setFailed(!data)
    if (data) onRestored(data)
  }

  async function remove(id: number) {
    const { response } = await api.DELETE('/api/trackers/{id}/', {
      params: { path: { id } },
    })
    setFailed(!response.ok)
    if (response.ok) onDeleted(id)
  }

  if (trackers.length === 0) return null
  return (
    <section aria-labelledby="archived-heading">
      <h3 id="archived-heading">Archived</h3>
      {failed && (
        <p role="alert" className={styles.errors}>
          Something went wrong. Please try again.
        </p>
      )}
      <ul className={list.trackers}>
        {trackers.map((tracker) => (
          <li key={tracker.id}>
            <span>{tracker.name}</span>{' '}
            <button type="button" onClick={() => restore(tracker)}>
              Restore {tracker.name}
            </button>{' '}
            {deleting === tracker.id ? (
              <form
                className={styles.form}
                onSubmit={(e) => {
                  e.preventDefault()
                  void remove(tracker.id)
                }}
              >
                <p>
                  This permanently deletes {tracker.name} and everything in it.
                  It can&apos;t be undone.
                </p>
                <div className={styles.field}>
                  <label htmlFor={`confirm-${tracker.id}`}>
                    Type the Tracker&apos;s name to confirm
                  </label>
                  <input
                    id={`confirm-${tracker.id}`}
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className={styles.links}>
                  <button
                    className={styles.button}
                    disabled={typed !== tracker.name}
                  >
                    Delete forever
                  </button>
                  <button type="button" onClick={() => setDeleting(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDeleting(tracker.id)
                  setTyped('')
                }}
              >
                Delete {tracker.name} permanently
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
