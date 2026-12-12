import { useEffect, useState, type ReactNode } from 'react'
import { api } from '../../shared/api/client'
import { AuthContext, type User } from './authContext'

/** Loads the current user before rendering anything. This also sets the CSRF cookie. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    api
      .GET('/api/accounts/me/')
      .then(({ data }) => data ?? null)
      .catch(() => null)
      .then((me) => {
        if (!cancelled) setUser(me)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (user === undefined) return <p role="status">Loading…</p>
  return (
    <AuthContext.Provider value={{ user, setUser }}>
      {children}
    </AuthContext.Provider>
  )
}
