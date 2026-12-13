import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'
import { formatDate } from '../../shared/due'

const me = (time_zone = 'UTC') => ({
  status: 200,
  body: { email: 'a@example.com', time_zone },
})
const tracker = {
  id: 7,
  name: 'Job Search 2027',
  template: 'job-applications',
  created_at: '2026-12-12T00:00:00Z',
  archived_at: null,
  stages: [{ id: 1, name: 'Wishlist', position: 0 }],
  fields: [],
  outcomes: [],
}
const item = {
  id: 1,
  tracker: 7,
  stage: 1,
  title: 'Acme',
  values: {},
  created_at: '2026-12-12T09:00:00Z',
  updated_at: '2026-12-12T09:00:00Z',
}
const task = (id: number, title: string, due: object = {}) => ({
  id,
  item: 1,
  title,
  due_at: null,
  due_date: null,
  completed_at: null,
  created_at: '2026-12-12T09:00:00Z',
  ...due,
})
const itemPage = (tasks: object[], extra = {}) => ({
  'GET /api/items/1/': { status: 200, body: item },
  'GET /api/trackers/7/': { status: 200, body: tracker },
  'GET /api/notes/': { status: 200, body: [] },
  'GET /api/items/1/stage-changes/': { status: 200, body: [] },
  'GET /api/tasks/': { status: 200, body: tasks },
  ...extra,
})

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('Tasks on an Item', () => {
  it('shows a timed Task in the user’s time zone and a dated one unshifted', async () => {
    stubApi({
      'GET /api/accounts/me/': me('Asia/Bangkok'),
      ...itemPage([
        task(1, 'Call back', { due_at: '2027-01-16T02:00:00Z' }),
        task(2, 'Apply', { due_date: '2027-01-15' }),
      ]),
    })
    renderAt('/items/1')

    const tasks = await screen.findByRole('list', { name: 'Tasks' })
    const [timed, dated] = within(tasks).getAllByRole('listitem')
    // Checked part by part, so the test passes in any locale.
    expect(timed).toHaveTextContent(/16/)
    expect(timed).toHaveTextContent(/\b0?9:00/) // 02:00 UTC is 09:00 in Bangkok
    expect(dated).toHaveTextContent(/15/)
    expect(dated).toHaveTextContent(/Fri/)
  })

  it('adds a Task due at a time, sending the wall-clock time to read in the user’s zone', async () => {
    const created = task(3, 'Take-home', {
      due_at: '2027-01-16T17:00:00+07:00',
    })
    const sent = stubApi({
      'GET /api/accounts/me/': me('Asia/Bangkok'),
      ...itemPage([], { 'POST /api/tasks/': { status: 201, body: created } }),
    })
    renderAt('/items/1')
    const user = userEvent.setup()

    const form = await screen.findByRole('form', { name: 'New Task' })
    await user.type(within(form).getByLabelText('Task'), 'Take-home')
    await user.selectOptions(within(form).getByLabelText('Due'), 'At a time')
    await user.type(within(form).getByLabelText('Due at'), '2027-01-16T17:00')
    await user.click(within(form).getByRole('button', { name: 'Add Task' }))

    expect(
      await screen.findByRole('checkbox', { name: 'Take-home' }),
    ).toBeInTheDocument()
    expect(sent['POST /api/tasks/']).toEqual({
      item: 1,
      title: 'Take-home',
      due_at: '2027-01-16T17:00',
      due_date: null,
    })
  })

  it('completes a Task', async () => {
    const open = task(1, 'Apply', { due_date: '2027-01-15' })
    const sent = stubApi({
      'GET /api/accounts/me/': me(),
      ...itemPage([open], {
        'PATCH /api/tasks/1/': {
          status: 200,
          body: { ...open, completed_at: '2027-01-14T10:00:00Z' },
        },
      }),
    })
    renderAt('/items/1')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('checkbox', { name: 'Apply' }))

    expect(screen.getByRole('checkbox', { name: 'Apply' })).toBeChecked()
    expect(sent['PATCH /api/tasks/1/']).toEqual({ completed: true })
  })
})

describe('Upcoming', () => {
  const upcoming = (
    id: number,
    title: string,
    day: string,
    urgency: string,
    due: object = { due_date: day },
  ) => ({
    id,
    item: 1,
    item_title: 'Acme',
    tracker: 7,
    tracker_name: 'Job Search 2027',
    title,
    due_at: null,
    due_date: null,
    day,
    urgency,
    ...due,
  })

  it('groups Tasks by day and labels overdue and due-soon ones', async () => {
    stubApi({
      'GET /api/accounts/me/': me(),
      'GET /api/tasks/upcoming/': {
        status: 200,
        body: [
          upcoming(1, 'Follow up', '2027-01-14', 'overdue'),
          upcoming(2, 'Apply', '2027-01-15', 'due_soon'),
          upcoming(3, 'Interview', '2027-01-15', 'due_soon', {
            due_at: '2027-01-15T14:00:00Z',
          }),
          upcoming(4, 'Offer call', '2027-01-20', 'later'),
        ],
      },
    })
    renderAt('/upcoming')

    const days = await screen.findAllByRole('heading', { level: 3 })
    expect(days.map((d) => d.textContent)).toEqual(
      ['2027-01-14', '2027-01-15', '2027-01-20'].map(formatDate),
    )
    const jan15 = within(
      screen.getByRole('list', { name: formatDate('2027-01-15') }),
    )
    expect(jan15.getAllByRole('listitem')).toHaveLength(2)
    expect(jan15.getByText(/\b(2|14):00/)).toBeInTheDocument()

    const item = (name: string) =>
      screen.getByRole('checkbox', { name }).closest('li')!
    expect(item('Follow up')).toHaveTextContent('Overdue')
    expect(item('Apply')).toHaveTextContent('Due soon')
    expect(item('Offer call')).not.toHaveTextContent(/Overdue|Due soon/)
  })

  it('removes a Task from Upcoming once it is completed', async () => {
    const sent = stubApi({
      'GET /api/accounts/me/': me(),
      'GET /api/tasks/upcoming/': {
        status: 200,
        body: [upcoming(1, 'Apply', '2027-01-15', 'due_soon')],
      },
      'PATCH /api/tasks/1/': { status: 200, body: task(1, 'Apply') },
    })
    renderAt('/upcoming')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('checkbox', { name: 'Apply' }))

    expect(await screen.findByText(/Nothing due/)).toBeInTheDocument()
    expect(sent['PATCH /api/tasks/1/']).toEqual({ completed: true })
  })
})
