import { defineConfig } from '@playwright/test'

// (e2e/devtools.spec.js runs only under this config)
process.env.QAT_DEVTOOLS = '1'

// The devtools panel (Phase 8 B5) on the shop, against `qat dev --devtools`: every tab, and the
// resource count across repeated navigation.
export default defineConfig({
  testDir: 'e2e',
  testMatch: 'devtools.spec.js',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: 'http://localhost:4177', channel: 'chrome', headless: true },
  webServer: { command: 'node ../../packages/toolchain/bin/qat.js dev . --port 4177 --devtools', url: 'http://localhost:4177', reuseExistingServer: false, timeout: 60_000 },
})
