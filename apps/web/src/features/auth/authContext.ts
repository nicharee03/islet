import { createContext, useContext } from 'react'
import type { Schemas } from '../../shared/api/client'

export type User = Schemas['User']

export type Auth = {
  /** The signed-in user, or null when signed out. */
  user: User | null
  setUser: (user: User | null) => void
}

export const AuthContext = createContext<Auth | null>(null)

export function useAuth(): Auth {
  const auth = useContext(AuthContext)
  if (auth === null) throw new Error('useAuth must be used inside AuthProvider')
  return auth
}
