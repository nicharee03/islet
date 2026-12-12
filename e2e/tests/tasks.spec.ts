import { expect, test } from '@playwright/test'
import { signUp, uniqueEmail } from './helpers'

test('add a dated Task, see it in Upcoming, complete it, and see it go', async ({
  page,
}) => {
  await signUp(page, uniqueEmail())
  await page.getByLabel('Name').fill('Job Search 2027')
  await page.getByRole('button', { name: 'Create Tracker' }).click()
  await page.getByLabel('Title').fill('Acme')
  await page.getByRole('button', { name: 'Add Item' }).click()

  // The Template's default Tasks come with every new Item.
  await expect(page.getByRole('checkbox', { name: 'Research the company' })).toBeVisible()

  const form = page.getByRole('form', { name: 'New Task' })
  await form.getByLabel('Task').fill('Send take-home')
  await form.getByLabel('Due').selectOption('On a date')
  await form.getByLabel('Due date').fill('2027-01-15')
  await form.getByRole('button', { name: 'Add Task' }).click()
  await expect(page.getByRole('checkbox', { name: 'Send take-home' })).toBeVisible()

  await page.getByRole('link', { name: 'Upcoming' }).click()
  const task = page.getByRole('checkbox', { name: 'Send take-home' })
  await expect(task).toBeVisible()
  // Undated default Tasks aren't in Upcoming.
  await expect(page.getByRole('checkbox', { name: 'Research the company' })).toHaveCount(0)

  const completed = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok())
  await task.check()
  await completed
  await expect(task).toHaveCount(0)
  await page.reload()
  await expect(page.getByText(/Nothing due/)).toBeVisible()
})
