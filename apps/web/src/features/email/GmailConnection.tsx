import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { api, type Schemas } from '../../shared/api/client'
import { fieldErrors } from '../../shared/api/errors'
import styles from '../../shared/forms/Form.module.css'
import { FormErrors } from '../../shared/forms/FormParts'

type Status = Schemas['GmailStatus']

/** Connect or disconnect Gmail for Email import, after agreeing to the notice. */
export function GmailConnection() {
  const [status, setStatus] = useState<Status | null>(null)
  const [errors, setErrors] = useState<string[]>()
  const [params] = useSearchParams()
  const returned = params.get('gmail')

  useEffect(() => {
    let cancelled = false
    api
      .GET('/api/email/gmail/')
      .then(({ data }) => {
        if (!cancelled && data) setStatus(data)
      })
      .catch(() => {
        if (!cancelled) setErrors(fieldErrors(null).form)
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function run(
    request: Promise<{ data?: Status; error?: unknown; response: Response }>,
  ) {
    setErrors(undefined)
    try {
      const result = await request
      if (result.data) setStatus(result.data)
      else {
        const e = fieldErrors(result.error)
        setErrors(e.detail ?? e.form)
      }
    } catch {
      setErrors(fieldErrors(null).form)
    }
  }

  async function connect() {
    setErrors(undefined)
    try {
      const { data, error } = await api.POST('/api/email/gmail/connect/')
      if (data) window.location.assign(data.url)
      else {
        const e = fieldErrors(error)
        setErrors(e.detail ?? e.form)
      }
    } catch {
      setErrors(fieldErrors(null).form)
    }
  }

  if (status === null)
    return errors ? (
      <FormErrors errors={errors} />
    ) : (
      <p role="status">Loading Gmail…</p>
    )

  return (
    <section aria-labelledby="gmail-heading">
      <h3 id="gmail-heading">Email import</h3>
      <FormErrors errors={errors} />
      {returned === 'connected' && status.connected && (
        <p role="status">Gmail is connected.</p>
      )}
      {returned === 'failed' && (
        <p role="alert">Gmail wasn&apos;t connected. Please try again.</p>
      )}

      {!status.configured ? (
        <p className={styles.muted}>Gmail isn&apos;t set up on this server.</p>
      ) : !status.notice_agreed_at ? (
        <div role="group" aria-label="Notice">
          <p>
            Email import reads your Gmail when you ask. Islet picks likely job
            emails, and sends their text to Anthropic&apos;s API (Claude) to
            suggest changes. You accept each one. Islet never stores email
            bodies.
          </p>
          <button
            type="button"
            className={styles.button}
            onClick={() => run(api.POST('/api/email/notice/agree/'))}
          >
            I agree
          </button>
        </div>
      ) : status.connected && status.needs_reconnect ? (
        <>
          <p role="alert">
            Gmail access for {status.google_email} has expired.
          </p>
          <button type="button" className={styles.button} onClick={connect}>
            Reconnect Gmail
          </button>
        </>
      ) : status.connected ? (
        <>
          <p>Connected to {status.google_email}.</p>
          <button
            type="button"
            onClick={() => run(api.POST('/api/email/gmail/disconnect/'))}
          >
            Disconnect Gmail
          </button>
        </>
      ) : (
        <button type="button" className={styles.button} onClick={connect}>
          Connect Gmail
        </button>
      )}
    </section>
  )
}
