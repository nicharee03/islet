import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'

const me = { status: 200, body: { email: 'a@example.com', time_zone: 'UTC' } }
const field = (
  id: number,
  name: string,
  type: string,
  choices: string[] = [],
) => ({
  id,
  name,
  type,
  choices,
  position: id,
})
const tracker = {
  id: 7,
  name: 'Job Search 2027',
  template: 'job-applications',
  created_at: '2026-12-12T00:00:00Z',
  stages: [
    { id: 1, name: 'Wishlist', position: 0 },
    { id: 2, name: 'Applied', position: 1 },
  ],
  fields: [
    field(1, 'Company', 'text'),
    field(2, 'Description', 'long_text'),
    field(3, 'Rounds', 'number'),
    field(4, 'Salary', 'money'),
    field(5, 'Date applied', 'date'),
    field(6, 'Job posting', 'link'),
    field(7, 'Work mode', 'single_choice', ['On-site', 'Remote']),
    field(8, 'Skills', 'multiple_choice', ['Frontend', 'Backend']),
  ],
  outcomes: [],
}
const item = (id: number, title: string, stage: number, values = {}) => ({
  id,
  tracker: 7,
  stage,
  title,
  values,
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

describe('Items', () => {
  it('shows each Item in its Stage on the Board', async () => {
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/items/': {
        status: 200,
        body: [item(1, 'Acme', 2), item(2, 'Globex', 1)],
      },
    })
    renderAt('/trackers/7')

    const applied = await screen.findByRole('list', { name: 'Applied' })
    expect(within(applied).getByRole('link', { name: 'Acme' })).toHaveAttribute(
      'href',
      '/items/1',
    )
    expect(
      within(screen.getByRole('list', { name: 'Wishlist' })).getByText(
        'Globex',
      ),
    ).toBeInTheDocument()
  })

  it('adds an Item in the chosen Stage and opens it', async () => {
    const created = item(3, 'Initech', 2)
    const sent = stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/items/': { status: 200, body: [] },
      'POST /api/items/': { status: 201, body: created },
      'GET /api/items/3/': { status: 200, body: created },
      'GET /api/notes/': { status: 200, body: [] },
    })
    renderAt('/trackers/7')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Title'), 'Initech')
    await user.selectOptions(screen.getByLabelText('Stage'), 'Applied')
    await user.click(screen.getByRole('button', { name: 'Add Item' }))

    expect(
      await screen.findByRole('heading', { name: 'Initech' }),
    ).toBeInTheDocument()
    expect(sent['POST /api/items/']).toEqual({
      tracker: 7,
      title: 'Initech',
      stage: 2,
    })
  })

  it('edits every Field type and sends each value in its own shape', async () => {
    const existing = item(1, 'Acme', 1, {
      '1': 'Acme',
      '4': { amount: '1', currency: 'USD' },
      '8': ['Frontend'],
    })
    const sent = stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/items/1/': { status: 200, body: existing },
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/notes/': { status: 200, body: [] },
      'PATCH /api/items/1/': { status: 200, body: existing },
    })
    renderAt('/items/1')
    const user = userEvent.setup()

    expect(await screen.findByLabelText('Company')).toHaveValue('Acme')
    await user.type(screen.getByLabelText('Description'), 'Backend role')
    await user.type(screen.getByLabelText('Rounds'), '2')
    await user.clear(screen.getByLabelText('Amount'))
    await user.type(screen.getByLabelText('Amount'), '85000.50')
    await user.clear(screen.getByLabelText('Currency'))
    await user.type(screen.getByLabelText('Currency'), 'gbp')
    await user.type(screen.getByLabelText('Date applied'), '2027-01-15')
    await user.type(
      screen.getByLabelText('Job posting'),
      'https://example.com/1',
    )
    await user.selectOptions(screen.getByLabelText('Work mode'), 'Remote')
    await user.click(screen.getByLabelText('Frontend'))
    await user.click(screen.getByLabelText('Backend'))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(sent['PATCH /api/items/1/']).toEqual({
      title: 'Acme',
      values: {
        '1': 'Acme',
        '2': 'Backend role',
        '3': 2,
        '4': { amount: '85000.50', currency: 'GBP' },
        '5': '2027-01-15',
        '6': 'https://example.com/1',
        '7': 'Remote',
        '8': ['Backend'],
      },
    })
  })

  it('shows the API’s message next to an invalid Field', async () => {
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/items/1/': { status: 200, body: item(1, 'Acme', 1) },
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/notes/': { status: 200, body: [] },
      'PATCH /api/items/1/': {
        status: 400,
        body: { values: { '6': ['Must be a web link.'] } },
      },
    })
    renderAt('/items/1')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Job posting'), 'nope')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Must be a web link.')).toBeInTheDocument()
    expect(screen.getByLabelText('Job posting')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
  })

  it('lists Notes with their times and adds a new one', async () => {
    const note = (id: number, text: string, at: string) => ({
      id,
      item: 1,
      text,
      created_at: at,
      updated_at: at,
    })
    const sent = stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/items/1/': { status: 200, body: item(1, 'Acme', 1) },
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/notes/': {
        status: 200,
        body: [note(1, 'Applied online', '2026-12-10T09:00:00Z')],
      },
      'POST /api/notes/': {
        status: 201,
        body: note(2, 'Recruiter called', '2026-12-12T10:00:00Z'),
      },
    })
    renderAt('/items/1')
    const user = userEvent.setup()

    await user.type(
      await screen.findByLabelText('New Note'),
      'Recruiter called',
    )
    await user.click(screen.getByRole('button', { name: 'Add Note' }))

    const notes = within(
      await screen.findByRole('region', { name: 'Notes' }),
    ).getAllByRole('listitem')
    expect(notes.map((n) => n.querySelector('p')?.textContent)).toEqual([
      'Applied online',
      'Recruiter called',
    ])
    expect(notes[0].querySelector('time')).toHaveAttribute(
      'dateTime',
      '2026-12-10T09:00:00Z',
    )
    expect(sent['POST /api/notes/']).toEqual({
      item: 1,
      text: 'Recruiter called',
    })
    expect(screen.getByLabelText('New Note')).toHaveValue('')
  })
})
