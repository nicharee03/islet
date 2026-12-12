import type { Schemas } from '../../shared/api/client'

type FieldDef = Schemas['Field']

/** The form input name for a Field, or for one part of it, such as `-amount`. */
export const fieldName = (field: FieldDef, part = '') =>
  `field-${field.id}${part}`

/** Reads every Field's value from the form. An empty value is sent as null, which clears it. */
export function readValues(form: FormData, fields: FieldDef[]) {
  const text = (key: string) => String(form.get(key) ?? '').trim()
  return Object.fromEntries(
    fields.map((field) => {
      const raw = text(fieldName(field))
      switch (field.type) {
        case 'number':
          return [field.id, raw === '' ? null : Number(raw)]
        case 'money': {
          const amount = text(fieldName(field, '-amount'))
          const currency = text(fieldName(field, '-currency')).toUpperCase()
          return [field.id, amount || currency ? { amount, currency } : null]
        }
        case 'multiple_choice':
          return [field.id, form.getAll(fieldName(field)).map(String)]
        default:
          return [field.id, raw || null]
      }
    }),
  )
}
