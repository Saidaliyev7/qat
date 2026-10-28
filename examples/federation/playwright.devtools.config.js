import { defineConfig } from '@playwright/test'
import { origin, port } from './ports.js'

// (e2e/devtools.spec.js runs only under this config)
process.env.QAT_DEVTOOLS_FED = '1'

// The devtools' Federation tab (Phase 8 B5): the shell in `qat dev --devtools` with its four
// remotes built and served from their dist/, each on a port the system picks (ports.js).
const qat = 'node ../../packages/toolchain/bin/qat.js'
const serve = (app) => ({ command: `${qat} preview ${app} --port ${port[app]}`, url: `${origin(app)}/qat.json`, reuseExistingServer: false, timeout: 60_000 })

export default defineConfig({
  testDir: 'e2e',
  testMatch: 'devtools.spec.js',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: origin('devtools'), channel: 'chrome', headless: true },
  webServer: [
    { command: `node build.js && ${qat} preview payments --port ${port.payments}`, url: `${origin('payments')}/qat.json`, reuseExistingServer: false, timeout: 180_000 },
    serve('widgets'),
    serve('account'),
    serve('angular-widgets'),
    { command: `${qat} dev shell --port ${port.devtools} --devtools`, url: `${origin('devtools')}/`, reuseExistingServer: false, timeout: 60_000 },
  ],
})
