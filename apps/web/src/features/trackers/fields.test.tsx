import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'

const company = {
  id: 1,
  name: 'Company',
  type: 'text',
  choices: [],
  position: 0,
}
const tracker = {
  id: 7,
  name: 'Job Search 2027',
  template: 'job-applications',
  created_at: '2026-12-12T00:00:00Z',
  archived_at: null,
  stages: [{ id: 1, name: 'Wishlist', position: 0 }],
  fields: [company],
  outcomes: [],
}

function renderSettings(extra = {}) {
  const sent = stubApi({
    'GET /api/accounts/me/': {
      status: 200,
      body: { email: 'a@example.com', time_zone: 'UTC' },
    },
    'GET /api/trackers/7/': { status: 200, body: tracker },
    'GET /api/items/': { status: 200, body: [] },
    ...extra,
  })
  render(
    <MemoryRouter initialEntries={['/trackers/7/settings']}>
      <App />
    </MemoryRouter>,
  )
  return sent
}

const fieldList = () => within(screen.getByRole('list', { name: 'Fields' }))

describe('Editing Fields', () => {
  afterEach(() => vi.restoreAllMocks())

  it('adds a choice Field with one choice per line', async () => {
    const referral = {
      id: 2,
      name: 'Referral',
      type: 'single_choice',
      choices: ['Yes', 'No'],
      position: 1,
    }
    const sent = renderSettings({
      'POST /api/trackers/7/fields/': { status: 201, body: referral },
    })
    const user = userEvent.setup()
    const form = within(await screen.findByRole('group', { name: 'New Field' }))

    await user.type(form.getByLabelText('Name'), 'Referral')
    await user.selectOptions(form.getByLabelText('Type'), 'Single choice')
    await user.type(form.getByLabelText(/Choices/), 'Yes\n\n No \n')
    await user.click(form.getByRole('button', { name: 'Add Field' }))

    expect(sent['POST /api/trackers/7/fields/']).toEqual({
      name: 'Referral',
      type: 'single_choice',
      choices: ['Yes', 'No'],
    })
    expect(
      await fieldList().findByText('Single choice: Yes, No'),
    ).toBeInTheDocument()
  })

  it('deletes a Field only after confirming', async () => {
    renderSettings({ 'DELETE /api/fields/1/': { status: 204 } })
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)

    await user.click(
      await screen.findByRole('button', { name: 'Delete Company' }),
    )
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('removed from every Item'),
    )
    expect(fieldList().getByText('Text')).toBeInTheDocument()

    confirm.mockReturnValueOnce(true)
    await user.click(screen.getByRole('button', { name: 'Delete Company' }))
    expect(
      await screen.findByRole('list', { name: 'Fields' }),
    ).toBeEmptyDOMElement()
  })
})
