/** Messages by field name. `form` holds messages that aren't about one field. */
export type FieldErrors = Record<string, string[]>

const GENERIC = 'Something went wrong. Please try again.'

/**
 * Reads a DRF error body, such as `{"email": ["…"], "non_field_errors": ["…"]}`.
 * Nested messages, such as `{"values": {"3": ["…"]}}`, are keyed `values.3`.
 */
export function fieldErrors(body: unknown): FieldErrors {
  if (typeof body !== 'object' || body === null) return { form: [GENERIC] }
  const errors: FieldErrors = {}
  const read = (value: unknown, field: string) => {
    if (Array.isArray(value)) errors[field] = value.map(String)
    else if (typeof value === 'object' && value !== null)
      for (const [key, inner] of Object.entries(value))
        read(inner, `${field}.${key}`)
    else errors[field] = [String(value)]
  }
  for (const [key, value] of Object.entries(body))
    read(value, key === 'non_field_errors' || key === 'detail' ? 'form' : key)
  return errors
}
