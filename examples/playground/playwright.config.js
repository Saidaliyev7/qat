import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:4190', channel: 'chrome', headless: true },
  webServer: { command: 'node ../../packages/compiler/build-browser.mjs && node serve.js 4190', url: 'http://localhost:4190', reuseExistingServer: false, timeout: 60_000 },
})
