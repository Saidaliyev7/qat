import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// The devtools fixtures, against `qatjs dev --devtools`.
const port = freePort('devtools-cases')
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: { command: `node ../../packages/toolchain/bin/qatjs.js dev . --port ${port} --devtools`, url: `http://localhost:${port}`, reuseExistingServer: false, timeout: 60_000 },
})
