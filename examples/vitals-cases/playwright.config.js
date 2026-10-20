import { defineConfig } from '@playwright/test'

// QAT_SERVER=dev (default) runs against `qat dev`, =preview against dist/ from `qat compress`.
const servers = {
  dev: { command: 'node ../../packages/toolchain/bin/qat.js dev . --port 4188', port: 4188 },
  preview: { command: 'node ../../packages/toolchain/bin/qat.js compress . && node ../../packages/toolchain/bin/qat.js preview . --port 4189', port: 4189 },
}
const s = servers[process.env.QAT_SERVER ?? 'dev']

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${s.port}`, channel: 'chrome', headless: true },
  webServer: { command: s.command, url: `http://localhost:${s.port}`, reuseExistingServer: false, timeout: 60_000 },
})
