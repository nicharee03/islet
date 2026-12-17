import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test('export, sign up a new account, import, and see the same Trackers and World', async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await page.getByLabel('Title').fill('Acme')
  await page.getByRole('button', { name: 'Add Item' }).click()
  await expect(page.getByRole('heading', { name: 'Acme' })).toBeVisible()

  await page.getByRole('link', { name: 'Profile' }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export all your data' }).click()
  const file = await (await downloading).path()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await signUp(page, uniqueEmail())
  await page.getByRole('link', { name: 'Profile' }).click()
  await page.getByLabel(/Import an export/).setInputFiles(file)
  await expect(page.getByText(/^Imported\./)).toBeVisible()

  await page.getByRole('link', { name: 'See your Trackers' }).click()
  await page.getByRole('link', { name: 'Job Search 2027' }).click()
  await expect(
    page.getByRole('list', { name: 'Wishlist' }).getByRole('link', { name: 'Acme' }),
  ).toBeVisible()
  await page.getByRole('link', { name: 'World' }).click()
  await expect(
    page
      .getByRole('group', { name: 'Job Search 2027' })
      .getByRole('button', { name: 'Wishlist, 1 open Item' }),
  ).toHaveCount(1)
})
