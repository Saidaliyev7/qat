import { defineConfig } from '@playwright/test'

// the server build: `qat compress` writes dist/server/, `qat preview` serves it
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4188', channel: 'chrome', headless: true },
  webServer: { command: 'node ../../packages/toolchain/bin/qat.js compress . && node ../../packages/toolchain/bin/qat.js preview . --port 4188', url: 'http://localhost:4188', reuseExistingServer: false, timeout: 60_000 },
})
