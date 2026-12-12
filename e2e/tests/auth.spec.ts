import { execSync } from 'node:child_process'
import { expect, test, type Page } from '@playwright/test'

const password = 'a-strong-e2e-passphrase'
const uniqueEmail = () =>
  `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`

async function signUp(page: Page, email: string) {
  await page.goto('/sign-up')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}

async function signIn(page: Page, email: string, withPassword = password) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(withPassword)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Finds the reset link in the email Django printed to the API's console. */
function resetLinkFor(email: string): string {
  const raw = execSync('docker compose logs api --no-log-prefix', {
    cwd: '..',
    encoding: 'utf8',
  })
  // The email body is quoted-printable: undo soft line breaks and =XX escapes.
  const logs = raw
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
  const escaped = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(
    `${escaped}\\)[\\s\\S]*?(https?://\\S+/reset-password/\\S+/\\S+)`,
  ).exec(logs)
  if (!match) throw new Error(`No reset email found for ${email}`)
  return match[1]
}

test('sign up, sign out, sign in and change the time zone', async ({
  page,
}) => {
  const email = uniqueEmail()
  await signUp(page, email)
  await expect(page.getByRole('status')).toHaveText('API: ok · Database: ok')

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

  // A protected page sends a signed-out visitor to sign-in, then back.
  await page.goto('/profile')
  await expect(page).toHaveURL('/sign-in')
  await signIn(page, email)
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible()
  await expect(page.getByText(`Email: ${email}`)).toBeVisible()

  await page.getByLabel('Time zone').selectOption('Asia/Bangkok')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Time zone')).toHaveValue('Asia/Bangkok')
})

test('sign-in rejects a wrong password', async ({ page }) => {
  const email = uniqueEmail()
  await signUp(page, email)
  await page.getByRole('button', { name: 'Sign out' }).click()

  await signIn(page, email, 'not-the-password')

  await expect(page.getByRole('alert')).toHaveText(
    'Email or password is incorrect.',
  )
})

test('reset a forgotten password', async ({ page }) => {
  const email = uniqueEmail()
  await signUp(page, email)
  await page.getByRole('button', { name: 'Sign out' }).click()

  await page.getByRole('link', { name: 'Forgot your password?' }).click()
  await expect(
    page.getByRole('heading', { name: 'Reset your password' }),
  ).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByRole('status')).toContainText('sent it a link')

  await page.goto(resetLinkFor(email))
  const newPassword = 'a-different-e2e-passphrase'
  await page.getByLabel('New password').fill(newPassword)
  await page.getByRole('button', { name: 'Change password' }).click()
  await page.getByRole('link', { name: 'Sign in' }).click()

  await signIn(page, email, newPassword)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
})
