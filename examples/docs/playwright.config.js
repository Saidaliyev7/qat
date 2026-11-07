import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// The suite runs against the prerendered build, served by `qatjs preview` (as Lighthouse measures it).
const port = freePort('docs')
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: { command: `node prerender.mjs && node ../../packages/toolchain/bin/qatjs.js preview . --port ${port}`, url: `http://localhost:${port}`, reuseExistingServer: false, timeout: 120_000 },
})
