import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { App } from './App'

type Reply = { status: number; body?: unknown }
const ada = { email: 'ada@example.com', time_zone: 'Europe/London' }

/** Stubs fetch with replies keyed by "METHOD /path", and records request bodies. */
function stubApi(replies: Record<string, Reply>) {
  const sent: Record<string, unknown> = {}
  vi.stubGlobal('fetch', async (request: Request) => {
    const key = `${request.method} ${new URL(request.url).pathname}`
    const text = await request.text()
    if (text) sent[key] = JSON.parse(text)
    const reply = replies[key] ?? { status: 404, body: { detail: 'Not found' } }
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

const signedOut: Reply = { status: 403, body: { detail: 'Not signed in.' } }
const health: Reply = { status: 200, body: { status: 'ok', database: 'ok' } }

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('App', () => {
  it('sends a signed-out visitor from a protected page to sign-in', async () => {
    stubApi({ 'GET /api/accounts/me/': signedOut })
    renderAt('/profile')

    expect(
      await screen.findByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument()
  })

  it('signs in and returns to the page the visitor asked for', async () => {
    const sent = stubApi({
      'GET /api/accounts/me/': signedOut,
      'POST /api/accounts/sign-in/': { status: 200, body: ada },
    })
    renderAt('/profile')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Email'), ada.email)
    await user.type(screen.getByLabelText('Password'), 'a-passphrase')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(
      await screen.findByRole('heading', { name: 'Profile' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Time zone')).toHaveValue('Europe/London')
    expect(sent['POST /api/accounts/sign-in/']).toEqual({
      email: ada.email,
      password: 'a-passphrase',
    })
  })

  it('shows why sign-in failed', async () => {
    stubApi({
      'GET /api/accounts/me/': signedOut,
      'POST /api/accounts/sign-in/': {
        status: 400,
        body: { non_field_errors: ['Email or password is incorrect.'] },
      },
    })
    renderAt('/sign-in')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Email'), ada.email)
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Email or password is incorrect.',
    )
  })

  it('sends the CSRF token with changes', async () => {
    document.cookie = 'csrftoken=abc123'
    let token: string | null = null
    stubApi({ 'GET /api/accounts/me/': signedOut })
    const stubbed = globalThis.fetch
    vi.stubGlobal('fetch', async (request: Request) => {
      if (request.method === 'POST') token = request.headers.get('X-CSRFToken')
      return stubbed(request)
    })
    renderAt('/forgot-password')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Email'), ada.email)
    await user.click(screen.getByRole('button', { name: 'Send reset link' }))

    await screen.findByRole('alert')
    expect(token).toBe('abc123')
  })

  it('signs up with the browser time zone and shows field errors', async () => {
    const sent = stubApi({
      'GET /api/accounts/me/': signedOut,
      'POST /api/accounts/sign-up/': {
        status: 400,
        body: { password: ['This password is too common.'] },
      },
    })
    renderAt('/sign-up')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Email'), ada.email)
    await user.type(screen.getByLabelText('Password'), 'password')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(
      await screen.findByText('This password is too common.'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    expect(sent['POST /api/accounts/sign-up/']).toMatchObject({
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
  })

  it('signs out back to the sign-in page', async () => {
    stubApi({
      'GET /api/accounts/me/': { status: 200, body: ada },
      'GET /api/health/': health,
      'POST /api/accounts/sign-out/': { status: 204 },
    })
    renderAt('/')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect(
      await screen.findByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument()
  })
})
