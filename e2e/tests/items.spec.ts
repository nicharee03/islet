import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test('add an Item with Field values, see it on the Board, and add a Note', async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()

  await page.getByLabel('Title').fill('Acme – Backend engineer')
  await page.getByLabel('Stage', { exact: true }).selectOption('Applied')
  await page.getByRole('button', { name: 'Add Item' }).click()

  await expect(
    page.getByRole('heading', { name: 'Acme – Backend engineer' }),
  ).toBeVisible()
  await page.getByLabel('Company', { exact: true }).fill('Acme')
  await page.getByLabel('Amount').fill('85000')
  await page.getByLabel('Currency').fill('GBP')
  await page.getByLabel('Work mode').selectOption('Remote')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()

  await page.reload()
  await expect(page.getByLabel('Company', { exact: true })).toHaveValue('Acme')
  await expect(page.getByLabel('Amount')).toHaveValue('85000')

  await page.getByRole('link', { name: 'Job Search 2027' }).click()
  await expect(
    page
      .getByRole('list', { name: 'Applied' })
      .getByRole('link', { name: 'Acme – Backend engineer' }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'Acme – Backend engineer' }).click()
  await page.getByLabel('New Note').fill('Recruiter called')
  await page.getByRole('button', { name: 'Add Note' }).click()
  await expect(
    page.getByRole('region', { name: 'Notes' }).getByText('Recruiter called'),
  ).toBeVisible()
})
