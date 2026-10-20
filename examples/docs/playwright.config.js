import { defineConfig } from '@playwright/test'

// The suite runs against the prerendered build, served by `qat preview` (as Lighthouse measures it).
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: 'http://localhost:4196', channel: 'chrome', headless: true },
  webServer: { command: 'node prerender.mjs && node ../../packages/toolchain/bin/qat.js preview . --port 4196', url: 'http://localhost:4196', reuseExistingServer: false, timeout: 120_000 },
})
