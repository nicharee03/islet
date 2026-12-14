import { useEffect, useState } from 'react'
import { api, type Schemas } from '../../shared/api/client'

type Source = Schemas['TrackerDetail']

/**
 * The Trackers that read email, and how many Suggestions wait across them. Counted again
 * whenever `reloads` changes.
 */
export function useWaiting(trackerIds: number[], reloads: number) {
  const [sources, setSources] = useState<Source[]>([])
  const [waiting, setWaiting] = useState(0)
  const ids = trackerIds.join(',')

  useEffect(() => {
    let cancelled = false
    // shortcut: one request per Tracker, fine for a handful; give the API one endpoint for
    // all pending Suggestions when users keep many Trackers.
    Promise.all(
      (ids ? ids.split(',').map(Number) : []).map((id) =>
        api
          .GET('/api/trackers/{id}/', { params: { path: { id } } })
          .then(({ data }) => data)
          .catch(() => undefined),
      ),
    ).then(async (details) => {
      const reading = details.filter((t): t is Source => !!t?.email_import)
      const lists = await Promise.all(
        reading.map((t) =>
          api
            .GET('/api/email/trackers/{tracker_id}/suggestions/', {
              params: { path: { tracker_id: t.id } },
            })
            .then(({ data }) => data?.length ?? 0)
            .catch(() => 0),
        ),
      )
      if (cancelled) return
      setSources(reading)
      setWaiting(lists.reduce((sum, n) => sum + n, 0))
    })
    return () => {
      cancelled = true
    }
  }, [ids, reloads])

  return { sources, waiting }
}
