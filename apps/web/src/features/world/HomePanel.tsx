import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { type Schemas } from '../../shared/api/client'
import { Suggestions } from '../email/Suggestions'
import { UpcomingPage } from '../tasks/UpcomingPage'
import styles from './WorldPage.module.css'

type Source = Schemas['TrackerDetail']

/** Home, opened: the Suggestions waiting in every Tracker, then upcoming Tasks. */
export function HomePanel({
  sources,
  waiting,
  onResolved,
  onAccepted,
  onClose,
}: {
  sources: Source[]
  waiting: number
  onResolved: () => void
  onAccepted: () => void
  onClose: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])

  return (
    <aside
      className={styles.home}
      aria-labelledby="home-heading"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <div className={styles.homeTop}>
        <h3 id="home-heading" tabIndex={-1} ref={heading}>
          Home
        </h3>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {waiting === 0 && (
        <p>
          No Suggestions waiting. They come from Email import:{' '}
          <Link to="/profile">set up Email import</Link>.
        </p>
      )}
      {sources.map((tracker) => (
        <section key={tracker.id} aria-label={`${tracker.name} Suggestions`}>
          <p>
            <Link to={`/trackers/${tracker.id}`}>{tracker.name}</Link>
          </p>
          <Suggestions
            tracker={tracker}
            onAccepted={onAccepted}
            onResolved={onResolved}
          />
        </section>
      ))}
      <UpcomingPage />
    </aside>
  )
}
