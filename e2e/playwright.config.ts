import { defineConfig, devices } from '@playwright/test'

/** Critical journeys only, run against the full stack in Docker Compose. */
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'docker compose up --build',
    cwd: '..',
    // Through the Vite proxy, so it's only ready once the API and database are too.
    url: 'http://localhost:5173/api/health/',
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
})
