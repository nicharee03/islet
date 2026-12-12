import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'

const me = { status: 200, body: { email: 'a@example.com', time_zone: 'UTC' } }
const templates = {
  status: 200,
  body: [{ slug: 'job-applications', name: 'Job Applications' }],
}
const tracker = (archived_at: string | null) => ({
  id: 7,
  name: 'Job Search 2027',
  template: 'job-applications',
  created_at: '2026-12-12T00:00:00Z',
  archived_at,
  stages: [{ id: 1, name: 'Wishlist', position: 0 }],
  fields: [],
  outcomes: [],
})
const active = tracker(null)
const archived = tracker('2026-12-13T00:00:00Z')

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('Archiving Trackers', () => {
  it('archives a Tracker from its Board and goes back to the list', async () => {
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/7/': { status: 200, body: active },
      'GET /api/items/': { status: 200, body: [] },
      'POST /api/trackers/7/archive/': { status: 200, body: archived },
      'GET /api/trackers/': { status: 200, body: [] },
      'GET /api/trackers/?archived=true': { status: 200, body: [archived] },
      'GET /api/templates/': templates,
    })
    renderAt('/trackers/7')
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole('button', { name: 'Archive Tracker' }),
    )

    expect(
      await screen.findByRole('heading', { name: 'Archived' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/No Trackers yet/)).toBeInTheDocument()
  })

  it('shows an Archived Tracker as archived instead of its Board', async () => {
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/7/': { status: 200, body: archived },
      'GET /api/items/': { status: 200, body: [] },
    })
    renderAt('/trackers/7')

    expect(await screen.findByText(/This Tracker is archived/)).toBeVisible()
    expect(screen.queryByRole('list', { name: 'Stages' })).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Restore Tracker' }),
    ).toBeInTheDocument()
  })

  it('restores an Archived Tracker into the list', async () => {
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/': { status: 200, body: [] },
      'GET /api/trackers/?archived=true': { status: 200, body: [archived] },
      'GET /api/templates/': templates,
      'POST /api/trackers/7/restore/': { status: 200, body: active },
    })
    renderAt('/')
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole('button', { name: 'Restore Job Search 2027' }),
    )

    expect(
      await screen.findByRole('link', { name: 'Job Search 2027' }),
    ).toHaveAttribute('href', '/trackers/7')
    expect(screen.queryByRole('heading', { name: 'Archived' })).toBeNull()
  })

  it('only deletes permanently once the name is typed', async () => {
    let deleted = false
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/': { status: 200, body: [] },
      'GET /api/trackers/?archived=true': { status: 200, body: [archived] },
      'GET /api/templates/': templates,
      get 'DELETE /api/trackers/7/'() {
        deleted = true
        return { status: 204 }
      },
    })
    renderAt('/')
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole('button', {
        name: 'Delete Job Search 2027 permanently',
      }),
    )
    const confirm = screen.getByRole('button', { name: 'Delete forever' })
    expect(confirm).toBeDisabled()
    await user.type(
      screen.getByLabelText("Type the Tracker's name to confirm"),
      'Job Search',
    )
    expect(confirm).toBeDisabled()
    await user.type(
      screen.getByLabelText("Type the Tracker's name to confirm"),
      ' 2027',
    )
    await user.click(confirm)

    expect(await screen.findByText(/No Trackers yet/)).toBeInTheDocument()
    expect(screen.queryByText('Job Search 2027')).toBeNull()
    expect(deleted).toBe(true)
  })
})
