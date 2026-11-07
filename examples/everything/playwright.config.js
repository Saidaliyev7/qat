import { defineConfig } from '@playwright/test'
import { port } from './e2e/ports.js'

// The shell and three remotes (e2e/serve.mjs). QAT_MODE=client|server|island picks the routes'
// default mode (static is refused by qatjs check: e2e/everything.spec.js asserts why).
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port.shell}`, channel: 'chrome', headless: true, launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } },
  webServer: { command: 'node e2e/serve.mjs', url: `http://localhost:${port.shell}/`, reuseExistingServer: false, timeout: 240_000 },
})
