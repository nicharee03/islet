import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test('create a Tracker and see its empty Board', async ({ page }) => {
  await signUp(page, uniqueEmail())
  await expect(page.getByText('No Trackers yet.')).toBeVisible()

  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()

  await expect(
    page.getByRole('heading', { name: 'Job Search 2027' }),
  ).toBeVisible()
  await expect(
    page.getByRole('list', { name: 'Stages' }).getByRole('heading'),
  ).toHaveText([
    'Wishlist',
    'Applied',
    'Screening',
    'Interview',
    'Final round',
    'Offer',
  ])

  await page.getByRole('link', { name: 'Islet' }).click()
  await expect(
    page.getByRole('link', { name: 'Job Search 2027' }),
  ).toBeVisible()
})
