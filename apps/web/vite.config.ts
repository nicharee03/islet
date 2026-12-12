/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    // File events don't cross a Docker bind mount on Windows, so compose.yaml turns on polling.
    watch: process.env.WATCH_POLLING === 'true' ? { usePolling: true } : {},
    // The browser only talks to the Vite origin, so API calls stay same-origin (ADR-0003).
    // The Host header is kept so Django sees the browser's origin, as it will in production:
    // its host check, CSRF origin check and reset-link URLs all depend on it.
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET ?? 'http://localhost:8000',
        changeOrigin: false,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text', 'lcov'],
    },
  },
})
