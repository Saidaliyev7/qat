import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

const port = freePort('build-targets')

// QAT_SERVER=dev (default) runs against `qat dev`, =preview against dist/ from `qat compress`.
const servers = {
  dev: { command: `node ../../packages/toolchain/bin/qat.js dev . --port ${port}`, port },
  preview: { command: `node ../../packages/toolchain/bin/qat.js compress . && node ../../packages/toolchain/bin/qat.js preview . --port ${port}`, port },
}
const s = servers[process.env.QAT_SERVER ?? 'dev']

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${s.port}`, channel: 'chrome', headless: true },
  webServer: { command: s.command, url: `http://localhost:${s.port}`, reuseExistingServer: false, timeout: 60_000 },
})
