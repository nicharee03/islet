import type { Schemas } from './api/client'

type Money = { amount: string; currency: string }

/** A Field value formatted for reading, or "" when there is none. */
export function formatValue(field: Schemas['Field'], value: unknown): string {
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
