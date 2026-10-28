import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

const port = freePort('report-cases')

// QAT_SERVER=dev (default): `qat dev --devtools` (inline source maps, report() in the page);
// =preview: dist/ from `qat compress --sourcemap` (its .map files beside the chunks).
const servers = {
  dev: { command: `node ../../packages/toolchain/bin/qat.js dev . --port ${port} --devtools`, port },
  preview: { command: `node ../../packages/toolchain/bin/qat.js compress . --sourcemap && node ../../packages/toolchain/bin/qat.js preview . --port ${port}`, port },
}
const s = servers[process.env.QAT_SERVER ?? 'dev']

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${s.port}`, channel: 'chrome', headless: true },
  webServer: { command: s.command, url: `http://localhost:${s.port}`, reuseExistingServer: false, timeout: 60_000 },
})
