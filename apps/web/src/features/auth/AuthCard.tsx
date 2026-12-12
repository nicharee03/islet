import type { ReactNode } from 'react'
import styles from '../../shared/forms/Form.module.css'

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
