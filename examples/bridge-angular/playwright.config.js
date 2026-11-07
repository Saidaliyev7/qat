import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// QAT_SERVER=build (default): qatjs compress, then qatjs preview serves dist/; QAT_SERVER=dev: qatjs dev.
const qat = 'node ../../packages/toolchain/bin/qatjs.js'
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
