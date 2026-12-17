import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test("open the World, open a Zone close up, and go from it to its Tracker's Board", async ({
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
  // Only the first Stage is named until the Island is chosen
  await expect(island.getByRole('button')).toHaveText(['Job Search 2027', 'Wishlist'])
  await island.getByRole('button', { name: 'Focus on Job Search 2027' }).click()
  await expect(island.getByRole('button')).toHaveText([
    'Job Search 2027',
    'Wishlist',
    'Applied',
    'Screening',
    'Interview',
    'Final round',
    'Offer',
  ])
  await expect(page.locator('canvas')).toBeVisible()

  await island.getByRole('button', { name: 'Interview' }).click()

  // The Zone view: only that Zone, until Back to World or Escape
  const back = page.getByRole('button', { name: /Back to World/ })
  await expect(back).toBeFocused()
  await expect(
    page.getByRole('button', { name: 'Focus on Job Search 2027' }),
  ).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(island.getByRole('button', { name: 'Interview' })).toBeFocused()

  // A reload in a Zone view shows the World
  await island.getByRole('button', { name: 'Interview' }).click()
  await expect(back).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Focus on Job Search 2027' }),
  ).toBeVisible()
  await expect(back).toBeHidden()

  await page.getByRole('button', { name: 'Focus on Job Search 2027' }).click()
  await island.getByRole('button', { name: 'Interview' }).click()
  await back.click()
  await expect(back).toBeHidden()
  await island.getByRole('button', { name: 'Interview' }).click()
  await page.getByRole('link', { name: 'Open the Board at Interview' }).click()

  await expect(
    page.getByRole('list', { name: 'Stages' }).getByRole('heading'),
  ).toHaveText(['Interview'])
  await expect(
    page.getByRole('heading', { name: 'Job Search 2027' }),
  ).toBeVisible()
})

test('an Item shows on its Zone in the World, follows a move, and opens', async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await page.getByLabel('Title').fill('Acme')
  await page.getByRole('button', { name: 'Add Item' }).click()
  await expect(page.getByRole('heading', { name: 'Acme' })).toBeVisible()

  await page.getByRole('link', { name: 'World' }).click()
  const zone = (name: string) =>
    page
      .getByRole('group', { name: 'Job Search 2027' })
      .getByRole('group', { name, exact: true })
  await expect(zone('Wishlist').getByRole('button', { name: 'Acme' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Acme' })).toHaveCount(1)

  await zone('Wishlist').getByRole('button', { name: 'Wishlist' }).click()
  await page.getByRole('link', { name: 'Open the Board at Wishlist' }).click()
  const moved = page.waitForResponse((r) => r.url().endsWith('/move/') && r.ok())
  await page.getByLabel('Move Acme').selectOption('Interview')
  await moved

  await page.getByRole('link', { name: 'World' }).click()
  await expect(zone('Interview').getByRole('button', { name: 'Acme' })).toHaveCount(1)
  await expect(zone('Wishlist').getByRole('button', { name: 'Acme' })).toHaveCount(0)

  await zone('Interview').getByRole('button', { name: 'Acme' }).click()
  await expect(page.getByRole('heading', { name: 'Acme' })).toBeVisible()
  await expect(page).toHaveURL(/\/items\/\d+$/)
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
  // Grab the first islet, just below its label, and drag it down
  const zone = page.getByRole('button', { name: 'Wishlist', exact: true })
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
