import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'
import { CLUSTER_THRESHOLD } from './describeWorld'

// jsdom has no WebGL: the renderer is replaced, and everything else is real. What it was
// told, and the clicks it reports, are kept here so a test can stand in for the pointer.
const drawn = vi.hoisted(() => ({
  onZone: null as
    null | ((trackerId: number, stageId: number, first: boolean) => void),
  zones: [] as (number | 'left')[],
}))
vi.mock('./renderer', () => ({
  renderWorld: (
    _c: unknown,
    _w: unknown,
    _l: unknown,
    options: { onZone: typeof drawn.onZone },
  ) => {
    drawn.onZone = options.onZone
    return {
      focus() {},
      zoom() {},
      pan() {},
      home() {},
      enterZone: (stageId: number) => drawn.zones.push(stageId),
      leaveZone: () => drawn.zones.push('left'),
      moveIsland: (_id: number, dx: number, dz: number) => ({ x: dx, z: dz }),
      dispose() {},
    }
  },
}))

const me = { status: 200, body: { email: 'a@example.com', time_zone: 'UTC' } }
const stages = ['Wishlist', 'Applied'].map((name, position) => ({
  id: position + 1,
  name,
  position,
}))
const fields = [
  { id: 1, name: 'Company', type: 'text', choices: [], position: 0 },
]
const tracker = {
  id: 7,
  name: 'Job Search 2027',
  template: 'job-applications',
  created_at: '2026-12-12T00:00:00Z',
  archived_at: null,
  milestones: 0,
  stages,
  fields,
  outcomes: [{ id: 1, label: 'Rejected', kind: 'negative', position: 0 }],
}
const item = (id: number, stage: number) => ({
  id,
  tracker: 7,
  stage,
  title: `Item ${id}`,
  values: { 1: `Company ${id}` },
  outcome: null,
  closed_at: null,
  created_at: '2026-12-12T00:00:00Z',
  updated_at: '2026-12-12T00:00:00Z',
})
const crowded = Array.from({ length: CLUSTER_THRESHOLD + 4 }, (_, k) =>
  item(k + 10, 2),
)

beforeEach(() => {
  drawn.onZone = null
  drawn.zones = []
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  stubApi({
    'GET /api/accounts/me/': me,
    'GET /api/trackers/': { status: 200, body: [tracker] },
    'GET /api/trackers/?archived=true': { status: 200, body: [] },
    'GET /api/world/islands/': { status: 200, body: [] },
    'GET /api/world/home/': { status: 200, body: { milestones: 0 } },
    'GET /api/items/': {
      status: 200,
      body: [item(1, 1), ...crowded],
    },
    'GET /api/tasks/upcoming/': {
      status: 200,
      body: [
        {
          id: 5,
          item: 1,
          item_title: 'Item 1',
          tracker: 7,
          tracker_name: 'Job Search 2027',
          title: 'Send CV',
          due_date: '2027-01-05',
          day: '2027-01-05',
          urgency: 'later',
        },
      ],
    },
    'GET /api/trackers/7/': { status: 200, body: tracker },
    'GET /api/items/?tracker=7&closed=false': {
      status: 200,
      body: [item(1, 1), ...crowded],
    },
  })
})

function renderWorld() {
  render(
    <MemoryRouter initialEntries={['/world']}>
      <App />
    </MemoryRouter>,
  )
}

describe('World', () => {
  it('sums up an Item when its object gets keyboard focus, and hides it on blur', async () => {
    renderWorld()
    const user = userEvent.setup()
    const wishlist = await screen.findByRole('group', { name: 'Wishlist' })

    const object = within(wishlist).getByRole('button', { name: 'Item 1' })
    // Tab until Item 1's object has focus, as a keyboard user would
    while (document.activeElement !== object) await user.tab()
    expect(object).toHaveFocus()

    const summary = screen.getByRole('tooltip')
    expect(object).toHaveAccessibleDescription(/Item 1/)
    expect(summary).toHaveTextContent('Company: Company 1')
    expect(summary).toHaveTextContent(/Next: Send CV/)

    // Back to the Stage's name, which has no summary
    await user.tab({ shift: true })
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it("names only each Island's first Stage until the Island is chosen, then all, until all is shown again", async () => {
    renderWorld()
    const user = userEvent.setup()
    const island = await screen.findByRole('button', {
      name: 'Focus on Job Search 2027',
    })
    const names = () =>
      screen
        .queryAllByRole('button', { name: /^(Wishlist|Applied)$/ })
        .map((b) => b.textContent)

    expect(names()).toEqual(['Wishlist'])
    expect(island).toHaveAttribute('aria-expanded', 'false')

    await user.click(island)
    expect(names()).toEqual(['Wishlist', 'Applied'])
    expect(island).toHaveAttribute('aria-expanded', 'true')

    await user.click(screen.getByRole('button', { name: 'Show all' }))
    expect(names()).toEqual(['Wishlist'])
  })

  it('shows a Cluster with the count of Items that do not fit, which opens the Board at that Stage', async () => {
    renderWorld()
    const user = userEvent.setup()
    const applied = await screen.findByRole('group', { name: 'Applied' })

    const objects = within(applied).getAllByRole('button', { name: /^Item/ })
    expect(objects).toHaveLength(CLUSTER_THRESHOLD)
    const cluster = within(applied).getByRole('button', {
      name: '4 more Items in Applied',
    })
    expect(cluster).toHaveTextContent('+4')

    await user.click(cluster)

    const columns = within(
      await screen.findByRole('list', { name: 'Stages' }),
    ).getAllByRole('heading')
    expect(columns.map((c) => c.textContent)).toEqual(['Applied'])
    expect(screen.getByRole('link', { name: 'Show all Stages' })).toBeVisible()
  })

  it("opens a Zone view from the Zone's name by keyboard, shows only that Zone, and gets back with Escape", async () => {
    renderWorld()
    const user = userEvent.setup()
    const island = await screen.findByRole('button', {
      name: 'Focus on Job Search 2027',
    })
    await user.click(island)
    const applied = screen.getByRole('button', { name: 'Applied' })
    applied.focus()
    await user.keyboard('{Enter}')

    const bar = screen.getByRole('group', { name: 'Zone view of Applied' })
    expect(drawn.zones).toEqual([2])
    expect(
      within(bar).getByRole('button', { name: /Back to World/ }),
    ).toHaveFocus()
    // Only Applied's Items and Cluster can be chosen; the rest of the World can't
    expect(screen.getAllByRole('button', { name: /^Item/ })).toHaveLength(
      CLUSTER_THRESHOLD,
    )
    expect(
      screen.getByRole('button', { name: '4 more Items in Applied' }),
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Item 1' })).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Focus on Job Search 2027' }),
    ).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Open Home, your own Island' }),
    ).toBeNull()
    expect(screen.queryByRole('button', { name: 'Wishlist' })).toBeNull()

    await user.keyboard('{Escape}')

    expect(drawn.zones).toEqual([2, 'left'])
    expect(screen.queryByRole('group', { name: /^Zone view/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Item 1' })).toBeInTheDocument()
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Applied' })).toHaveFocus(),
    )
  })

  it('opens a Zone view when its islet is clicked, and Back to World returns with focus on its name', async () => {
    renderWorld()
    const user = userEvent.setup()
    await screen.findByRole('group', { name: 'Wishlist' })
    await vi.waitFor(() => expect(drawn.onZone).not.toBeNull())

    act(() => drawn.onZone!(7, 1, true))

    const bar = screen.getByRole('group', { name: 'Zone view of Wishlist' })
    expect(drawn.zones).toEqual([1])
    expect(screen.getByRole('button', { name: 'Item 1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Item 1\d/ })).toBeNull()

    await user.click(within(bar).getByRole('button', { name: /Back to World/ }))

    expect(drawn.zones).toEqual([1, 'left'])
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Wishlist' })).toHaveFocus(),
    )
  })

  it('links from a Zone view to the Board at that Stage, and an Item still opens its own page', async () => {
    renderWorld()
    const user = userEvent.setup()
    await screen.findByRole('group', { name: 'Wishlist' })
    await vi.waitFor(() => expect(drawn.onZone).not.toBeNull())

    act(() => drawn.onZone!(7, 2, false))
    const board = screen.getByRole('link', {
      name: 'Open the Board at Applied',
    })
    expect(board).toHaveAttribute('href', '/trackers/7?stage=2')
    await user.click(board)

    const columns = within(
      await screen.findByRole('list', { name: 'Stages' }),
    ).getAllByRole('heading')
    expect(columns.map((c) => c.textContent)).toEqual(['Applied'])
  })

  it('opens an Item from a Zone view', async () => {
    renderWorld()
    const user = userEvent.setup()
    await screen.findByRole('group', { name: 'Wishlist' })
    await vi.waitFor(() => expect(drawn.onZone).not.toBeNull())

    act(() => drawn.onZone!(7, 1, true))
    await user.click(screen.getByRole('button', { name: 'Item 1' }))

    // Off to the Item's own page: the World and its Zone view are gone
    await vi.waitFor(() =>
      expect(screen.queryByRole('region', { name: /^World\./ })).toBeNull(),
    )
    expect(screen.queryByRole('group', { name: /^Zone view/ })).toBeNull()
  })

  it('sums up an Item on hover too', async () => {
    renderWorld()
    const user = userEvent.setup()
    const wishlist = await screen.findByRole('group', { name: 'Wishlist' })

    await user.hover(within(wishlist).getByRole('button', { name: 'Item 1' }))

    expect(screen.getByRole('tooltip')).toHaveTextContent('Item 1')
  })

  it('shows an Archived Tracker as a Dormant Island that can be restored', async () => {
    const resting = {
      ...tracker,
      id: 8,
      name: 'Old hunt',
      archived_at: '2026-12-01T00:00:00Z',
      stages: stages.map((st) => ({ ...st, id: st.id + 20 })),
    }
    const replies = {
      'GET /api/accounts/me/': me,
      'GET /api/trackers/': { status: 200, body: [tracker] },
      'GET /api/trackers/?archived=true': { status: 200, body: [resting] },
      'GET /api/items/': { status: 200, body: [] },
      'GET /api/tasks/upcoming/': { status: 200, body: [] },
      'GET /api/world/islands/': { status: 200, body: [] },
      'GET /api/world/home/': { status: 200, body: { milestones: 0 } },
      'POST /api/trackers/8/restore/': {
        status: 200,
        body: { ...resting, archived_at: null },
      },
    }
    stubApi(replies)
    renderWorld()
    const user = userEvent.setup()

    const restore = await screen.findByRole('button', {
      name: 'Restore Old hunt, a Dormant Island',
    })
    // After the restore, the server lists it as active again
    replies['GET /api/trackers/'].body = [
      tracker,
      { ...resting, archived_at: null },
    ]
    replies['GET /api/trackers/?archived=true'].body = []
    await user.click(restore)

    expect(
      await screen.findByRole('button', { name: 'Focus on Old hunt' }),
    ).toBeVisible()
  })

  it('shows Home for a new user with no Trackers yet', async () => {
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/': { status: 200, body: [] },
      'GET /api/trackers/?archived=true': { status: 200, body: [] },
      'GET /api/world/islands/': { status: 200, body: [] },
      'GET /api/world/home/': { status: 200, body: { milestones: 0 } },
      'GET /api/items/': { status: 200, body: [] },
      'GET /api/tasks/upcoming/': { status: 200, body: [] },
    })
    renderWorld()

    expect(
      await screen.findByRole('button', {
        name: 'Open Home, your own Island',
      }),
    ).toBeInTheDocument()
    expect(screen.getByText(/appears beside Home/)).toBeInTheDocument()
  })

  it('opens Home on click: says nothing is waiting, points to Email import, and lists upcoming Tasks', async () => {
    renderWorld()

    await userEvent.click(
      await screen.findByRole('button', { name: 'Open Home, your own Island' }),
    )

    const home = screen.getByRole('complementary', { name: 'Home' })
    expect(within(home).getByText(/No Suggestions waiting/)).toBeVisible()
    expect(
      within(home).getByRole('link', { name: 'set up Email import' }),
    ).toHaveAttribute('href', '/profile')
    expect(await within(home).findByLabelText('Send CV')).toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('complementary', { name: 'Home' })).toBeNull()
  })

  it('marks Home while Suggestions wait, opens it with Enter with Suggestions before Tasks, and clears the marker', async () => {
    // What the API has pending; emptied once the Suggestion is rejected
    const pending: { status: number; body: unknown[] } = {
      status: 200,
      body: [
        {
          id: 9,
          tracker: 7,
          kind: 'move',
          item: 1,
          item_title: 'Item 1',
          stage: 2,
          stage_name: 'Applied',
          outcome: null,
          outcome_label: null,
          due_at: null,
          due_date: null,
          needs_item: false,
          no_longer_applies: null,
          subject: 'Thanks for applying',
          sender: 'jobs@acme.example',
          email_date: '2026-12-01T09:30:00Z',
          title: '',
          values: {},
        },
      ],
    }
    stubApi({
      'GET /api/accounts/me/': me,
      'GET /api/trackers/': { status: 200, body: [tracker] },
      'GET /api/trackers/?archived=true': { status: 200, body: [] },
      'GET /api/world/islands/': { status: 200, body: [] },
      'GET /api/world/home/': { status: 200, body: { milestones: 0 } },
      'GET /api/items/': { status: 200, body: [item(1, 1)] },
      'GET /api/tasks/upcoming/': { status: 200, body: [] },
      'GET /api/trackers/7/': {
        status: 200,
        body: { ...tracker, email_import: true },
      },
      'GET /api/email/trackers/7/suggestions/': pending,
      'DELETE /api/email/suggestions/9/': { status: 204 },
    })
    renderWorld()

    const marked = await screen.findByRole('button', {
      name: 'Open Home, your own Island. 1 Suggestion waiting',
    })
    marked.focus()
    await userEvent.keyboard('{Enter}')

    const home = screen.getByRole('complementary', { name: 'Home' })
    const suggestion = await within(home).findByText('Move Item 1 to Applied')
    const upcoming = await within(home).findByRole('heading', {
      name: 'Upcoming',
    })
    expect(
      suggestion.compareDocumentPosition(upcoming) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    pending.body = []
    await userEvent.click(within(home).getByRole('button', { name: 'Reject' }))
    expect(
      await screen.findByRole('button', { name: 'Open Home, your own Island' }),
    ).toBeInTheDocument()
    expect(within(home).getByText(/No Suggestions waiting/)).toBeVisible()
  })

  it('moves the focused Island with the arrow keys and saves where it went', async () => {
    const replies = {
      'GET /api/accounts/me/': me,
      'GET /api/trackers/': { status: 200, body: [tracker] },
      'GET /api/trackers/?archived=true': { status: 200, body: [] },
      'GET /api/world/islands/': { status: 200, body: [] },
      'GET /api/world/home/': { status: 200, body: { milestones: 0 } },
      'GET /api/items/': { status: 200, body: [] },
      'GET /api/tasks/upcoming/': { status: 200, body: [] },
      'PUT /api/world/islands/7/': {
        status: 200,
        body: { tracker: 7, x: 1, z: 0 },
      },
    }
    const sent = stubApi(replies)
    renderWorld()
    const user = userEvent.setup()

    const name = await screen.findByRole('button', {
      name: 'Focus on Job Search 2027',
    })
    name.focus()
    await user.keyboard('{ArrowRight}')

    await vi.waitFor(() =>
      expect(sent['PUT /api/world/islands/7/']).toEqual({ x: 1, z: 0 }),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
