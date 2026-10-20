import { defineConfig } from '@playwright/test'

// HMR across federation: the shell in `qat dev` (4310) with payments from its own `qat dev` (4311,
// via --remote); account and widgets — and the built shell (4300) and payments (4301), for
// --shell — from their dist/.
const qat = 'node ../../packages/toolchain/bin/qat.js'
const preview = (app, port) => ({ command: `${qat} preview ${app} --port ${port}`, url: `http://localhost:${port}/qat.json`, reuseExistingServer: false, timeout: 60_000 })

export default defineConfig({
  testDir: 'e2e',
  testMatch: 'hmr.spec.js',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4310', channel: 'chrome', headless: true },
  webServer: [
    { command: `node build.js && ${qat} preview shell --port 4300`, url: 'http://localhost:4300/', reuseExistingServer: false, timeout: 120_000 },
    preview('payments', 4301),
    preview('widgets', 4302),
    preview('angular-widgets', 4304),
    preview('account', 4303),
    { command: `${qat} dev payments --port 4311`, url: 'http://localhost:4311/qat.json', reuseExistingServer: false, timeout: 60_000 },
    { command: `${qat} dev shell --port 4310 --remote payments=http://localhost:4311`, url: 'http://localhost:4310/', reuseExistingServer: false, timeout: 60_000 },
  ],
})
