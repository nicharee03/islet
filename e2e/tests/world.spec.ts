import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test("open the World, see an Island's Stage buildings, and go from one and from the Island to the Board", async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await expect(
    page.getByRole('heading', { name: 'Job Search 2027' }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'World' }).click()

  const island = page.getByRole('group', { name: 'Job Search 2027' })
  const focus = island.getByRole('button', { name: 'Focus on Job Search 2027' })
  // One Stage building per Stage; no Stage is named until the Island is chosen
  const buildings = island.getByRole('button', { name: /, 0 open Items$/ })
  await expect(buildings).toHaveCount(6)
  await expect(island.getByText('Wishlist')).toHaveCount(0)
  await focus.click()
  await expect(buildings).toHaveText([
    'Wishlist',
    'Applied',
    'Screening',
    'Interview',
    'Final round',
    'Offer',
  ])
  await expect(page.locator('canvas')).toBeVisible()

  // A Stage building opens the Board at its Stage, until there is a Zone view
  await island.getByRole('button', { name: 'Interview, 0 open Items' }).click()
  const columns = page.getByRole('list', { name: 'Stages' }).getByRole('heading')
  await expect(columns).toHaveText(['Interview'])

  // The Island itself links to its whole Board
  await page.getByRole('link', { name: 'World' }).click()
  await focus.click()
  await island
    .getByRole('button', { name: 'Open the Board of Job Search 2027' })
    .click()
  await expect(columns).toHaveCount(6)
  await expect(
    page.getByRole('heading', { name: 'Job Search 2027' }),
  ).toBeVisible()
})

test("an Item counts in its Stage's building in the World, and follows a move", async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await page.getByLabel('Title').fill('Acme')
  await page.getByRole('button', { name: 'Add Item' }).click()
  await expect(page.getByRole('heading', { name: 'Acme' })).toBeVisible()

  await page.getByRole('link', { name: 'World' }).click()
  const island = page.getByRole('group', { name: 'Job Search 2027' })
  const building = (name: string) => island.getByRole('button', { name })
  await expect(building('Wishlist, 1 open Item')).toHaveCount(1)
  await expect(building('Interview, 0 open Items')).toHaveCount(1)

  await island.getByRole('button', { name: 'Focus on Job Search 2027' }).click()
  await building('Wishlist, 1 open Item').click()
  const moved = page.waitForResponse((r) => r.url().endsWith('/move/') && r.ok())
  await page.getByLabel('Move Acme').selectOption('Interview')
  await moved

  await page.getByRole('link', { name: 'World' }).click()
  await expect(building('Interview, 1 open Item')).toHaveCount(1)
  await expect(building('Wishlist, 0 open Items')).toHaveCount(1)
})

test('an archived Tracker rests as a Dormant Island and comes back when restored', async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await expect(
    page.getByRole('heading', { name: 'Job Search 2027' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Archive Tracker' }).click()
  await expect(page.getByText('No Trackers yet.')).toBeVisible()

  await page.getByRole('link', { name: 'World' }).click()
  await page
    .getByRole('button', { name: 'Restore Job Search 2027, a Dormant Island' })
    .click()

  await expect(
    page.getByRole('button', { name: 'Focus on Job Search 2027' }),
  ).toBeVisible()
})

test('drag an Island, reload, and it stays where it was moved to', async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await expect(
    page.getByRole('heading', { name: 'Job Search 2027' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'World' }).click()

  const name = page.getByRole('button', { name: 'Focus on Job Search 2027' })
  await expect(page.locator('canvas')).toBeVisible()
  // Grab the Islet at its first Stage building, just below where its name goes, and drag it down
  const zone = page.getByRole('button', { name: 'Wishlist, 0 open Items' })
  const box = (await zone.boundingBox())!
  const saved = page.waitForResponse(
    (r) => r.url().includes('/api/world/islands/') && r.request().method() === 'PUT',
  )
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 30)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height + 130, {
    steps: 10,
  })
  await page.mouse.up()
  const put = await saved
  expect(put.ok()).toBe(true)
  const moved = put.request().postDataJSON()
  // Dragged down the screen, so further into the World
  expect(moved.z).toBeGreaterThan(1)

  const loaded = page.waitForResponse(
    (r) => r.url().endsWith('/api/world/islands/') && r.request().method() === 'GET',
  )
  await page.reload()

  expect(await (await loaded).json()).toEqual([
    expect.objectContaining({ x: moved.x, z: moved.z }),
  ])
  await expect(name).toBeVisible()
})
