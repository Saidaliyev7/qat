import { defineConfig } from '@playwright/test'

// QAT_SERVER=dev (default): `qat dev --devtools` (inline source maps, report() in the page);
// =preview: dist/ from `qat compress --sourcemap` (its .map files beside the chunks).
const servers = {
  dev: { command: 'node ../../packages/toolchain/bin/qat.js dev . --port 4191 --devtools', port: 4191 },
  preview: { command: 'node ../../packages/toolchain/bin/qat.js compress . --sourcemap && node ../../packages/toolchain/bin/qat.js preview . --port 4192', port: 4192 },
}
const s = servers[process.env.QAT_SERVER ?? 'dev']

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${s.port}`, channel: 'chrome', headless: true },
  webServer: { command: s.command, url: `http://localhost:${s.port}`, reuseExistingServer: false, timeout: 60_000 },
})
