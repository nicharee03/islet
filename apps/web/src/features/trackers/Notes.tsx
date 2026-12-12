import { useEffect, useState } from 'react'
import { api, type Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'
import { FormErrors } from '../../shared/forms/FormParts'
import { text, useSubmit } from '../../shared/forms/useSubmit'
import notes from './Notes.module.css'

type Note = Schemas['Note']

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

/** An Item's Notes, oldest first: add, edit and delete. */
export function Notes({ item }: { item: number }) {
  const [list, setList] = useState<Note[] | 'error' | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const [added, setAdded] = useState(0) // remounts the new-Note form to clear it

  useEffect(() => {
    let cancelled = false
    api
      .GET('/api/notes/', { params: { query: { item } } })
      .then(({ data }) => data ?? 'error')
      .catch(() => 'error' as const)
      .then((result) => {
        if (!cancelled) setList(result)
      })
    return () => {
      cancelled = true
    }
  }, [item])

  const add = useSubmit(async (form) => {
    const result = await api.POST('/api/notes/', {
      body: { item, text: text(form, 'text') },
    })
    if (result.data && Array.isArray(list)) {
      setList([...list, result.data])
      setAdded(added + 1)
    }
    return result
  })

  const edit = useSubmit(async (form) => {
    const id = Number(form.get('id'))
    const result = await api.PATCH('/api/notes/{id}/', {
      params: { path: { id } },
      body: { text: text(form, 'text') },
    })
    if (result.data && Array.isArray(list)) {
      setList(list.map((n) => (n.id === id ? result.data : n)))
      setEditing(null)
    }
    return result
  })

  async function remove(id: number) {
    const { response } = await api.DELETE('/api/notes/{id}/', {
      params: { path: { id } },
    })
    if (response.ok && Array.isArray(list))
      setList(list.filter((n) => n.id !== id))
  }

  if (list === null) return <p role="status">Loading Notes…</p>
  if (list === 'error')
    return <p role="alert">Notes couldn&apos;t be loaded.</p>

  return (
    <section aria-labelledby="notes-heading">
      <h3 id="notes-heading">Notes</h3>
      {list.length === 0 && <p className={styles.muted}>No Notes yet.</p>}
      <ol className={notes.list}>
        {list.map((note) => (
          <li key={note.id} className={notes.note}>
            <time dateTime={note.created_at} className={styles.muted}>
              {when(note.created_at)}
            </time>
            {editing === note.id ? (
              <form className={styles.form} onSubmit={edit.onSubmit}>
                <FormErrors errors={edit.errors.form ?? edit.errors.text} />
                <input type="hidden" name="id" value={note.id} />
                <textarea
                  name="text"
                  aria-label="Note"
                  rows={3}
                  defaultValue={note.text}
                />
                <div className={styles.links}>
                  <button className={styles.button} disabled={edit.pending}>
                    Save Note
                  </button>
                  <button type="button" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <p className={notes.text}>{note.text}</p>
                <div className={styles.links}>
                  <button type="button" onClick={() => setEditing(note.id)}>
                    Edit
                  </button>
                  <button type="button" onClick={() => remove(note.id)}>
                    Delete
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
      <form key={added} className={styles.form} onSubmit={add.onSubmit}>
        <FormErrors errors={add.errors.form ?? add.errors.text} />
        <textarea name="text" aria-label="New Note" rows={3} />
        <button className={styles.button} disabled={add.pending}>
          Add Note
        </button>
      </form>
    </section>
  )
}
