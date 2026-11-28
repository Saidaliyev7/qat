import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

const port = freePort('sync')

// `qatjs dev` serves the app and is its relay (/__qat/sync).
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, ...(process.env.QAT_BROWSER ? { browserName: process.env.QAT_BROWSER } : { channel: 'chrome' }), headless: true },
  webServer: { command: `node ../../packages/toolchain/bin/qatjs.js dev . --port ${port}`, url: `http://localhost:${port}`, reuseExistingServer: false, timeout: 60_000 },
})
