import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// (e2e/devtools.spec.js runs only under this config)
process.env.QAT_DEVTOOLS = '1'

// The devtools panel (Phase 8 B5) on the shop, against `qatjs dev --devtools`: every tab, and the
// resource count across repeated navigation.
const port = freePort('shop-devtools')
export default defineConfig({
  testDir: 'e2e',
  testMatch: 'devtools.spec.js',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: { command: `node ../../packages/toolchain/bin/qatjs.js dev . --port ${port} --devtools`, url: `http://localhost:${port}`, reuseExistingServer: false, timeout: 60_000 },
})
