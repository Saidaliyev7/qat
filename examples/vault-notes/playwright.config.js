import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

const port = freePort('vault-notes')

// `qatjs dev` serves the app, its relay (/__qat/sync) and the vault's server copy (/__qat/vault/:
// one developer's, in node_modules/.qat/vault).
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: { command: `node copy-ui.js && node ../../packages/toolchain/bin/qatjs.js dev . --port ${port}`, url: `http://localhost:${port}`, reuseExistingServer: false, timeout: 60_000 },
})
