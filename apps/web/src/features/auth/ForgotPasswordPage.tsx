import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../../shared/api/client'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { AuthCard } from './AuthCard'
import { text, useSubmit } from '../../shared/forms/useSubmit'

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false)
  const { errors, pending, onSubmit } = useSubmit(async (form) => {
    const result = await api.POST('/api/accounts/password-reset/', {
      body: { email: text(form, 'email') },
    })
    if (result.response.ok) setSent(true)
    return result
  })

  return (
    <AuthCard title="Reset your password">
      {sent ? (
        <p role="status">
          If an account uses that email, we&apos;ve sent it a link to reset the
          password.
        </p>
      ) : (
        <form className={styles.form} onSubmit={onSubmit} noValidate>
          <FormErrors errors={errors.form} />
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
            errors={errors.email}
          />
          <button className={styles.button} disabled={pending}>
            Send reset link
          </button>
        </form>
      )}
      <p className={styles.links}>
        <Link to="/sign-in">Back to sign in</Link>
      </p>
    </AuthCard>
  )
}
