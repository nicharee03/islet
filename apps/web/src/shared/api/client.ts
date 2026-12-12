import createClient from 'openapi-fetch'
import type { components, paths } from './schema'

/** The typed API client. Every request carries Django's CSRF token, which unsafe ones need. */
export const api = createClient<paths>({
  baseUrl: window.location.origin,
  // Looked up per request so tests can stub the global fetch.
  fetch: (request) => globalThis.fetch(request),
})

api.use({
  onRequest({ request }) {
    const token = /(?:^|;\s*)csrftoken=([^;]+)/.exec(document.cookie)?.[1]
    if (token) request.headers.set('X-CSRFToken', token)
    return request
  },
})

export type Schemas = components['schemas']
