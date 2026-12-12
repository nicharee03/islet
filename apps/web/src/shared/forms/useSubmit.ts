import { useState, type FormEvent } from 'react'
import { fieldErrors, type FieldErrors } from '../../shared/api/errors'

/** Runs `send` on submit and collects the errors from a failed response. */
export function useSubmit(
  send: (form: FormData) => Promise<{ response: Response; error?: unknown }>,
) {
  const [errors, setErrors] = useState<FieldErrors>({})
  const [pending, setPending] = useState(false)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setErrors({})
    try {
      const { response, error } = await send(form)
      if (!response.ok) setErrors(fieldErrors(error))
    } catch {
      setErrors(fieldErrors(null))
    } finally {
      setPending(false)
    }
  }

  return { errors, pending, onSubmit }
}

export const text = (form: FormData, name: string) =>
  String(form.get(name) ?? '')
