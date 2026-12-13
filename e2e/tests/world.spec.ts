import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test("open the World and go from a Zone to its Tracker's Board", async ({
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

  await expect(
    page.getByRole('list', { name: 'Stages' }).getByRole('heading'),
  ).toHaveCount(6)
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
