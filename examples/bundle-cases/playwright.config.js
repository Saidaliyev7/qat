import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// One server script builds dist/ and dist/officer/ (`qatjs compress --audience officer`) and serves
// them, as `qatjs preview` does, with `qatjs dev` beside them — on ports the system picks (e2e/serve.mjs
// and the spec read them from the environment this sets).
const full = freePort('bundle-full')
const officer = freePort('bundle-officer')
freePort('bundle-dev')
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${full}`, channel: 'chrome', headless: true },
  webServer: { command: 'node e2e/serve.mjs', url: `http://localhost:${officer}`, reuseExistingServer: false, timeout: 60_000 },
})
