import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// the server build: `qat compress` writes dist/server/, `qat preview` serves it
const port = freePort('ssr')
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: { command: `node ../../packages/toolchain/bin/qat.js compress . && node ../../packages/toolchain/bin/qat.js preview . --port ${port}`, url: `http://localhost:${port}`, reuseExistingServer: false, timeout: 60_000 },
})
