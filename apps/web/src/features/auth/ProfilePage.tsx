import { useState } from 'react'
import { api } from '../../shared/api/client'
import { useAuth } from './authContext'
import styles from '../../shared/forms/Form.module.css'
import { FormErrors } from '../../shared/forms/FormParts'
import { text, useSubmit } from '../../shared/forms/useSubmit'
import { GmailConnection } from '../email/GmailConnection'
import { YourData } from '../portability/YourData'

export function ProfilePage() {
  const { user, setUser } = useAuth()
  const [saved, setSaved] = useState(false)
  const { errors, pending, onSubmit } = useSubmit(async (form) => {
    setSaved(false)
    const result = await api.PATCH('/api/accounts/me/', {
      body: { time_zone: text(form, 'time_zone') },
    })
    if (result.data) {
      setUser(result.data)
      setSaved(true)
    }
    return result
  })
  if (user === null) return null

  // The browser's list, plus the saved value in case the browser doesn't know it.
  const zones = Intl.supportedValuesOf('timeZone')
  if (!zones.includes(user.time_zone)) zones.unshift(user.time_zone)

  return (
    <section>
      <h2>Profile</h2>
      <p>Email: {user.email}</p>
      <form className={styles.form} onSubmit={onSubmit}>
        <FormErrors errors={errors.form ?? errors.time_zone} />
        <div className={styles.field}>
          <label htmlFor="time-zone">Time zone</label>
          <select id="time-zone" name="time_zone" defaultValue={user.time_zone}>
            {zones.map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
        </div>
        <button className={styles.button} disabled={pending}>
          Save
        </button>
        {saved && <p role="status">Saved.</p>}
      </form>
      <GmailConnection />
      <YourData />
    </section>
  )
}
