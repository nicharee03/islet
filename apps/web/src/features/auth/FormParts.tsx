import { useId, type ComponentProps, type ReactNode } from 'react'
import styles from './Form.module.css'

export function Field({
  label,
  errors,
  ...input
}: { label: string; errors?: string[] } & ComponentProps<'input'>) {
  const id = useId()
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        aria-invalid={errors ? true : undefined}
        aria-describedby={errors ? `${id}-errors` : undefined}
        {...input}
      />
      {errors && (
        <ul id={`${id}-errors`} className={styles.errors}>
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function FormErrors({ errors }: { errors?: string[] }) {
  if (!errors) return null
  return (
    <div role="alert" className={styles.errors}>
      {errors.map((e) => (
        <p key={e}>{e}</p>
      ))}
    </div>
  )
}

export function AuthCard({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <main className={styles.card}>
      <h1>{title}</h1>
      {children}
    </main>
  )
}
