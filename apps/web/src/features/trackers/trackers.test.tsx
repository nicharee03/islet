import { render, screen, within } from '@testing-library/react'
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
const tracker = {
  id: 7,
  name: 'Job Search 2027',
  template: 'job-applications',
  created_at: '2026-12-12T00:00:00Z',
  stages: ['Wishlist', 'Applied', 'Interview'].map((name, position) => ({
    id: position + 1,
    name,
    position,
  })),
  fields: [],
  outcomes: [],
}

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('Trackers', () => {
  it('creates a Tracker from a Template and opens its empty Board', async () => {
    const sent = stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/': { status: 200, body: [] },
      'GET /api/trackers/?archived=true': { status: 200, body: [] },
      'GET /api/templates/': templates,
      'POST /api/trackers/': { status: 201, body: tracker },
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/items/': { status: 200, body: [] },
    })
    renderAt('/')
    const user = userEvent.setup()

    expect(await screen.findByText(/No Trackers yet/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Name'), 'Job Search 2027')
    await user.click(screen.getByRole('button', { name: 'Create Tracker' }))

    expect(
      await screen.findByRole('heading', { name: 'Job Search 2027' }),
    ).toBeInTheDocument()
    const columns = within(
      screen.getByRole('list', { name: 'Stages' }),
    ).getAllByRole('heading')
    expect(columns.map((c) => c.textContent)).toEqual([
      'Wishlist',
      'Applied',
      'Interview',
    ])
    expect(sent['POST /api/trackers/']).toEqual({
      name: 'Job Search 2027',
      template: 'job-applications',
    })
  })

  it('lists existing Trackers as links to their Boards', async () => {
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/': { status: 200, body: [tracker] },
      'GET /api/trackers/?archived=true': { status: 200, body: [] },
      'GET /api/templates/': templates,
    })
    renderAt('/')

    expect(
      await screen.findByRole('link', { name: 'Job Search 2027' }),
    ).toHaveAttribute('href', '/trackers/7')
  })

  it('says so when a Tracker does not exist', async () => {
    stubApi({ 'GET /api/accounts/me/': me })
    renderAt('/trackers/99')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This Tracker doesn't exist.",
    )
  })
})
