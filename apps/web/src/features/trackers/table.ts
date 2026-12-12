import type { Schemas } from '../../shared/api/client'

type Item = Schemas['Item']
type FieldDef = Schemas['Field']
type Money = { amount: string; currency: string }

/** A sortable column: the Item's title or Stage, or one of its Fields. */
export type Column = 'title' | 'stage' | number
export type Sort = { column: Column; descending: boolean }

/** Filters that all have to match. `null` means "any". */
export type Filters = {
  stage: number | null
  status: 'open' | 'closed' | null
  choices: Record<number, string | null>
}

const text = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
})

/** A value's sort key for its Field type, or null when the Item has no value. */
function key(field: FieldDef, value: unknown): string | number | null {
  if (value == null || value === '') return null
  switch (field.type) {
    case 'number':
      return value as number
    case 'money':
      return Number((value as Money).amount)
    case 'multiple_choice':
      return (value as string[]).length ? (value as string[]).join(', ') : null
    default:
      // Dates are YYYY-MM-DD, so comparing them as text is chronological.
      return String(value)
  }
}

function compare(a: string | number, b: string | number) {
  return typeof a === 'number' && typeof b === 'number'
    ? a - b
    : text.compare(String(a), String(b))
}

/**
 * Sorts Items by a column, using the right order for each Field type. Items without a
 * value always go last, in either direction. Ties keep their original order.
 */
export function sortItems(
  items: Item[],
  sort: Sort,
  fields: FieldDef[],
  stages: Schemas['Stage'][],
): Item[] {
  const field = fields.find((f) => f.id === sort.column)
  const keyOf = (item: Item): string | number | null => {
    if (sort.column === 'title') return item.title
    if (sort.column === 'stage')
      return stages.find((s) => s.id === item.stage)?.position ?? null
    return field ? key(field, item.values?.[field.id]) : null
  }
  const keyed = items.map((item, index) => ({ item, index, key: keyOf(item) }))
  keyed.sort((a, b) => {
    if (a.key === null || b.key === null)
      return a.key === b.key ? a.index - b.index : a.key === null ? 1 : -1
    const order = compare(a.key, b.key)
    return (sort.descending ? -order : order) || a.index - b.index
  })
  return keyed.map((k) => k.item)
}

/** Keeps the Items that match every filter. */
export function filterItems(items: Item[], filters: Filters): Item[] {
  return items.filter((item) => {
    if (filters.stage !== null && item.stage !== filters.stage) return false
    if (filters.status === 'open' && item.closed_at) return false
    if (filters.status === 'closed' && !item.closed_at) return false
    return Object.entries(filters.choices).every(([fieldId, choice]) => {
      if (choice === null) return true
      const value = item.values?.[fieldId]
      return Array.isArray(value) ? value.includes(choice) : value === choice
    })
  })
}

/** A value formatted for a table cell. */
export function formatValue(field: FieldDef, value: unknown): string {
  if (value == null || value === '') return ''
  switch (field.type) {
    case 'money': {
      const { amount, currency } = value as Money
      try {
        return new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency,
        }).format(Number(amount))
      } catch {
        return `${currency} ${amount}` // a currency code Intl doesn't know
      }
    }
    case 'date':
      return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
        dateStyle: 'medium',
        timeZone: 'UTC',
      })
    case 'multiple_choice':
      return (value as string[]).join(', ')
    default:
      return String(value)
  }
}
