import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'

const status = (over: object = {}) => ({
  configured: true,
  connected: false,
  google_email: '',
  connected_at: null,
  needs_reconnect: false,
  notice_agreed_at: null,
  ...over,
})
const agreed = { notice_agreed_at: '2026-12-12T09:00:00Z' }
const connected = {
  ...agreed,
  connected: true,
  google_email: 'ada@gmail.example',
}

function renderProfile(gmail: object, extra = {}, path = '/profile') {
  const sent = stubApi({
    'GET /api/accounts/me/': {
      status: 200,
      body: { email: 'a@example.com', time_zone: 'UTC' },
    },
    'GET /api/email/gmail/': { status: 200, body: status(gmail) },
    ...extra,
  })
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
  return sent
}

describe('Gmail connection', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks for agreement to the notice before Gmail can be connected', async () => {
    renderProfile(
      {},
      {
        'POST /api/email/notice/agree/': { status: 200, body: status(agreed) },
      },
    )
    const user = userEvent.setup()

    expect(await screen.findByText(/Anthropic's API/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Connect Gmail' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'I agree' }))

    expect(
      await screen.findByRole('button', { name: 'Connect Gmail' }),
    ).toBeInTheDocument()
  })

  it('sends the browser to Google to connect', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    renderProfile(agreed, {
      'POST /api/email/gmail/connect/': {
        status: 200,
        body: { url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' },
      },
    })
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole('button', { name: 'Connect Gmail' }),
    )

    expect(assign).toHaveBeenCalledWith(
      'https://accounts.google.com/o/oauth2/v2/auth?x=1',
    )
  })

  it('shows the connected account and disconnects', async () => {
    renderProfile(
      connected,
      {
        'POST /api/email/gmail/disconnect/': {
          status: 200,
          body: status(agreed),
        },
      },
      '/profile?gmail=connected',
    )
    const user = userEvent.setup()

    expect(
      await screen.findByText('Connected to ada@gmail.example.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Gmail is connected.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Disconnect Gmail' }))

    expect(
      await screen.findByRole('button', { name: 'Connect Gmail' }),
    ).toBeInTheDocument()
  })

  it('asks to reconnect when access has expired', async () => {
    renderProfile({ ...connected, needs_reconnect: true })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'ada@gmail.example has expired',
    )
    expect(
      screen.getByRole('button', { name: 'Reconnect Gmail' }),
    ).toBeInTheDocument()
  })

  it('says when connecting failed', async () => {
    renderProfile(agreed, {}, '/profile?gmail=failed')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Gmail wasn't connected",
    )
  })

  it('says when Gmail isn’t set up on this server', async () => {
    renderProfile({ configured: false })

    expect(
      await screen.findByText("Gmail isn't set up on this server."),
    ).toBeInTheDocument()
  })
})
