import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import { Suggestions } from '../email/Suggestions'
import form from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { text, useSubmit } from '../../shared/forms/useSubmit'
import styles from './BoardPage.module.css'
import { moveItem } from './moveItem'

type Loaded = { tracker: Schemas['TrackerDetail']; items: Schemas['Item'][] }

/** A Tracker's Board: one column per Stage, in order, holding its Items. */
export function BoardPage() {
  const id = Number(useParams().id)
  // A Cluster in the World opens the Board showing only its Stage.
  const onlyStage = Number(useSearchParams()[0].get('stage')) || null
  const navigate = useNavigate()
  const [loaded, setLoaded] = useState<Loaded | 'missing' | null>(null)
  const [restored, setRestored] = useState(0) // reloads the Board after a restore
  const [moveFailed, setMoveFailed] = useState<string | null>(null)
  const [showClosed, setShowClosed] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.GET('/api/trackers/{id}/', { params: { path: { id } } }),
      api.GET('/api/items/', {
        params: { query: { tracker: id, closed: showClosed } },
      }),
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
  }, [id, restored, showClosed])

  const { errors, pending, onSubmit } = useSubmit(async (data) => {
    const result = await api.POST('/api/items/', {
      body: {
        tracker: id,
        title: text(data, 'title'),
        stage: Number(text(data, 'stage')),
      },
    })
    if (result.data) navigate(`/items/${result.data.id}`)
    return result
  })

  async function setArchived(archive: boolean) {
    const path = archive
      ? '/api/trackers/{id}/archive/'
      : '/api/trackers/{id}/restore/'
    const { data } = await api.POST(path, { params: { path: { id } } })
    if (!data) return
    if (archive) navigate('/')
    else setRestored(restored + 1) // its Items were hidden while it was archived
  }

  async function move(item: Schemas['Item'], stage: number) {
    if (typeof loaded !== 'object' || loaded === null) return
    const before = loaded
    const place = (to: number) => ({
      ...before,
      items: before.items.map((i) =>
        i.id === item.id ? { ...i, stage: to } : i,
      ),
    })
    setMoveFailed(null)
    setLoaded(place(stage)) // moves at once, and moves back if the API refuses
    if (!(await moveItem(item.id, stage))) {
      setLoaded(before)
      setMoveFailed(`${item.title} couldn't be moved. Please try again.`)
    }
  }

  if (loaded === null) return <p role="status">Loading Board…</p>
  if (loaded === 'missing')
    return <p role="alert">This Tracker doesn&apos;t exist.</p>

  const { tracker, items } = loaded
  if (tracker.archived_at)
    return (
      <section>
        <h2>{tracker.name}</h2>
        <p>This Tracker is archived. Restore it to see its Board again.</p>
        <button
          type="button"
          className={form.button}
          onClick={() => setArchived(false)}
        >
          Restore Tracker
        </button>
      </section>
    )

  return (
    <section>
      <div className={form.links}>
        <h2>{tracker.name}</h2>
        <span className={form.muted}>
          {tracker.milestones}{' '}
          {tracker.milestones === 1 ? 'Milestone' : 'Milestones'}
        </span>
        <Link to={`/trackers/${tracker.id}/table`}>Table</Link>
        <Link to={`/trackers/${tracker.id}/settings`}>Settings</Link>
        <button type="button" onClick={() => setArchived(true)}>
          Archive Tracker
        </button>
      </div>
      {moveFailed && (
        <p role="alert" className={form.errors}>
          {moveFailed}
        </p>
      )}
      <fieldset className={styles.filter}>
        <legend>Show</legend>
        <label>
          <input
            type="radio"
            name="show"
            checked={!showClosed}
            onChange={() => setShowClosed(false)}
          />{' '}
          Active Items
        </label>
        <label>
          <input
            type="radio"
            name="show"
            checked={showClosed}
            onChange={() => setShowClosed(true)}
          />{' '}
          Closed Items
        </label>
      </fieldset>
      {onlyStage && (
        <p>
          <Link to={`/trackers/${tracker.id}`}>Show all Stages</Link>
        </p>
      )}
      {tracker.email_import && (
        <Suggestions
          tracker={tracker}
          onAccepted={() => setRestored((n) => n + 1)}
        />
      )}
      <ol className={styles.board} aria-label="Stages">
        {tracker.stages
          .filter((stage) => !onlyStage || stage.id === onlyStage)
          .map((stage) => {
            const here = items.filter((item) => item.stage === stage.id)
            return (
              <li key={stage.id} className={styles.column}>
                <h3 className={styles.stage}>{stage.name}</h3>
                {here.length === 0 ? (
                  <p className={styles.empty}>No Items</p>
                ) : (
                  <ul className={styles.items} aria-label={stage.name}>
                    {here.map((item) => (
                      <li key={item.id} className={styles.item}>
                        <Link to={`/items/${item.id}`}>{item.title}</Link>
                        {item.closed_at ? (
                          <p className={styles.outcome}>
                            {
                              tracker.outcomes.find(
                                (o) => o.id === item.outcome,
                              )?.label
                            }
                          </p>
                        ) : (
                          <select
                            aria-label={`Move ${item.title}`}
                            className={styles.move}
                            value={item.stage}
                            onChange={(e) => move(item, Number(e.target.value))}
                          >
                            {tracker.stages.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
      </ol>

      {!showClosed && (
        <>
          <h3>New Item</h3>
          <form className={form.form} onSubmit={onSubmit} noValidate>
            <FormErrors
              errors={errors.form ?? errors.stage ?? errors.tracker}
            />
            <Field
              label="Title"
              name="title"
              required
              maxLength={200}
              errors={errors.title}
            />
            <div className={form.field}>
              <label htmlFor="stage">Stage</label>
              <select id="stage" name="stage">
                {tracker.stages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.name}
                  </option>
                ))}
              </select>
            </div>
            <button className={form.button} disabled={pending}>
              Add Item
            </button>
          </form>
        </>
      )}
    </section>
  )
}
