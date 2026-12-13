import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { stubApi, type Reply } from '../../test/stubApi'

const me = { status: 200, body: { email: 'a@example.com', time_zone: 'UTC' } }
const tracker = (emailImport = true) => ({
  id: 7,
  name: 'Job Search 2027',
  template: 'job-applications',
  created_at: '2026-12-12T00:00:00Z',
  archived_at: null,
  milestones: 0,
  stages: [{ id: 1, name: 'Applied', position: 0 }],
  fields: [{ id: 3, name: 'Company', type: 'text', choices: [], position: 0 }],
  outcomes: [],
  email_import: emailImport,
})
const suggestion = {
  id: 9,
  tracker: 7,
  subject: 'Thanks for applying',
  sender: 'jobs@acme.example',
  email_date: '2026-12-01T09:30:00Z',
  title: 'Acme - Backend engineer',
  values: { 3: 'Acme' },
}

function renderBoard(extra: Record<string, Reply> = {}, emailImport = true) {
  const sent = stubApi({
    'GET /api/accounts/me/': me,
    'GET /api/trackers/7/': { status: 200, body: tracker(emailImport) },
    'GET /api/items/': { status: 200, body: [] },
    'GET /api/email/trackers/7/suggestions/': {
      status: 200,
      body: [suggestion],
    },
    ...extra,
  })
  render(
    <MemoryRouter initialEntries={['/trackers/7']}>
      <App />
    </MemoryRouter>,
  )
  return sent
}

describe('Email Suggestions', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('has no Check email button when the Template has no email hints', async () => {
    renderBoard({}, false)

    expect(await screen.findByText('Job Search 2027')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check email' })).toBeNull()
  })

  it('lists pending Suggestions with a count and checks email', async () => {
    renderBoard({
      'POST /api/email/trackers/7/check/': {
        status: 200,
        body: { suggested: 1, failed: 1, remaining: 0, needs_reconnect: false },
      },
    })
    const user = userEvent.setup()

    const card = await screen.findByRole('form', {
      name: 'Suggestion: Acme - Backend engineer',
    })
    expect(screen.getByText('1 pending')).toBeInTheDocument()
    expect(within(card).getByText(/Thanks for applying/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Check email' }))

    expect(
      await screen.findByText(
        "1 new Suggestion. 1 email couldn't be read and will be tried next time.",
      ),
    ).toHaveAttribute('role', 'status')
  })

  it('accepts a Suggestion with edits', async () => {
    const sent = renderBoard({
      'POST /api/email/suggestions/9/accept/': {
        status: 201,
        body: { id: 50, title: 'Acme - SRE' },
      },
    })
    const user = userEvent.setup()
    const card = await screen.findByRole('form', {
      name: 'Suggestion: Acme - Backend engineer',
    })

    await user.click(within(card).getByText('Edit before accepting'))
    const title = within(card).getByLabelText('Title')
    await user.clear(title)
    await user.type(title, 'Acme - SRE')
    await user.click(within(card).getByRole('button', { name: 'Accept' }))

    expect(sent['POST /api/email/suggestions/9/accept/']).toEqual({
      title: 'Acme - SRE',
      values: { 3: 'Acme' },
    })
    expect(await screen.findByText('0 pending')).toBeInTheDocument()
  })

  it('shows why a Suggestion could not be accepted', async () => {
    renderBoard({
      'POST /api/email/suggestions/9/accept/': {
        status: 400,
        body: { values: { 3: ['Must be text.'] } },
      },
    })
    const user = userEvent.setup()
    const card = await screen.findByRole('form', {
      name: 'Suggestion: Acme - Backend engineer',
    })

    await user.click(within(card).getByRole('button', { name: 'Accept' }))

    expect(await within(card).findByText('Must be text.')).toBeInTheDocument()
    expect(screen.getByText('1 pending')).toBeInTheDocument()
  })

  it('rejects a Suggestion', async () => {
    renderBoard({
      'DELETE /api/email/suggestions/9/': { status: 204 },
    })
    const user = userEvent.setup()
    const card = await screen.findByRole('form', {
      name: 'Suggestion: Acme - Backend engineer',
    })

    await user.click(within(card).getByRole('button', { name: 'Reject' }))

    expect(await screen.findByText('0 pending')).toBeInTheDocument()
  })

  it('asks to reconnect Gmail when it has expired', async () => {
    renderBoard({
      'POST /api/email/trackers/7/check/': {
        status: 200,
        body: { suggested: 0, failed: 0, remaining: 0, needs_reconnect: true },
      },
    })
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Check email' }))

    expect(
      await screen.findByRole('link', { name: 'Reconnect Gmail' }),
    ).toHaveAttribute('href', '/profile')
  })

  it('shows why email could not be checked', async () => {
    renderBoard({
      'POST /api/email/trackers/7/check/': {
        status: 400,
        body: { detail: ['Connect Gmail before importing email.'] },
      },
    })
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Check email' }))

    expect(
      await screen.findByText('Connect Gmail before importing email.'),
    ).toBeInTheDocument()
  })
})
