import { defineConfig } from '@playwright/test'
import { origin, port } from './ports.js'

// The shell and its remotes payments, widgets (React), angular-widgets and account, each on a port
// the system picks (ports.js) and served from its dist/ (`qatjs federate` then `qatjs preview`, which sends CORS headers).
const qat = 'node ../../packages/toolchain/bin/qatjs.js'
const serve = (app) => ({ command: `${qat} preview ${app} --port ${port[app]}`, url: `${origin(app)}/qat.json`, reuseExistingServer: false, timeout: 60_000 })

export default defineConfig({
  testDir: 'e2e',
  testIgnore: 'hmr.spec.js',
  timeout: 30_000,
  workers: 1,
  use: {
    baseURL: origin('shell'),
    channel: 'chrome',
    headless: true,
    // the version tests rewrite the shell's document with page.route; a fulfilled document has no
    // address space, so Chrome's Local Network Access check would block its fetches to localhost
    launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] },
  },
  webServer: [
    { command: `node build.js && ${qat} preview shell --port ${port.shell}`, url: `${origin('shell')}/`, reuseExistingServer: false, timeout: 120_000 },
    serve('payments'),
    serve('widgets'),
    serve('angular-widgets'),
    serve('vue-widgets'),
    serve('vue-dates'),
    serve('ng-orders'),
    serve('account'),
  ],
})
