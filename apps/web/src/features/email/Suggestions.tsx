import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import { fieldErrors } from '../../shared/api/errors'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { text, useSubmit } from '../../shared/forms/useSubmit'
import { formatDue } from '../../shared/due'
import { useAuth } from '../auth/authContext'
import { FieldInput } from '../trackers/FieldInput'
import { readValues } from '../trackers/readValues'

type Tracker = Schemas['TrackerDetail']
type Suggestion = Schemas['Suggestion']
type Item = Schemas['Item']

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "Check email" and the Tracker's pending Suggestions, oldest email first. */
export function Suggestions({
  tracker,
  onAccepted,
  onResolved,
}: {
  tracker: Tracker
  onAccepted: () => void
  /** Called when a Suggestion is accepted, rejected or dismissed. */
  onResolved?: () => void
}) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [openItems, setOpenItems] = useState<Item[]>([]) // to pick from, when Claude was unsure
  const [checks, setChecks] = useState(0) // reloads the list after a check
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState<string>()
  const [reconnect, setReconnect] = useState(false)
  const [errors, setErrors] = useState<string[]>()

  useEffect(() => {
    let cancelled = false
    api
      .GET('/api/email/trackers/{tracker_id}/suggestions/', {
        params: { path: { tracker_id: tracker.id } },
      })
      .then(({ data }) => {
        if (!cancelled && data) setSuggestions(data)
      })
      .catch(() => {})
    api
      .GET('/api/items/', {
        params: { query: { tracker: tracker.id, closed: false } },
      })
      .then(({ data }) => {
        if (!cancelled && data) setOpenItems(data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [tracker.id, checks])

  async function check() {
    setChecking(true)
    setErrors(undefined)
    setMessage(undefined)
    setReconnect(false)
    try {
      const { data, error } = await api.POST(
        '/api/email/trackers/{tracker_id}/check/',
        { params: { path: { tracker_id: tracker.id } } },
      )
      if (data?.needs_reconnect) setReconnect(true)
      else if (data) {
        setMessage(
          [
            `${plural(data.suggested, 'new Suggestion')}.`,
            data.failed > 0 &&
              `${plural(data.failed, 'email')} couldn't be read and will be tried next time.`,
            data.remaining > 0 &&
              `${plural(data.remaining, 'more email')} will be read next time.`,
          ]
            .filter(Boolean)
            .join(' '),
        )
        setChecks((n) => n + 1)
      } else {
        const e = fieldErrors(error)
        setErrors(e.detail ?? e.form)
      }
    } catch {
      setErrors(fieldErrors(null).form)
    } finally {
      setChecking(false)
    }
  }

  const remove = (id: number) =>
    setSuggestions((all) => all.filter((s) => s.id !== id))

  return (
    <section aria-labelledby="suggestions-heading">
      <div className={styles.links}>
        <h3 id="suggestions-heading">Suggestions</h3>
        <span className={styles.muted}>{suggestions.length} pending</span>
        <button type="button" onClick={check} disabled={checking}>
          {checking ? 'Checking email…' : 'Check email'}
        </button>
      </div>
      <FormErrors errors={errors} />
      {reconnect && (
        <p role="alert" className={styles.errors}>
          Gmail needs reconnecting. <Link to="/profile">Reconnect Gmail</Link>
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <ul aria-label="Suggestions">
        {suggestions.map((s) => (
          <SuggestionCard
            key={s.id}
            suggestion={s}
            tracker={tracker}
            openItems={openItems}
            onDone={(accepted) => {
              remove(s.id)
              onResolved?.()
              if (accepted) onAccepted()
            }}
          />
        ))}
      </ul>
    </section>
  )
}

function headline(s: Suggestion) {
  const item = s.item_title ?? 'an Item'
  if (s.kind === 'move') return `Move ${item} to ${s.stage_name}`
  if (s.kind === 'close') return `Close ${item} as ${s.outcome_label}`
  if (s.kind === 'task') return `Task on ${item}: ${s.title}`
  return `New Item: ${s.title}`
}

function SuggestionCard({
  suggestion,
  tracker,
  openItems,
  onDone,
}: {
  suggestion: Suggestion
  tracker: Tracker
  openItems: Item[]
  onDone: (accepted: boolean) => void
}) {
  const [rejectFailed, setRejectFailed] = useState(false)
  const isNew = suggestion.kind === 'new_item'
  const stale = suggestion.no_longer_applies
  const { errors, pending, onSubmit } = useSubmit(async (form) => {
    const body = isNew
      ? {
          title: text(form, 'title'),
          values: readValues(form, tracker.fields),
        }
      : suggestion.needs_item
        ? { item: Number(text(form, 'item')) || undefined }
        : {}
    const result = await api.POST(
      '/api/email/suggestions/{suggestion_id}/accept/',
      { params: { path: { suggestion_id: suggestion.id } }, body },
    )
    if (result.data) onDone(true)
    return result
  })

  async function reject() {
    setRejectFailed(false)
    const { response } = await api
      .DELETE('/api/email/suggestions/{suggestion_id}/', {
        params: { path: { suggestion_id: suggestion.id } },
      })
      .catch(() => ({ response: { ok: false } }))
    if (response.ok) onDone(false)
    else setRejectFailed(true)
  }

  const received = new Date(suggestion.email_date).toLocaleDateString()
  const timeZone = useAuth().user?.time_zone ?? 'UTC'
  const due = suggestion.kind === 'task' && formatDue(suggestion, timeZone)
  return (
    <li>
      <form
        className={styles.form}
        onSubmit={onSubmit}
        noValidate
        aria-label={`Suggestion: ${headline(suggestion)}`}
      >
        <p>
          <strong>{headline(suggestion)}</strong>
          {due && <> · due {due}</>}
          <br />
          <span className={styles.muted}>
            From “{suggestion.subject || '(no subject)'}”, {suggestion.sender},{' '}
            {received}
          </span>
        </p>
        <FormErrors errors={errors.form ?? errors.values ?? errors.detail} />
        {stale && (
          <p role="status" className={styles.muted}>
            No longer applies. {stale}
          </p>
        )}
        {suggestion.needs_item && !stale && (
          <div className={styles.field}>
            <label htmlFor={`item-${suggestion.id}`}>Which Item?</label>
            <select
              id={`item-${suggestion.id}`}
              name="item"
              aria-invalid={errors.item ? true : undefined}
            >
              <option value="">Pick an Item</option>
              {openItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
            {errors.item && <p className={styles.errors}>{errors.item[0]}</p>}
          </div>
        )}
        {isNew && (
          <details>
            <summary>Edit before accepting</summary>
            <Field
              label="Title"
              name="title"
              required
              maxLength={200}
              defaultValue={suggestion.title}
              errors={errors.title}
            />
            {tracker.fields.map((field) => (
              <FieldInput
                key={field.id}
                field={field}
                value={suggestion.values?.[field.id]}
                errors={errors[`values.${field.id}`]}
              />
            ))}
          </details>
        )}
        {rejectFailed && (
          <p role="alert" className={styles.errors}>
            The Suggestion couldn&apos;t be rejected. Please try again.
          </p>
        )}
        <div className={styles.links}>
          {!stale && (
            <button className={styles.button} disabled={pending}>
              Accept
            </button>
          )}
          <button type="button" onClick={reject}>
            {stale ? 'Dismiss' : 'Reject'}
          </button>
        </div>
      </form>
    </li>
  )
}
