import { useEffect, useState } from 'react'
import { fetchHealth, type Health } from '../api/health'
import styles from './HealthStatus.module.css'

export function HealthStatus() {
  const [health, setHealth] = useState<Health | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchHealth().then((result) => {
      if (!cancelled) setHealth(result)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (health === null) return <p role="status">Checking API…</p>

  const ok = health.status === 'ok'
  return (
    <p role="status" className={ok ? styles.ok : styles.error}>
      API: {health.status} · Database: {health.database}
    </p>
  )
}
