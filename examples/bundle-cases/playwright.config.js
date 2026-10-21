import { defineConfig } from '@playwright/test'

// One server script builds dist/ and dist/officer/ (`qat compress --audience officer`) and serves
// them on 4190 and 4191, as `qat preview` does.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4190', channel: 'chrome', headless: true },
  webServer: { command: 'node e2e/serve.mjs', url: 'http://localhost:4191', reuseExistingServer: false, timeout: 60_000 },
})
