import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../../shared/api/client'
import { fieldErrors } from '../../shared/api/errors'
import styles from '../../shared/forms/Form.module.css'
import { FormErrors } from '../../shared/forms/FormParts'

/** Download everything as one file, or restore such a file into an empty account. */
export function YourData() {
  const [errors, setErrors] = useState<string[]>()
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function restore(file: File) {
    setErrors(undefined)
    setBusy(true)
    try {
      let body: Record<string, unknown>
      try {
        body = JSON.parse(await file.text())
      } catch {
        setErrors(["The file isn't an Islet export."])
        return
      }
      const { response, error } = await api.POST('/api/portability/import/', {
        body,
      })
      if (response.ok) setDone(true)
      else {
        const e = fieldErrors(error)
        setErrors(e.detail ?? e.form)
      }
    } catch {
      setErrors(fieldErrors(null).form)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="your-data-heading">
      <h3 id="your-data-heading">Your data</h3>
      <p>
        {/* A plain link, so the browser downloads the file with your session */}
        <a href="/api/portability/export/" download>
          Export all your data
        </a>
      </p>
      {done ? (
        <p role="status">
          Imported. <Link to="/trackers">See your Trackers</Link>.
        </p>
      ) : (
        <div className={styles.form}>
          <label>
            Import an export into this account (only while it&apos;s empty)
            <input
              type="file"
              accept="application/json,.json"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) restore(file)
              }}
            />
          </label>
          <FormErrors errors={errors} />
        </div>
      )}
    </section>
  )
}
