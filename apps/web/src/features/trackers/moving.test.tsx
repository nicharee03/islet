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
  stages: [
    { id: 1, name: 'Wishlist', position: 0 },
    { id: 2, name: 'Applied', position: 1 },
    { id: 3, name: 'Interview', position: 2 },
  ],
  fields: [{ id: 1, name: 'Company', type: 'text', choices: [], position: 0 }],
  outcomes: [],
}
const item = (stage: number) => ({
  id: 1,
  tracker: 7,
  stage,
  title: 'Acme',
  values: {},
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

const column = (name: string) =>
  screen
    .getAllByRole('listitem')
    .find((li) => within(li).queryByRole('heading', { name }))!

describe('Moving Items', () => {
  it('moves an Item to another column on the Board', async () => {
    const sent = stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/items/': { status: 200, body: [item(1)] },
      'POST /api/items/1/move/': { status: 200, body: item(3) },
    })
    renderAt('/trackers/7')
    const user = userEvent.setup()

    await user.selectOptions(
      await screen.findByLabelText('Move Acme'),
      'Interview',
    )

    expect(within(column('Interview')).getByText('Acme')).toBeInTheDocument()
    expect(within(column('Wishlist')).getByText('No Items')).toBeInTheDocument()
    expect(sent['POST /api/items/1/move/']).toEqual({ stage: 3 })
  })

  it('puts the Item back and says so when a move fails', async () => {
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/items/': { status: 200, body: [item(1)] },
      'POST /api/items/1/move/': { status: 500, body: { detail: 'Boom' } },
    })
    renderAt('/trackers/7')
    const user = userEvent.setup()

    await user.selectOptions(
      await screen.findByLabelText('Move Acme'),
      'Interview',
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Acme couldn't be moved.",
    )
    expect(within(column('Wishlist')).getByText('Acme')).toBeInTheDocument()
    expect(screen.getByLabelText('Move Acme')).toHaveValue('1')
  })

  it('moves an Item from its detail page, keeping unsaved edits, and shows its history', async () => {
    const changes: {
      id: number
      from_stage: number | null
      from_stage_name: string | null
      to_stage: number
      to_stage_name: string
      at: string
    }[] = [
      {
        id: 1,
        from_stage: null,
        from_stage_name: null,
        to_stage: 1,
        to_stage_name: 'Wishlist',
        at: '2026-12-12T09:00:00Z',
      },
    ]
    const sent = stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/items/1/': { status: 200, body: item(1) },
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/notes/': { status: 200, body: [] },
      'GET /api/items/1/stage-changes/': { status: 200, body: changes },
      get 'POST /api/items/1/move/'() {
        changes.push({
          id: 2,
          from_stage: 1,
          from_stage_name: 'Wishlist',
          to_stage: 2,
          to_stage_name: 'Applied',
          at: '2026-12-13T09:00:00Z',
        })
        return { status: 200, body: { ...item(2), updated_at: 'later' } }
      },
    })
    renderAt('/items/1')
    const user = userEvent.setup()

    const history = await screen.findByRole('list', { name: 'Stage history' })
    expect(within(history).getByText(/Added to Wishlist/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Company'), 'Acme Ltd')
    await user.selectOptions(screen.getByLabelText('Stage'), 'Applied')

    expect(
      await within(
        screen.getByRole('list', { name: 'Stage history' }),
      ).findByText(/Moved from Wishlist to Applied/),
    ).toBeInTheDocument()
    expect(sent['POST /api/items/1/move/']).toEqual({ stage: 2 })
    expect(screen.getByLabelText('Stage')).toHaveValue('2')
    expect(screen.getByLabelText('Company')).toHaveValue('Acme Ltd')
  })
})
