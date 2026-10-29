import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// QAT_SERVER=build (default): qat compress, then qat preview serves dist/; QAT_SERVER=dev: qat dev.
const qat = 'node ../../packages/toolchain/bin/qat.js'
const port = freePort('bridge-angular')
const build = process.env.QAT_SERVER !== 'dev'
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: {
    command: build ? `${qat} compress . && ${qat} preview . --port ${port}` : `${qat} dev . --port ${port} --no-open`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
