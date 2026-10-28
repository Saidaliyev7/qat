import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// The server build, as an app ships: `qat add` copies the components, `qat compress` writes dist/
// (with dist/server/), `qat preview` serves it.
const qat = 'node ../../packages/toolchain/bin/qat.js'
const port = freePort('admin')
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: {
    command: `${qat} add button shell input select table badge avatar breadcrumb dialog list timeline toggle toast empty --qx --force && ${qat} compress . && ${qat} preview . --port ${port}`,
    url: `http://localhost:${port}/orders`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
