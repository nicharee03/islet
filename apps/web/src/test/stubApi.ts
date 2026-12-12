import { vi } from 'vitest'

export type Reply = { status: number; body?: unknown }

/**
 * Stubs fetch with replies keyed by "METHOD /path", or "METHOD /path?query" to tell
 * queries apart, and records request bodies.
 */
export function stubApi(replies: Record<string, Reply>) {
  const sent: Record<string, unknown> = {}
  vi.stubGlobal('fetch', async (request: Request) => {
    const url = new URL(request.url)
    const key = `${request.method} ${url.pathname}`
    const text = await request.text()
    if (text) sent[key] = JSON.parse(text)
    const reply = replies[key + url.search] ??
      replies[key] ?? { status: 404, body: { detail: 'Not found' } }
    return new Response(
      reply.body === undefined ? null : JSON.stringify(reply.body),
      {
        status: reply.status,
        headers: { 'Content-Type': 'application/json' },
      },
    )
  })
  return sent
}
