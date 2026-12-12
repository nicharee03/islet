import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { text, useSubmit } from '../../shared/forms/useSubmit'
import { FieldInput } from './FieldInput'
import { readValues } from './readValues'
import { CloseItem } from './CloseItem'
import { moveItem } from './moveItem'
import { Notes } from './Notes'
import { StageHistory } from './StageHistory'
import { Tasks } from '../tasks/Tasks'

type Loaded = { item: Schemas['Item']; tracker: Schemas['TrackerDetail'] }

/** Item detail: its title and Field values, and its Notes. */
export function ItemPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const [loaded, setLoaded] = useState<Loaded | 'missing' | null>(null)
  const [saved, setSaved] = useState(false)
  const [saves, setSaves] = useState(0) // refills the form with the saved values
  const [moves, setMoves] = useState(0) // reloads the Stage history after a move
  const [moveFailed, setMoveFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load(): Promise<Loaded | 'missing'> {
      const { data: item } = await api.GET('/api/items/{id}/', {
        params: { path: { id } },
      })
      if (!item) return 'missing'
      const { data: tracker } = await api.GET('/api/trackers/{id}/', {
        params: { path: { id: item.tracker } },
      })
      return tracker ? { item, tracker } : 'missing'
    }
    load()
      .catch(() => 'missing' as const)
      .then((result) => {
        if (!cancelled) setLoaded(result)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const { errors, pending, onSubmit } = useSubmit(async (form) => {
    if (typeof loaded !== 'object' || loaded === null) throw new Error()
    setSaved(false)
    const result = await api.PATCH('/api/items/{id}/', {
      params: { path: { id } },
      body: {
        title: text(form, 'title'),
        values: readValues(form, loaded.tracker.fields),
      },
    })
    if (result.data) {
      setLoaded({ ...loaded, item: { ...loaded.item, ...result.data } })
      setSaved(true)
      setSaves(saves + 1)
    }
    return result
  })

  async function remove(tracker: number) {
    if (!window.confirm('Delete this Item and its Notes?')) return
    const { response } = await api.DELETE('/api/items/{id}/', {
      params: { path: { id } },
    })
    if (response.ok) navigate(`/trackers/${tracker}`)
  }

  async function move(stage: number) {
    if (typeof loaded !== 'object' || loaded === null) return
    const moved = await moveItem(id, stage)
    setMoveFailed(!moved)
    if (moved) {
      setLoaded({ ...loaded, item: { ...loaded.item, ...moved } })
      setMoves(moves + 1)
    }
  }

  if (loaded === null) return <p role="status">Loading Item…</p>
  if (loaded === 'missing')
    return <p role="alert">This Item doesn&apos;t exist.</p>

  const { item, tracker } = loaded
  return (
    <section>
      <p className={styles.muted}>
        <Link to={`/trackers/${tracker.id}`}>{tracker.name}</Link>
      </p>
      <h2>{item.title}</h2>
      <div className={styles.field}>
        <label htmlFor="item-stage">Stage</label>
        <select
          id="item-stage"
          value={item.stage}
          disabled={Boolean(item.closed_at)}
          onChange={(e) => move(Number(e.target.value))}
        >
          {tracker.stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {moveFailed && (
          <p role="alert" className={styles.errors}>
            The Item couldn&apos;t be moved. Please try again.
          </p>
        )}
      </div>
      <CloseItem
        item={item}
        outcomes={tracker.outcomes}
        onChange={(changed) =>
          setLoaded({ ...loaded, item: { ...item, ...changed } })
        }
      />
      <form key={saves} className={styles.form} onSubmit={onSubmit} noValidate>
        <FormErrors errors={errors.form ?? errors.values} />
        <Field
          label="Title"
          name="title"
          required
          maxLength={200}
          defaultValue={item.title}
          errors={errors.title}
        />
        {tracker.fields.map((field) => (
          <FieldInput
            key={field.id}
            field={field}
            value={item.values?.[field.id]}
            errors={errors[`values.${field.id}`]}
          />
        ))}
        <div className={styles.links}>
          <button className={styles.button} disabled={pending}>
            Save
          </button>
          <button type="button" onClick={() => remove(tracker.id)}>
            Delete Item
          </button>
        </div>
        {saved && <p role="status">Saved.</p>}
      </form>
      <Tasks item={item.id} />
      <StageHistory item={item.id} stages={tracker.stages} version={moves} />
      <Notes item={item.id} />
    </section>
  )
}
