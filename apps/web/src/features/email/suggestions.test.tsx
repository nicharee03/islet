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
  kind: 'new_item',
  item: null,
  item_title: null,
  stage: null,
  stage_name: null,
  outcome: null,
  outcome_label: null,
  due_at: null,
  due_date: null,
  needs_item: false,
  no_longer_applies: null,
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
      name: 'Suggestion: New Item: Acme - Backend engineer',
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
      name: 'Suggestion: New Item: Acme - Backend engineer',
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
      name: 'Suggestion: New Item: Acme - Backend engineer',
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
      name: 'Suggestion: New Item: Acme - Backend engineer',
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

  it('accepts a move of a matched Item', async () => {
    const sent = renderBoard({
      'GET /api/email/trackers/7/suggestions/': {
        status: 200,
        body: [
          {
            ...suggestion,
            kind: 'move',
            item: 4,
            item_title: 'Acme',
            stage: 2,
            stage_name: 'Interview',
          },
        ],
      },
      'POST /api/email/suggestions/9/accept/': { status: 201, body: { id: 4 } },
    })
    const user = userEvent.setup()
    const card = await screen.findByRole('form', {
      name: 'Suggestion: Move Acme to Interview',
    })

    expect(within(card).queryByText('Edit before accepting')).toBeNull()
    await user.click(within(card).getByRole('button', { name: 'Accept' }))

    expect(sent['POST /api/email/suggestions/9/accept/']).toEqual({})
    expect(await screen.findByText('0 pending')).toBeInTheDocument()
  })

  it('asks which Item when Claude was unsure', async () => {
    const sent = renderBoard({
      'GET /api/email/trackers/7/suggestions/': {
        status: 200,
        body: [
          {
            ...suggestion,
            kind: 'close',
            outcome: 11,
            outcome_label: 'Rejected',
            needs_item: true,
          },
        ],
      },
      'GET /api/items/': {
        status: 200,
        body: [{ id: 4, tracker: 7, stage: 1, title: 'Acme', values: {} }],
      },
      'POST /api/email/suggestions/9/accept/': { status: 201, body: { id: 4 } },
    })
    const user = userEvent.setup()
    const card = await screen.findByRole('form', {
      name: 'Suggestion: Close an Item as Rejected',
    })

    await user.selectOptions(
      await within(card).findByLabelText('Which Item?'),
      'Acme',
    )
    await user.click(within(card).getByRole('button', { name: 'Accept' }))

    expect(sent['POST /api/email/suggestions/9/accept/']).toEqual({ item: 4 })
  })

  it('only lets a Suggestion that no longer applies be dismissed', async () => {
    renderBoard({
      'GET /api/email/trackers/7/suggestions/': {
        status: 200,
        body: [
          {
            ...suggestion,
            kind: 'move',
            item_title: 'Acme',
            stage_name: 'Interview',
            no_longer_applies: 'Its Item is already closed.',
          },
        ],
      },
    })
    const card = await screen.findByRole('form', {
      name: 'Suggestion: Move Acme to Interview',
    })

    expect(
      within(card).getByText('No longer applies. Its Item is already closed.'),
    ).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Accept' })).toBeNull()
    expect(
      within(card).getByRole('button', { name: 'Dismiss' }),
    ).toBeInTheDocument()
  })

  it('accepts a Task on a matched Item, showing when it is due', async () => {
    const sent = renderBoard({
      'GET /api/email/trackers/7/suggestions/': {
        status: 200,
        body: [
          {
            ...suggestion,
            kind: 'task',
            title: 'Interview',
            item: 4,
            item_title: 'Acme',
            due_date: '2026-12-15',
          },
        ],
      },
      'POST /api/email/suggestions/9/accept/': { status: 201, body: { id: 4 } },
    })
    const user = userEvent.setup()
    const card = await screen.findByRole('form', {
      name: 'Suggestion: Task on Acme: Interview',
    })

    expect(within(card).getByText(/due/)).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Accept' }))

    expect(sent['POST /api/email/suggestions/9/accept/']).toEqual({})
  })
})
