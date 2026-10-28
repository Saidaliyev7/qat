import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

const port = freePort('ui-gallery')

// The default runs the gallery on `qat dev`; QAT_SERVER=preview runs it from dist/ (`qat compress`
// then `qat preview`), as an app ships.
const servers = {
  dev: { command: `node copy-ui.js && node ../../packages/toolchain/bin/qat.js dev . --port ${port}`, port },
  preview: { command: `node copy-ui.js && node ../../packages/toolchain/bin/qat.js compress . && node ../../packages/toolchain/bin/qat.js preview . --port ${port}`, port },
}
const s = servers[process.env.QAT_SERVER ?? 'dev']

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: `http://localhost:${s.port}`, channel: 'chrome', headless: true },
  webServer: { command: s.command, url: `http://localhost:${s.port}`, reuseExistingServer: false, timeout: 60_000 },
})
