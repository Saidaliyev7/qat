import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

const port = freePort('ui-gallery')

// The default runs the gallery on `qatjs dev`; QAT_SERVER=preview runs it from dist/ (`qatjs compress`
// then `qatjs preview`), as an app ships.
const servers = {
  dev: { command: `node copy-ui.js && node ../../packages/toolchain/bin/qatjs.js dev . --port ${port}`, port },
  preview: { command: `node copy-ui.js && node ../../packages/toolchain/bin/qatjs.js compress . && node ../../packages/toolchain/bin/qatjs.js preview . --port ${port}`, port },
}
const s = servers[process.env.QAT_SERVER ?? 'dev']

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  // (QAT_BROWSER=firefox|webkit runs the suite in that engine, as Playwright ships it: D358)
  use: { baseURL: `http://localhost:${s.port}`, ...(process.env.QAT_BROWSER ? { browserName: process.env.QAT_BROWSER } : { channel: 'chrome' }), headless: true },
  webServer: { command: s.command, url: `http://localhost:${s.port}`, reuseExistingServer: false, timeout: 60_000 },
})
