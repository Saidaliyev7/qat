import { defineConfig } from '@playwright/test'
import { origin, port } from './ports.js'

// HMR across federation: the shell in `qatjs dev` with payments from its own `qatjs dev` (via
// --remote); account and widgets — and the built shell and payments, for --shell — from their
// dist/. Every server on a port the system picks (ports.js).
const qat = 'node ../../packages/toolchain/bin/qatjs.js'
const preview = (app) => ({ command: `${qat} preview ${app} --port ${port[app]}`, url: `${origin(app)}/qat.json`, reuseExistingServer: false, timeout: 60_000 })

export default defineConfig({
  testDir: 'e2e',
  testMatch: 'hmr.spec.js',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: origin('shell-dev'), channel: 'chrome', headless: true },
  webServer: [
    { command: `node build.js && ${qat} preview shell --port ${port.shell}`, url: `${origin('shell')}/`, reuseExistingServer: false, timeout: 120_000 },
    preview('payments'),
    preview('widgets'),
    preview('angular-widgets'),
    preview('vue-widgets'),
    preview('vue-dates'),
    preview('ng-orders'),
    preview('account'),
    { command: `${qat} dev payments --port ${port['payments-dev']}`, url: `${origin('payments-dev')}/qat.json`, reuseExistingServer: false, timeout: 60_000 },
    // a bridged (Vue) remote in dev too: its expose remounts when its component changes (B3)
    { command: `${qat} dev vue-widgets --port ${port['vue-widgets-dev']}`, url: `${origin('vue-widgets-dev')}/qat.json`, reuseExistingServer: false, timeout: 60_000 },
    { command: `${qat} dev shell --port ${port['shell-dev']} --remote payments=${origin('payments-dev')} --remote vuewidgets=${origin('vue-widgets-dev')}`, url: `${origin('shell-dev')}/`, reuseExistingServer: false, timeout: 60_000 },
  ],
})
