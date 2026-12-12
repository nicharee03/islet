import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test('archive a Tracker, see it disappear, restore it, and see it back', async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await page.getByLabel('Title').fill('Acme')
  await page.getByRole('button', { name: 'Add Item' }).click()
  await expect(page.getByRole('heading', { name: 'Acme' })).toBeVisible()
  await page.getByRole('link', { name: 'Job Search 2027' }).click()

  await page.getByRole('button', { name: 'Archive Tracker' }).click()

  await expect(page.getByText('No Trackers yet.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Job Search 2027' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Restore Job Search 2027' }).click()
  await page.getByRole('link', { name: 'Job Search 2027' }).click()

  await expect(
    page.getByRole('list', { name: 'Wishlist' }).getByRole('link', { name: 'Acme' }),
  ).toBeVisible()
})
