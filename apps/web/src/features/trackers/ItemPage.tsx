import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { text, useSubmit } from '../../shared/forms/useSubmit'
import { FieldInput } from './FieldInput'
import { readValues } from './readValues'
import { Notes } from './Notes'

type Loaded = { item: Schemas['Item']; tracker: Schemas['TrackerDetail'] }

/** Item detail: its title and Field values, and its Notes. */
export function ItemPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const [loaded, setLoaded] = useState<Loaded | 'missing' | null>(null)
  const [saved, setSaved] = useState(false)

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

  if (loaded === null) return <p role="status">Loading Item…</p>
  if (loaded === 'missing')
    return <p role="alert">This Item doesn&apos;t exist.</p>

  const { item, tracker } = loaded
  const stage = tracker.stages.find((s) => s.id === item.stage)
  return (
    <section>
      <p className={styles.muted}>
        <Link to={`/trackers/${tracker.id}`}>{tracker.name}</Link> ·{' '}
        {stage?.name}
      </p>
      <h2>{item.title}</h2>
      <form
        key={item.updated_at}
        className={styles.form}
        onSubmit={onSubmit}
        noValidate
      >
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
      <Notes item={item.id} />
    </section>
  )
}
