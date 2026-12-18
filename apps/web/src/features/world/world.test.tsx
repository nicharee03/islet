import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../app/App'
import { stubApi } from '../../test/stubApi'

// What the page asked the renderer to call when the pointer chooses something in the World
const pointer = vi.hoisted(() => ({
  // Whether this test's page has handed its callbacks to the renderer yet
  wired: false,
  onIsland: (trackerId: number) => void trackerId,
  onZone: (trackerId: number, stageId: number) => void [trackerId, stageId],
}))

// jsdom has no WebGL: the renderer is replaced, and everything else is real.
vi.mock('./renderer', () => ({
  renderWorld: (
    _container: unknown,
    _world: unknown,
    _labels: unknown,
    options: typeof pointer,
  ) => (
    Object.assign(pointer, options, { wired: true }),
    {
      focus() {},
      zoom() {},
      pan() {},
      home() {},
      moveIsland: (_id: number, dx: number, dz: number) => ({ x: dx, z: dz }),
      dispose() {},
    }
  ),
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
const crowded = Array.from({ length: 5 }, (_, k) => item(k + 10, 2))

// The page loads the renderer after it first shows, so its names can be on screen before the
// renderer is. A test that acts through the renderer waits for it here.
const rendererLoaded = () => vi.waitFor(() => expect(pointer.wired).toBe(true))

beforeEach(() => {
  pointer.wired = false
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
  const names = () =>
    screen
      .getAllByRole('button', { name: /^(Wishlist|Applied), / })
      .map((b) => b.textContent)
  const columns = async () =>
    within(await screen.findByRole('list', { name: 'Stages' }))
      .getAllByRole('heading')
      .map((c) => c.textContent)

  it('has one Stage building per Stage on its Island, saying how many open Items it holds', async () => {
    renderWorld()
    const island = await screen.findByRole('group', {
      name: 'Job Search 2027',
    })

    expect(
      within(island)
        .getAllByRole('button', { name: / open Items?$/ })
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Wishlist, 1 open Item', 'Applied, 5 open Items'])
  })

  it('names no Stage until its Island is chosen by name, then all of them, until all is shown again', async () => {
    renderWorld()
    const user = userEvent.setup()
    const island = await screen.findByRole('button', {
      name: 'Focus on Job Search 2027',
    })

    expect(names()).toEqual(['', ''])
    expect(island).toHaveAttribute('aria-expanded', 'false')

    // By keyboard, as by a click on the name
    island.focus()
    await user.keyboard('{Enter}')
    expect(names()).toEqual(['Wishlist', 'Applied'])
    expect(island).toHaveAttribute('aria-expanded', 'true')

    await user.click(screen.getByRole('button', { name: 'Show all' }))
    expect(names()).toEqual(['', ''])
  })

  it("shows an Island and names its Stages when the pointer chooses its Islet's ground", async () => {
    renderWorld()
    const island = await screen.findByRole('button', {
      name: 'Focus on Job Search 2027',
    })
    await rendererLoaded()

    act(() => pointer.onIsland(7))

    expect(names()).toEqual(['Wishlist', 'Applied'])
    expect(island).toHaveAttribute('aria-expanded', 'true')
  })

  it('links a chosen Island to its whole Board', async () => {
    renderWorld()
    const user = userEvent.setup()
    const island = await screen.findByRole('button', {
      name: 'Focus on Job Search 2027',
    })
    const board = () =>
      screen.queryByRole('button', {
        name: 'Open the Board of Job Search 2027',
      })

    expect(board()).not.toBeInTheDocument()
    await user.click(island)
    await user.click(board()!)

    expect(await columns()).toEqual(['Wishlist', 'Applied'])
  })

  it('opens a Stage building chosen from the keyboard: the Board at its Stage, until there is a Zone view', async () => {
    renderWorld()
    const user = userEvent.setup()
    const building = await screen.findByRole('button', {
      name: 'Applied, 5 open Items',
    })

    // Tab until the building has focus, as a keyboard user would
    while (document.activeElement !== building) await user.tab()
    await user.keyboard('{Enter}')

    expect(await columns()).toEqual(['Applied'])
    expect(screen.getByRole('link', { name: 'Show all Stages' })).toBeVisible()
  })

  it('opens a Stage building chosen by the pointer the same way', async () => {
    renderWorld()
    await screen.findByRole('button', { name: 'Focus on Job Search 2027' })
    await rendererLoaded()

    act(() => pointer.onZone(7, 1))

    expect(await columns()).toEqual(['Wishlist'])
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
    await rendererLoaded()
    name.focus()
    await user.keyboard('{ArrowRight}')

    await vi.waitFor(() =>
      expect(sent['PUT /api/world/islands/7/']).toEqual({ x: 1, z: 0 }),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
