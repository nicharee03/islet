/** Messages by field name. `form` holds messages that aren't about one field. */
export type FieldErrors = Record<string, string[]>

const GENERIC = 'Something went wrong. Please try again.'

/** Reads a DRF error body, such as `{"email": ["…"], "non_field_errors": ["…"]}`. */
export function fieldErrors(body: unknown): FieldErrors {
  if (typeof body !== 'object' || body === null) return { form: [GENERIC] }
  const errors: FieldErrors = {}
  for (const [key, value] of Object.entries(body)) {
    const field = key === 'non_field_errors' || key === 'detail' ? 'form' : key
    errors[field] = Array.isArray(value) ? value.map(String) : [String(value)]
  }
  return errors
}
