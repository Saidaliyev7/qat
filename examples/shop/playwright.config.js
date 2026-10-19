import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: 'http://localhost:4173', channel: 'chrome', headless: true },
  webServer: { command: 'node serve.js', url: 'http://localhost:4173', reuseExistingServer: true },
})
