import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import { fieldErrors } from '../../shared/api/errors'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { text, useSubmit } from '../../shared/forms/useSubmit'
import { FieldInput } from '../trackers/FieldInput'
import { readValues } from '../trackers/readValues'

type Tracker = Schemas['TrackerDetail']
type Suggestion = Schemas['Suggestion']

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "Check email" and the Tracker's pending Suggestions, oldest email first. */
export function Suggestions({
  tracker,
  onAccepted,
}: {
  tracker: Tracker
  onAccepted: () => void
}) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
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
            onDone={(accepted) => {
              remove(s.id)
              if (accepted) onAccepted()
            }}
          />
        ))}
      </ul>
    </section>
  )
}

function SuggestionCard({
  suggestion,
  tracker,
  onDone,
}: {
  suggestion: Suggestion
  tracker: Tracker
  onDone: (accepted: boolean) => void
}) {
  const [rejectFailed, setRejectFailed] = useState(false)
  const { errors, pending, onSubmit } = useSubmit(async (form) => {
    const result = await api.POST(
      '/api/email/suggestions/{suggestion_id}/accept/',
      {
        params: { path: { suggestion_id: suggestion.id } },
        body: {
          title: text(form, 'title'),
          values: readValues(form, tracker.fields),
        },
      },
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
  return (
    <li>
      <form
        className={styles.form}
        onSubmit={onSubmit}
        noValidate
        aria-label={`Suggestion: ${suggestion.title}`}
      >
        <p>
          <strong>New Item: {suggestion.title}</strong>
          <br />
          <span className={styles.muted}>
            From “{suggestion.subject || '(no subject)'}”, {suggestion.sender},{' '}
            {received}
          </span>
        </p>
        <FormErrors errors={errors.form ?? errors.values} />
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
        {rejectFailed && (
          <p role="alert" className={styles.errors}>
            The Suggestion couldn&apos;t be rejected. Please try again.
          </p>
        )}
        <div className={styles.links}>
          <button className={styles.button} disabled={pending}>
            Accept
          </button>
          <button type="button" onClick={reject}>
            Reject
          </button>
        </div>
      </form>
    </li>
  )
}
