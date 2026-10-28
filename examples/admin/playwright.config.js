import { defineConfig } from '@playwright/test'

// The server build, as an app ships: `qat add` copies the components, `qat compress` writes dist/
// (with dist/server/), `qat preview` serves it.
const qat = 'node ../../packages/toolchain/bin/qat.js'
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4192', channel: 'chrome', headless: true },
  webServer: {
    command: `${qat} add button shell input select table badge avatar breadcrumb dialog list timeline toggle toast empty --qx --force && ${qat} compress . && ${qat} preview . --port 4192`,
    url: 'http://localhost:4192/orders',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
