import { chromium, type FullConfig } from '@playwright/test'

/**
 * Loads the app once before any test. Vite compiles modules on first request, and that
 * first load can outlast a test's timeout when several tests hit it at once.
 */
export default async function warmUp(config: FullConfig) {
  const { baseURL } = config.projects[0].use
  const browser = await chromium.launch()
  const page = await browser.newPage()
  await page.goto(`${baseURL}/sign-up`, { timeout: 120_000 })
  await page.getByLabel('Email').waitFor({ timeout: 120_000 })
  await browser.close()
}
