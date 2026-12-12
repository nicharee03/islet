import { describe, expect, it, vi } from 'vitest'
import { fetchHealth } from './api'

const respondWith = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
  )

describe('fetchHealth', () => {
  it('returns the API health when the response is valid', async () => {
    respondWith({ status: 'ok', database: 'ok' })
    expect(await fetchHealth()).toEqual({ status: 'ok', database: 'ok' })
  })

  it('passes through a 503 error body', async () => {
    respondWith({ status: 'error', database: 'unreachable' }, 503)
    expect(await fetchHealth()).toEqual({
      status: 'error',
      database: 'unreachable',
    })
  })

  it('reports an error when the API is unreachable', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await fetchHealth()).toEqual({
      status: 'error',
      database: 'unknown',
    })
  })

  it('reports an error when the response is not the expected shape', async () => {
    respondWith('<html>proxy error</html>', 502)
    expect(await fetchHealth()).toEqual({
      status: 'error',
      database: 'unknown',
    })
  })
})
