import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'

function renderProfile(importReply: { status: number; body?: unknown }) {
  const sent = stubApi({
    'GET /api/accounts/me/': {
      status: 200,
      body: { email: 'a@example.com', time_zone: 'UTC' },
    },
    'GET /api/email/gmail/': {
      status: 200,
      body: { configured: false, connected: false, needs_reconnect: false },
    },
    'POST /api/portability/import/': importReply,
  })
  render(
    <MemoryRouter initialEntries={['/profile']}>
      <App />
    </MemoryRouter>,
  )
  return sent
}

const file = (text: string) =>
  new File([text], 'islet-export.json', { type: 'application/json' })

describe('Your data', () => {
  it('links to the export download', async () => {
    renderProfile({ status: 201 })

    const link = await screen.findByRole('link', {
      name: 'Export all your data',
    })
    expect(link).toHaveAttribute('href', '/api/portability/export/')
  })

  it('imports a chosen export and says where to find it', async () => {
    const sent = renderProfile({ status: 201 })
    const user = userEvent.setup()

    await user.upload(
      await screen.findByLabelText(/Import an export/),
      file('{"format":"islet","version":1}'),
    )

    expect(await screen.findByText(/^Imported\./)).toBeVisible()
    expect(sent['POST /api/portability/import/']).toEqual({
      format: 'islet',
      version: 1,
    })
  })

  it("shows why an import was refused, and doesn't send a file that isn't JSON", async () => {
    const sent = renderProfile({
      status: 400,
      body: { detail: ['Import only works into an empty account.'] },
    })
    const user = userEvent.setup()
    const input = await screen.findByLabelText(/Import an export/)

    await user.upload(input, file('not json'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "The file isn't an Islet export.",
    )
    expect(sent['POST /api/portability/import/']).toBeUndefined()

    await user.upload(input, file('{}'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Import only works into an empty account.',
    )
  })
})
