type Dated = { due_at?: string | null; due_date?: string | null }

/** A calendar date such as "2027-01-15", shown without any time zone shift. */
export const formatDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** When a Task is due, in the user's time zone, or null if it has no due date. */
export function formatDue(task: Dated, timeZone: string) {
  if (task.due_date) return formatDate(task.due_date)
  if (!task.due_at) return null
  return new Date(task.due_at).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  })
}

/** Just the time of a timed Task, in the user's time zone. */
export const formatTime = (dueAt: string, timeZone: string) =>
  new Date(dueAt).toLocaleTimeString(undefined, {
    timeStyle: 'short',
    timeZone,
  })

/**
 * The value for a datetime-local input. The API sends times in the user's time zone,
 * so the wall-clock part is the first 16 characters.
 */
export const toLocalInput = (dueAt: string) => dueAt.slice(0, 16)
