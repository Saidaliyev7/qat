import { defineConfig } from '@playwright/test'

// (e2e/devtools.spec.js runs only under this config)
process.env.QAT_DEVTOOLS_FED = '1'

// The devtools' Federation tab (Phase 8 B5): the shell in `qat dev --devtools` (4320) with its four
// remotes built and served from their dist/ (4301–4304, as the shell's qat.federate.js names them).
const qat = 'node ../../packages/toolchain/bin/qat.js'
const serve = (app, port) => ({ command: `${qat} preview ${app} --port ${port}`, url: `http://localhost:${port}/qat.json`, reuseExistingServer: false, timeout: 60_000 })

export default defineConfig({
  testDir: 'e2e',
  testMatch: 'devtools.spec.js',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4320', channel: 'chrome', headless: true },
  webServer: [
    { command: `node build.js && ${qat} preview payments --port 4301`, url: 'http://localhost:4301/qat.json', reuseExistingServer: false, timeout: 180_000 },
    serve('widgets', 4302),
    serve('account', 4303),
    serve('angular-widgets', 4304),
    { command: `${qat} dev shell --port 4320 --devtools`, url: 'http://localhost:4320/', reuseExistingServer: false, timeout: 60_000 },
  ],
})
