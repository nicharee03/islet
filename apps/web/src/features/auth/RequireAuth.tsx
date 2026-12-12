import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from './authContext'

/** Renders its child routes for a signed-in user, and sends anyone else to sign-in. */
export function RequireAuth() {
  const { user } = useAuth()
  const location = useLocation()
  if (user === null) {
    return (
      <Navigate to="/sign-in" replace state={{ from: location.pathname }} />
    )
  }
  return <Outlet />
}
