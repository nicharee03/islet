import { describe, expect, it } from 'vitest'
import { fieldErrors } from './errors'

describe('fieldErrors', () => {
  it('keeps field messages and gathers the rest under form', () => {
    expect(
      fieldErrors({
        email: ['Taken.'],
        non_field_errors: ['Wrong password.'],
      }),
    ).toEqual({ email: ['Taken.'], form: ['Wrong password.'] })
  })

  it('treats a DRF detail message as a form message', () => {
    expect(fieldErrors({ detail: 'Request was throttled.' })).toEqual({
      form: ['Request was throttled.'],
    })
  })

  it('keys nested messages by their path', () => {
    expect(
      fieldErrors({
        values: { '3': ['Must be a link.'] },
        title: ['Required.'],
      }),
    ).toEqual({ 'values.3': ['Must be a link.'], title: ['Required.'] })
  })

  it('falls back to a generic message for a body it cannot read', () => {
    expect(fieldErrors('<html>Bad gateway</html>')).toEqual({
      form: ['Something went wrong. Please try again.'],
    })
  })
})
