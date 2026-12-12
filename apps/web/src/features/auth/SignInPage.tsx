import { Link, useLocation, useNavigate } from 'react-router'
import { api } from '../../shared/api/client'
import { useAuth } from './authContext'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { AuthCard } from './AuthCard'
import { text, useSubmit } from '../../shared/forms/useSubmit'

export function SignInPage() {
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/'
  const { errors, pending, onSubmit } = useSubmit(async (form) => {
    const result = await api.POST('/api/accounts/sign-in/', {
      body: { email: text(form, 'email'), password: text(form, 'password') },
    })
    if (result.data) {
      setUser(result.data)
      navigate(from, { replace: true })
    }
    return result
  })

  return (
    <AuthCard title="Sign in">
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
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          errors={errors.password}
        />
        <button className={styles.button} disabled={pending}>
          Sign in
        </button>
      </form>
      <p className={styles.links}>
        <Link to="/sign-up">Create an account</Link>
        <Link to="/forgot-password">Forgot your password?</Link>
      </p>
    </AuthCard>
  )
}
