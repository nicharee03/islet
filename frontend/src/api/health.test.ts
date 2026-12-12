import { describe, expect, it } from 'vitest'
import { fetchHealth } from './health'

const respondWith =
  (body: unknown, status = 200): typeof fetch =>
  async () =>
    new Response(JSON.stringify(body), { status })

describe('fetchHealth', () => {
  it('returns the API health when the response is valid', async () => {
    const health = await fetchHealth(
      respondWith({ status: 'ok', database: 'ok' }),
    )
    expect(health).toEqual({ status: 'ok', database: 'ok' })
  })

  it('passes through a 503 error body', async () => {
    const health = await fetchHealth(
      respondWith({ status: 'error', database: 'unreachable' }, 503),
    )
    expect(health).toEqual({ status: 'error', database: 'unreachable' })
  })

  it('reports an error when the API is unreachable', async () => {
    const failing: typeof fetch = async () => {
      throw new TypeError('Failed to fetch')
    }
    expect(await fetchHealth(failing)).toEqual({
      status: 'error',
      database: 'unknown',
    })
  })

  it('reports an error when the response is not the expected shape', async () => {
    expect(
      await fetchHealth(respondWith('<html>proxy error</html>', 502)),
    ).toEqual({
      status: 'error',
      database: 'unknown',
    })
  })
})
