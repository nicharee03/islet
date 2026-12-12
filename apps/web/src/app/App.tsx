import styles from './App.module.css'
import { HealthStatus } from '../features/health/HealthStatus'

export function App() {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Islet</h1>
      <HealthStatus />
    </main>
  )
}
