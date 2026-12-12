import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { AuthCard } from './AuthCard'
import { text, useSubmit } from '../../shared/forms/useSubmit'

export function ResetPasswordPage() {
  const { uid = '', token = '' } = useParams()
  const [done, setDone] = useState(false)
  const { errors, pending, onSubmit } = useSubmit(async (form) => {
    const result = await api.POST('/api/accounts/password-reset/confirm/', {
      body: { uid, token, password: text(form, 'password') },
    })
    if (result.response.ok) setDone(true)
    return result
  })

  return (
    <AuthCard title="Choose a new password">
      {done ? (
        <p role="status">
          Your password has been changed. <Link to="/sign-in">Sign in</Link>
        </p>
      ) : (
        <form className={styles.form} onSubmit={onSubmit} noValidate>
          <FormErrors errors={errors.form} />
          <Field
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            errors={errors.password}
          />
          <button className={styles.button} disabled={pending}>
            Change password
          </button>
        </form>
      )}
    </AuthCard>
  )
}
