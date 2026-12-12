import { Link, useNavigate } from 'react-router'
import { api } from '../../shared/api/client'
import { useAuth } from './authContext'
import styles from '../../shared/forms/Form.module.css'
import { Field, FormErrors } from '../../shared/forms/FormParts'
import { AuthCard } from './AuthCard'
import { text, useSubmit } from '../../shared/forms/useSubmit'

export function SignUpPage() {
  const { setUser } = useAuth()
  const navigate = useNavigate()
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const { errors, pending, onSubmit } = useSubmit(async (form) => {
    const result = await api.POST('/api/accounts/sign-up/', {
      body: {
        email: text(form, 'email'),
        password: text(form, 'password'),
        time_zone: timeZone,
      },
    })
    if (result.data) {
      setUser(result.data)
      navigate('/', { replace: true })
    }
    return result
  })

  return (
    <AuthCard title="Create your account">
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <FormErrors errors={errors.form ?? errors.time_zone} />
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
          autoComplete="new-password"
          required
          errors={errors.password}
        />
        <p className={styles.muted}>
          Time zone: {timeZone}. You can change it in your profile.
        </p>
        <button className={styles.button} disabled={pending}>
          Create account
        </button>
      </form>
      <p className={styles.links}>
        <Link to="/sign-in">Already have an account? Sign in</Link>
      </p>
    </AuthCard>
  )
}
