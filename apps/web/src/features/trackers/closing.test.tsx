import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'

const me = { status: 200, body: { email: 'a@example.com', time_zone: 'UTC' } }
const tracker = {
  id: 7,
  name: 'Job Search 2027',
  template: 'job-applications',
  created_at: '2026-12-12T00:00:00Z',
  archived_at: null,
  milestones: 3,
  stages: [
    { id: 1, name: 'Wishlist', position: 0 },
    { id: 2, name: 'Interview', position: 1 },
  ],
  fields: [],
  outcomes: [
    { id: 10, label: 'Offer accepted', kind: 'positive', position: 0 },
    { id: 11, label: 'Rejected', kind: 'negative', position: 1 },
  ],
}
const item = (id: number, title: string, closed = false) => ({
  id,
  tracker: 7,
  stage: 2,
  title,
  values: {},
  outcome: closed ? 11 : null,
  closed_at: closed ? '2027-01-10T09:00:00Z' : null,
  created_at: '2026-12-12T09:00:00Z',
  updated_at: '2026-12-12T09:00:00Z',
})

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('Closing Items', () => {
  it('shows only open Items on the Board, and closed ones with their Outcome under Closed', async () => {
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/items/?tracker=7&closed=false': {
        status: 200,
        body: [item(1, 'Globex')],
      },
      'GET /api/items/?tracker=7&closed=true': {
        status: 200,
        body: [item(2, 'Acme', true)],
      },
    })
    renderAt('/trackers/7')
    const user = userEvent.setup()

    expect(await screen.findByText('Globex')).toBeInTheDocument()
    expect(screen.getByText('3 Milestones')).toBeInTheDocument()
    expect(screen.queryByText('Acme')).toBeNull()

    await user.click(screen.getByLabelText('Closed Items'))

    const interview = within(
      await screen.findByRole('list', { name: 'Interview' }),
    )
    expect(interview.getByText('Acme')).toBeInTheDocument()
    expect(interview.getByText('Rejected')).toBeInTheDocument()
    expect(screen.queryByLabelText('Move Acme')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'New Item' })).toBeNull()
  })

  it('closes an Item with an Outcome and reopens it', async () => {
    const sent = stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/items/1/': { status: 200, body: item(1, 'Acme') },
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/notes/': { status: 200, body: [] },
      'GET /api/tasks/': { status: 200, body: [] },
      'GET /api/items/1/stage-changes/': { status: 200, body: [] },
      'POST /api/items/1/close/': { status: 200, body: item(1, 'Acme', true) },
      'POST /api/items/1/reopen/': { status: 200, body: item(1, 'Acme') },
    })
    renderAt('/items/1')
    const user = userEvent.setup()

    await user.selectOptions(
      await screen.findByLabelText('Outcome'),
      'Rejected',
    )
    await user.click(screen.getByRole('button', { name: 'Close Item' }))

    expect(await screen.findByText(/Closed as/)).toHaveTextContent(
      'Closed as Rejected',
    )
    expect(sent['POST /api/items/1/close/']).toEqual({ outcome: 11 })
    expect(screen.getByLabelText('Stage')).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Reopen Item' }))

    expect(
      await screen.findByRole('button', { name: 'Close Item' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Stage')).toBeEnabled()
  })
})
