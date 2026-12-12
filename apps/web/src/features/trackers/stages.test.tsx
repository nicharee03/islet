import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'

const me = { status: 200, body: { email: 'a@example.com', time_zone: 'UTC' } }
const stages = ['Wishlist', 'Applied', 'Interview'].map((name, position) => ({
  id: position + 1,
  name,
  position,
}))
const tracker = {
  id: 7,
  name: 'Job Search 2027',
  template: 'job-applications',
  created_at: '2026-12-12T00:00:00Z',
  archived_at: null,
  stages,
  fields: [],
  outcomes: [],
}
const item = (id: number, stage: number) => ({
  id,
  tracker: 7,
  stage,
  title: `Item ${id}`,
  values: {},
  outcome: null,
  closed_at: null,
  created_at: '2026-12-12T09:00:00Z',
  updated_at: '2026-12-12T09:00:00Z',
})

function renderSettings(extra = {}) {
  const sent = stubApi({
    'GET /api/accounts/me/': me,
    'GET /api/trackers/7/': { status: 200, body: tracker },
    'GET /api/items/': { status: 200, body: [item(1, 2), item(2, 2)] },
    ...extra,
  })
  render(
    <MemoryRouter initialEntries={['/trackers/7/settings']}>
      <App />
    </MemoryRouter>,
  )
  return sent
}

const stageNames = () =>
  within(screen.getByRole('list', { name: 'Stages' }))
    .getAllByRole('textbox')
    .map((input) => (input as HTMLInputElement).value)

describe('Editing Stages', () => {
  it('only deletes a Stage holding Items once you choose where they move', async () => {
    let deletedWith = ''
    renderSettings({
      get 'DELETE /api/stages/2/?move_to=3'() {
        deletedWith = 'move_to=3'
        return { status: 204 }
      },
    })
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole('button', { name: 'Delete Applied' }),
    )
    const confirm = within(
      screen.getByRole('group', { name: 'Delete Applied' }),
    )
    expect(confirm.getByText(/Move its 2 Items to/)).toBeInTheDocument()
    expect(
      confirm.getByRole('button', { name: 'Confirm delete' }),
    ).toBeDisabled()
    expect(
      within(confirm.getByRole('combobox'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Choose a Stage', 'Wishlist', 'Interview'])

    await user.selectOptions(confirm.getByRole('combobox'), 'Interview')
    await user.click(confirm.getByRole('button', { name: 'Confirm delete' }))

    expect(deletedWith).toBe('move_to=3')
    expect(stageNames()).toEqual(['Wishlist', 'Interview'])
  })

  it('deletes an empty Stage without asking where Items go', async () => {
    renderSettings({ 'DELETE /api/stages/3/': { status: 204 } })
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole('button', { name: 'Delete Interview' }),
    )
    const confirm = within(
      screen.getByRole('group', { name: 'Delete Interview' }),
    )
    expect(confirm.getByText('It has no Items.')).toBeInTheDocument()
    await user.click(confirm.getByRole('button', { name: 'Confirm delete' }))

    expect(stageNames()).toEqual(['Wishlist', 'Applied'])
  })

  it('adds, renames and reorders Stages', async () => {
    const sent = renderSettings({
      'POST /api/trackers/7/stages/': {
        status: 201,
        body: { id: 4, name: 'Offer', position: 3 },
      },
      'PATCH /api/stages/1/': {
        status: 200,
        body: { id: 1, name: 'Ideas', position: 0 },
      },
      'POST /api/trackers/7/stages/reorder/': {
        status: 200,
        body: [
          stages[1],
          { ...stages[0], name: 'Ideas' },
          stages[2],
          { id: 4, name: 'Offer' },
        ].map((s, position) => ({ ...s, position })),
      },
    })
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('New Stage name'), 'Offer')
    await user.click(screen.getByRole('button', { name: 'Add Stage' }))
    expect(stageNames()).toEqual(['Wishlist', 'Applied', 'Interview', 'Offer'])

    const wishlist = screen.getByLabelText('Name of Wishlist')
    await user.clear(wishlist)
    await user.type(wishlist, 'Ideas')
    await user.tab()
    expect(sent['PATCH /api/stages/1/']).toEqual({ name: 'Ideas' })

    await user.click(screen.getByRole('button', { name: 'Move Applied up' }))
    expect(sent['POST /api/trackers/7/stages/reorder/']).toEqual({
      stages: [2, 1, 3, 4],
    })
    expect(stageNames()).toEqual(['Applied', 'Ideas', 'Interview', 'Offer'])
  })

  it('shows the API’s reason when a change is refused', async () => {
    renderSettings({
      'POST /api/trackers/7/stages/': {
        status: 400,
        body: { name: ['A Tracker can have at most 8 Stages.'] },
      },
    })
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('New Stage name'), 'Ninth')
    await user.click(screen.getByRole('button', { name: 'Add Stage' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'at most 8 Stages',
    )
  })
})
