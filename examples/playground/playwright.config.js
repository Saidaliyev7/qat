import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

const port = freePort('playground')
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: { command: `node ../../packages/compiler/build-browser.mjs && node serve.js ${port}`, url: `http://localhost:${port}`, reuseExistingServer: false, timeout: 60_000 },
})
