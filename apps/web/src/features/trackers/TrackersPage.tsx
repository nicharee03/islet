import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { text, useSubmit } from '../../shared/forms/useSubmit'
import { ArchivedTrackers } from './ArchivedTrackers'
import list from './TrackersPage.module.css'

type Loaded = {
  trackers: Schemas['Tracker'][]
  archived: Schemas['Tracker'][]
  templates: Schemas['Template'][]
}

export function TrackersPage() {
  const navigate = useNavigate()
  const [loaded, setLoaded] = useState<Loaded | 'error' | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.GET('/api/trackers/'),
      api.GET('/api/trackers/', { params: { query: { archived: true } } }),
      api.GET('/api/templates/'),
    ])
      .then(([trackers, archived, templates]) =>
        trackers.data && archived.data && templates.data
          ? {
              trackers: trackers.data,
              archived: archived.data,
              templates: templates.data,
            }
          : 'error',
      )
      .catch(() => 'error' as const)
      .then((result) => {
        if (!cancelled) setLoaded(result)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const { errors, pending, onSubmit } = useSubmit(async (form) => {
    const result = await api.POST('/api/trackers/', {
      body: { name: text(form, 'name'), template: text(form, 'template') },
    })
    if (result.data) navigate(`/trackers/${result.data.id}`)
    return result
  })

  if (loaded === null) return <p role="status">Loading Trackers…</p>
  if (loaded === 'error')
    return <p role="alert">Your Trackers couldn&apos;t be loaded.</p>

  return (
    <section>
      <h2>Your Trackers</h2>
      {loaded.trackers.length === 0 ? (
        <p className={styles.muted}>No Trackers yet. Create one below.</p>
      ) : (
        <ul className={list.trackers}>
          {loaded.trackers.map((tracker) => (
            <li key={tracker.id}>
              <Link to={`/trackers/${tracker.id}`}>{tracker.name}</Link>{' '}
              <span className={styles.muted}>
                {tracker.milestones}{' '}
                {tracker.milestones === 1 ? 'Milestone' : 'Milestones'}
              </span>
            </li>
          ))}
        </ul>
      )}

      <h3>New Tracker</h3>
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <FormErrors errors={errors.form ?? errors.template} />
        <Field label="Name" name="name" required errors={errors.name} />
        <div className={styles.field}>
          <label htmlFor="template">Template</label>
          <select id="template" name="template">
            {loaded.templates.map((template) => (
              <option key={template.slug} value={template.slug}>
                {template.name}
              </option>
            ))}
          </select>
        </div>
        <button className={styles.button} disabled={pending}>
          Create Tracker
        </button>
      </form>

      <ArchivedTrackers
        trackers={loaded.archived}
        onRestored={(tracker) =>
          setLoaded({
            ...loaded,
            trackers: [...loaded.trackers, tracker].sort((a, b) =>
              a.created_at.localeCompare(b.created_at),
            ),
            archived: loaded.archived.filter((t) => t.id !== tracker.id),
          })
        }
        onDeleted={(id) =>
          setLoaded({
            ...loaded,
            archived: loaded.archived.filter((t) => t.id !== id),
          })
        }
      />
    </section>
  )
}
