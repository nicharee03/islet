import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'
import { useAuth } from '../auth/authContext'
import { formatDate, formatTime } from '../../shared/due'
import upcoming from './UpcomingPage.module.css'

type Upcoming = Schemas['UpcomingTask']

const label = { overdue: 'Overdue', due_soon: 'Due soon', later: null }

/** Every open, dated Task across the user's Trackers, grouped by day. */
export function UpcomingPage() {
  const timeZone = useAuth().user?.time_zone ?? 'UTC'
  const [list, setList] = useState<Upcoming[] | 'error' | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    api
      .GET('/api/tasks/upcoming/')
      .then(({ data }) => data ?? 'error')
      .catch(() => 'error' as const)
      .then((result) => {
        if (!cancelled) setList(result)
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function complete(id: number) {
    const { data } = await api.PATCH('/api/tasks/{id}/', {
      params: { path: { id } },
      body: { completed: true },
    })
    setFailed(!data)
    if (data && Array.isArray(list)) setList(list.filter((t) => t.id !== id))
  }

  if (list === null) return <p role="status">Loading Upcoming…</p>
  if (list === 'error')
    return <p role="alert">Upcoming couldn&apos;t be loaded.</p>

  // The API sorts by day, so each day's Tasks are next to each other.
  const days = [...new Set(list.map((t) => t.day))]
  return (
    <section>
      <h2>Upcoming</h2>
      {failed && (
        <p role="alert" className={styles.errors}>
          Something went wrong. Please try again.
        </p>
      )}
      {list.length === 0 && (
        <p className={styles.muted}>
          Nothing due. Tasks with a due date show here.
        </p>
      )}
      {days.map((day) => (
        <section key={day} aria-labelledby={`day-${day}`}>
          <h3 id={`day-${day}`} className={upcoming.day}>
            {formatDate(day)}
          </h3>
          <ul className={upcoming.list} aria-label={formatDate(day)}>
            {list
              .filter((t) => t.day === day)
              .map((task) => (
                <li
                  key={task.id}
                  className={`${upcoming.task} ${upcoming[task.urgency]}`}
                >
                  <label>
                    <input type="checkbox" onChange={() => complete(task.id)} />{' '}
                    {task.title}
                  </label>
                  {label[task.urgency] && (
                    <strong className={upcoming.badge}>
                      {' '}
                      {label[task.urgency]}
                    </strong>
                  )}
                  <p className={styles.muted}>
                    {task.due_at && `${formatTime(task.due_at, timeZone)} · `}
                    <Link to={`/items/${task.item}`}>
                      {task.item_title}
                    </Link> · {task.tracker_name}
                  </p>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </section>
  )
}
