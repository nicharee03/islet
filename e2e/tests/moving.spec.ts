import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test('move an Item across the Board and see it in its Stage history', async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await page.getByLabel('Title').fill('Acme')
  await page.getByRole('button', { name: 'Add Item' }).click()
  await expect(page.getByRole('heading', { name: 'Acme' })).toBeVisible()
  await page.getByRole('link', { name: 'Job Search 2027' }).click()

  await page.getByLabel('Move Acme').selectOption('Interview')
  await expect(
    page.getByRole('list', { name: 'Interview' }).getByRole('link', { name: 'Acme' }),
  ).toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('list', { name: 'Interview' }).getByRole('link', { name: 'Acme' }),
  ).toBeVisible()

  // Wait for the move to be saved before leaving the page.
  const moved = page.waitForResponse((r) => r.url().endsWith('/move/') && r.ok())
  await page.getByLabel('Move Acme').selectOption('Applied')
  await moved
  await page.getByRole('link', { name: 'Acme' }).click()

  await expect(page.getByRole('list', { name: 'Stage history' }).getByRole('listitem')).toHaveText([
    /^Added to Wishlist/,
    /^Moved from Wishlist to Interview/,
    /^Moved from Interview to Applied/,
  ])
})
