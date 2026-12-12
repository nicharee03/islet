import { useState } from 'react'
import { api, type Schemas } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'

type Item = Schemas['Item']

const when = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

/** Closes an Item with one of its Tracker's Outcomes, or reopens a closed one. */
export function CloseItem({
  item,
  outcomes,
  onChange,
}: {
  item: Item
  outcomes: Schemas['Outcome'][]
  onChange: (item: Item) => void
}) {
  const [outcome, setOutcome] = useState(outcomes[0]?.id)
  const [failed, setFailed] = useState(false)

  async function send(close: boolean) {
    const path = { params: { path: { id: item.id } } }
    const { data } = close
      ? await api.POST('/api/items/{id}/close/', {
          ...path,
          body: { outcome: Number(outcome) },
        })
      : await api.POST('/api/items/{id}/reopen/', path)
    setFailed(!data)
    if (data) onChange(data)
  }

  const error = failed && (
    <p role="alert" className={styles.errors}>
      Something went wrong. Please try again.
    </p>
  )

  if (item.closed_at) {
    const label = outcomes.find((o) => o.id === item.outcome)?.label
    return (
      <section aria-label="Close or reopen">
        <p role="status">
          Closed as <strong>{label}</strong> on {when(item.closed_at)}.
        </p>
        <button type="button" onClick={() => send(false)}>
          Reopen Item
        </button>
        {error}
      </section>
    )
  }

  return (
    <section aria-label="Close or reopen" className={styles.links}>
      <label>
        Outcome{' '}
        <select
          value={outcome}
          onChange={(e) => setOutcome(Number(e.target.value))}
        >
          {outcomes.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <button type="button" onClick={() => send(true)}>
        Close Item
      </button>
      {error}
    </section>
  )
}
