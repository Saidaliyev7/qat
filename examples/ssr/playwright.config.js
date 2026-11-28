import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// the server build: `qatjs compress` writes dist/server/, `qatjs preview` serves it
const port = freePort('ssr')
export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, ...(process.env.QAT_BROWSER ? { browserName: process.env.QAT_BROWSER } : { channel: 'chrome' }), headless: true },
  webServer: { command: `node ../../packages/toolchain/bin/qatjs.js compress . && node ../../packages/toolchain/bin/qatjs.js preview . --port ${port}`, url: `http://localhost:${port}`, reuseExistingServer: false, timeout: 60_000 },
})
