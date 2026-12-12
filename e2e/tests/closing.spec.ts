import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test('close an Item as Rejected, see it leave the Board, and find it under Closed', async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await page.getByLabel('Title').fill('Acme')
  await page.getByLabel('Stage', { exact: true }).selectOption('Interview')
  await page.getByRole('button', { name: 'Add Item' }).click()

  await page.getByLabel('Outcome').selectOption('Rejected')
  await page.getByRole('button', { name: 'Close Item' }).click()
  await expect(page.getByText(/Closed as Rejected/)).toBeVisible()

  await page.getByRole('link', { name: 'Job Search 2027' }).click()
  await expect(page.getByRole('heading', { name: 'Interview' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Acme' })).toHaveCount(0)

  await page.getByLabel('Closed Items').check()
  const interview = page.getByRole('list', { name: 'Interview' })
  await expect(interview.getByRole('link', { name: 'Acme' })).toBeVisible()
  await expect(interview.getByText('Rejected')).toBeVisible()
})
