import { Link, Navigate, NavLink, Outlet, Route, Routes } from 'react-router'
import { api } from '../shared/api/client'
import { AuthProvider } from '../features/auth/AuthProvider'
import { useAuth } from '../features/auth/authContext'
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage'
import { ProfilePage } from '../features/auth/ProfilePage'
import { RequireAuth } from '../features/auth/RequireAuth'
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage'
import { SignInPage } from '../features/auth/SignInPage'
import { SignUpPage } from '../features/auth/SignUpPage'
import { HealthStatus } from '../features/health/HealthStatus'
import { UpcomingPage } from '../features/tasks/UpcomingPage'
import { BoardPage } from '../features/trackers/BoardPage'
import { ItemPage } from '../features/trackers/ItemPage'
import { SettingsPage } from '../features/trackers/SettingsPage'
import { TablePage } from '../features/trackers/TablePage'
import { TrackersPage } from '../features/trackers/TrackersPage'
import { WorldPage } from '../features/world/WorldPage'
import styles from './App.module.css'

export function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<RequireAuth />}>
          <Route element={<SignedInLayout />}>
            <Route index element={<TrackersPage />} />
            <Route path="trackers/:id" element={<BoardPage />} />
            <Route path="trackers/:id/table" element={<TablePage />} />
            <Route path="trackers/:id/settings" element={<SettingsPage />} />
            <Route path="items/:id" element={<ItemPage />} />
            <Route path="world" element={<WorldPage />} />
            <Route path="upcoming" element={<UpcomingPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>
        </Route>
        <Route path="sign-in" element={<SignInPage />} />
        <Route path="sign-up" element={<SignUpPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route
          path="reset-password/:uid/:token"
          element={<ResetPasswordPage />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  )
}

function SignedInLayout() {
  const { setUser } = useAuth()

  async function signOut() {
    const { response } = await api.POST('/api/accounts/sign-out/')
    if (response.ok) setUser(null)
  }

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <h1 className={styles.title}>
          <Link to="/">Islet</Link>
        </h1>
        <nav className={styles.nav}>
          <NavLink to="/world">World</NavLink>
          <NavLink to="/upcoming">Upcoming</NavLink>
          <NavLink to="/profile">Profile</NavLink>
          <button type="button" onClick={signOut}>
            Sign out
          </button>
        </nav>
      </header>
      <Outlet />
      <footer className={styles.footer}>
        <HealthStatus />
      </footer>
    </main>
  )
}
