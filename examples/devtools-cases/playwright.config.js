import { defineConfig } from '@playwright/test'

// The devtools fixtures, against `qat dev --devtools`.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4190', channel: 'chrome', headless: true },
  webServer: { command: 'node ../../packages/toolchain/bin/qat.js dev . --port 4190 --devtools', url: 'http://localhost:4190', reuseExistingServer: false, timeout: 60_000 },
})
