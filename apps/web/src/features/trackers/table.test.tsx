import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { App } from '../../app/App'
import type { Schemas } from '../../shared/api/client'
import { stubApi } from '../../test/stubApi'
import { filterItems, sortItems, type Column, type Filters } from './table'

const field = (
  id: number,
  type: Schemas['Field']['type'],
  choices: string[] = [],
) => ({
  id,
  name: `F${id}`,
  type,
  choices,
  position: id,
})
const fields = [
  field(1, 'text'),
  field(2, 'number'),
  field(3, 'money'),
  field(4, 'date'),
  field(5, 'single_choice', ['On-site', 'Remote']),
  field(6, 'multiple_choice', ['Frontend', 'Backend']),
]
const stages = [
  { id: 1, name: 'Wishlist', position: 0 },
  { id: 2, name: 'Applied', position: 1 },
  { id: 3, name: 'Interview', position: 2 },
]
const item = (
  id: number,
  title: string,
  stage: number,
  values: Record<string, unknown>,
  closed = false,
) => ({
  id,
  tracker: 7,
  stage,
  title,
  values,
  outcome: closed ? 10 : null,
  closed_at: closed ? '2027-01-10T09:00:00Z' : null,
  created_at: '2026-12-12T09:00:00Z',
  updated_at: '2026-12-12T09:00:00Z',
})
const items = [
  item(1, 'Item 10', 3, {
    '1': 'beta',
    '2': 10,
    '3': { amount: '9.50', currency: 'GBP' },
    '4': '2027-02-01',
    '5': 'Remote',
    '6': ['Backend'],
  }),
  item(2, 'item 2', 1, {
    '1': 'Alpha',
    '2': 9,
    '3': { amount: '100000', currency: 'GBP' },
    '4': '2026-12-31',
    '5': 'On-site',
    '6': ['Frontend', 'Backend'],
  }),
  item(3, 'Item 1', 2, {}, true),
]

const titles = (column: Column, descending = false) =>
  sortItems(items, { column, descending }, fields, stages).map((i) => i.title)

describe('sortItems', () => {
  it('sorts text ignoring case, and numbers within text naturally', () => {
    expect(titles('title')).toEqual(['Item 1', 'item 2', 'Item 10'])
    expect(titles(1)).toEqual(['item 2', 'Item 10', 'Item 1'])
  })

  it('sorts numbers and money numerically, not as text', () => {
    expect(titles(2)).toEqual(['item 2', 'Item 10', 'Item 1'])
    expect(titles(3)).toEqual(['Item 10', 'item 2', 'Item 1'])
  })

  it('sorts dates chronologically across years', () => {
    expect(titles(4)).toEqual(['item 2', 'Item 10', 'Item 1'])
  })

  it('sorts Stages by their order on the Board', () => {
    expect(titles('stage')).toEqual(['item 2', 'Item 1', 'Item 10'])
    expect(titles('stage', true)).toEqual(['Item 10', 'Item 1', 'item 2'])
  })

  it('keeps Items without a value last in either direction', () => {
    expect(titles(2, true)).toEqual(['Item 10', 'item 2', 'Item 1'])
    expect(titles(5, true).at(-1)).toBe('Item 1')
  })
})

describe('filterItems', () => {
  const none: Filters = { stage: null, status: null, choices: {} }
  const match = (filters: Partial<Filters>) =>
    filterItems(items, { ...none, ...filters }).map((i) => i.id)

  it('filters by Stage, status and choice Fields', () => {
    expect(match({ stage: 3 })).toEqual([1])
    expect(match({ status: 'closed' })).toEqual([3])
    expect(match({ status: 'open' })).toEqual([1, 2])
    expect(match({ choices: { 5: 'Remote' } })).toEqual([1])
    expect(match({ choices: { 6: 'Backend' } })).toEqual([1, 2])
  })

  it('combines filters so every one has to match', () => {
    expect(match({ status: 'open', choices: { 6: 'Frontend' } })).toEqual([2])
    expect(match({ stage: 1, choices: { 5: 'Remote' } })).toEqual([])
    expect(match({ choices: { 5: null } })).toEqual([1, 2, 3])
  })
})

describe('Table view', () => {
  const tracker = {
    id: 7,
    name: 'Job Search 2027',
    template: 'job-applications',
    created_at: '2026-12-12T00:00:00Z',
    archived_at: null,
    stages,
    fields,
    outcomes: [{ id: 10, label: 'Rejected', kind: 'negative', position: 0 }],
  }

  function renderTable(body: object[]) {
    stubApi({
      'GET /api/accounts/me/': {
        status: 200,
        body: { email: 'a@example.com', time_zone: 'UTC' },
      },
      'GET /api/trackers/7/': { status: 200, body: tracker },
      'GET /api/items/': { status: 200, body },
    })
    render(
      <MemoryRouter initialEntries={['/trackers/7/table']}>
        <App />
      </MemoryRouter>,
    )
  }

  const rowTitles = () =>
    screen
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).getByRole('rowheader').textContent)

  it('sorts by a column header and filters, and links rows to Item detail', async () => {
    renderTable(items)
    const user = userEvent.setup()

    expect(await screen.findByRole('link', { name: 'Item 1' })).toHaveAttribute(
      'href',
      '/items/3',
    )
    expect(rowTitles()).toEqual(['Item 1', 'item 2', 'Item 10'])

    await user.click(screen.getByRole('button', { name: 'F3' }))
    expect(rowTitles()).toEqual(['Item 10', 'item 2', 'Item 1'])
    expect(screen.getByRole('columnheader', { name: /F3/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    )
    await user.click(screen.getByRole('button', { name: /F3/ }))
    expect(rowTitles()).toEqual(['item 2', 'Item 10', 'Item 1'])

    await user.selectOptions(screen.getByLabelText('Status'), 'Open')
    await user.selectOptions(screen.getByLabelText('F6'), 'Frontend')
    expect(rowTitles()).toEqual(['item 2'])
    expect(screen.getByText('1 of 3 Items')).toBeInTheDocument()
  })

  it('shows and sorts 200 Items quickly', async () => {
    const many = Array.from({ length: 200 }, (_, i) =>
      item(i + 1, `Item ${i + 1}`, (i % 3) + 1, {
        '2': (i * 7919) % 1000,
        '3': { amount: String(i * 13), currency: 'GBP' },
      }),
    )
    renderTable(many)
    const user = userEvent.setup()
    await screen.findByText('200 of 200 Items')

    const started = performance.now()
    await user.click(screen.getByRole('button', { name: 'F2' }))
    const took = performance.now() - started

    expect(screen.getAllByRole('row')).toHaveLength(201)
    expect(took).toBeLessThan(1000) // generous, so a slow CI machine doesn't fail it
  })
})
