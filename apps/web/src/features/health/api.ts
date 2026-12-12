import { api, type Schemas } from '../../shared/api/client'

export type Health = Schemas['Health']

/** Fetches API and database health. Any network or HTTP failure is reported as an error status. */
export async function fetchHealth(): Promise<Health> {
  try {
    const { data, error } = await api.GET('/api/health/')
    const body: unknown = data ?? error
    if (isHealth(body)) return body
  } catch {
    // fall through: the API is unreachable or returned something that isn't JSON
  }
  return { status: 'error', database: 'unknown' }
}

function isHealth(value: unknown): value is Health {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    (v.status === 'ok' || v.status === 'error') &&
    typeof v.database === 'string'
  )
}
