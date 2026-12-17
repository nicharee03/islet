/**
 * The sample World the screenshots are taken of: the API replies, keyed by "METHOD /path?query".
 * Fixed data, so every run draws the same World and before/after shots compare like for like.
 *
 * Home, plus Islands at Island tiers 0, 2 and 4 in both building styles (odd ids are nature,
 * even are tech), one Dormant Island, a crowded Zone with a Cluster, closed Items with both
 * kinds of Outcome, a long Stage name, two Suggestions waiting at Home, and Home at its top tier.
 * Islands come with 1, 3, 4, 6 and 8 Stages, the fewest and most a Tracker has.
 */

const JOB_STAGES = [
  'Wishlist',
  'Applied',
  'Screening',
  'Interview',
  'Final round',
  'Offer',
]

let nextStage = 1
let nextItem = 1

function tracker(id, name, milestones, stageNames, { archived = false } = {}) {
  const stages = stageNames.map((stageName, position) => ({
    id: nextStage++,
    name: stageName,
    position,
  }))
  return {
    id,
    name,
    template: 'job-applications',
    created_at: '2026-12-01T00:00:00Z',
    archived_at: archived ? '2026-12-10T00:00:00Z' : null,
    milestones,
    stages,
    fields: [
      { id: 1, name: 'Company', type: 'text', choices: [], position: 0 },
    ],
    outcomes: [
      { id: 1, label: 'Offer accepted', kind: 'positive', position: 0 },
      { id: 2, label: 'Rejected', kind: 'negative', position: 1 },
    ],
  }
}

function item(t, stageIndex, { outcome = null } = {}) {
  const id = nextItem++
  return {
    id,
    tracker: t.id,
    stage: t.stages[stageIndex].id,
    title: `${t.name.split(' ')[0]} item ${id}`,
    values: { 1: `Company ${id}` },
    outcome,
    closed_at: outcome ? '2026-12-11T00:00:00Z' : null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  }
}

const sprout = tracker(1, 'Sprout', 0, JOB_STAGES)
const grove = tracker(2, 'Grove', 30, [
  'Wishlist',
  'Applied',
  'Technical interview with the whole team',
  'Offer',
])
const canopy = tracker(3, 'Canopy', 180, JOB_STAGES)
const resting = tracker(4, 'Resting', 12, ['Wishlist', 'Applied', 'Offer'], {
  archived: true,
})

// The fewest and the most Stages a Tracker has
const solo = tracker(5, 'Solo', 30, ['Offer'])
const harvest = tracker(6, 'Harvest', 30, [
  'Seed',
  'Sprout',
  'Leaf',
  'Bud',
  'Bloom',
  'Fruit',
  'Ripe',
  'Picked',
])

const items = [
  // One open Item on each Stage: every Item tier shows.
  ...sprout.stages.map((_, k) => item(sprout, k)),
  // A crowded Zone, so it has a Cluster.
  ...Array.from({ length: 6 }, () => item(grove, 1)),
  item(grove, 2),
  item(grove, 3),
  // Closed Items become Outcome features: a landmark and a garden.
  item(grove, 3, { outcome: 1 }),
  item(grove, 0, { outcome: 2 }),
  ...canopy.stages.map((_, k) => item(canopy, k)),
  item(canopy, 5, { outcome: 1 }),
  item(canopy, 2, { outcome: 2 }),
  item(resting, 1),
  item(solo, 0),
  ...harvest.stages.map((_, k) => item(harvest, k)),
]

const ok = (body) => ({ status: 200, body })

export const replies = {
  'GET /api/accounts/me/': ok({ email: 'shots@example.com', time_zone: 'UTC' }),
  'GET /api/trackers/': ok([sprout, grove, canopy, solo, harvest]),
  'GET /api/trackers/?archived=true': ok([resting]),
  'GET /api/items/': ok(items),
  'GET /api/tasks/upcoming/': ok([
    {
      id: 1,
      item: items[0].id,
      item_title: items[0].title,
      tracker: sprout.id,
      tracker_name: sprout.name,
      title: 'Send CV',
      due_date: '2026-12-20',
      day: '2026-12-20',
      urgency: 'later',
    },
  ]),
  'GET /api/world/islands/': ok([]),
  // Home grows from every Milestone: at its top tier here, with a few lamps beyond it
  'GET /api/world/home/': ok({
    milestones:
      [sprout, grove, canopy, resting, solo, harvest].reduce(
        (n, t) => n + t.milestones,
        0,
      ) + 40,
  }),
  // Home's panel: Sprout reads email and has Suggestions waiting; the others don't read email
  [`GET /api/trackers/${sprout.id}/`]: ok({ ...sprout, email_import: true }),
  [`GET /api/trackers/${grove.id}/`]: ok({ ...grove, email_import: false }),
  [`GET /api/trackers/${canopy.id}/`]: ok({ ...canopy, email_import: false }),
  [`GET /api/trackers/${solo.id}/`]: ok({ ...solo, email_import: false }),
  [`GET /api/trackers/${harvest.id}/`]: ok({ ...harvest, email_import: false }),
  [`GET /api/items/?tracker=${sprout.id}&closed=false`]: ok(
    items.filter((i) => i.tracker === sprout.id && !i.closed_at),
  ),
  [`GET /api/email/trackers/${sprout.id}/suggestions/`]: ok(
    [
      ['move', 'Thanks for applying', sprout.stages[1]],
      ['move', 'Can we book a first call?', sprout.stages[2]],
    ].map(([kind, subject, stage], k) => ({
      id: k + 1,
      tracker: sprout.id,
      kind,
      item: items[0].id,
      item_title: items[0].title,
      stage: stage.id,
      stage_name: stage.name,
      outcome: null,
      outcome_label: null,
      due_at: null,
      due_date: null,
      needs_item: false,
      no_longer_applies: null,
      subject,
      sender: 'jobs@example.com',
      email_date: '2026-12-01T09:30:00Z',
      title: '',
      values: {},
    })),
  ),
  'GET /api/health/': ok({ status: 'ok', database: 'ok' }),
}

/** The Islands to take close-ups of, by the name on their label. */
export const closeUps = ['Sprout', 'Grove', 'Canopy', 'Solo', 'Harvest']
