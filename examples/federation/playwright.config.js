import { defineConfig } from '@playwright/test'

// The shell on 4300 and its remotes on 4301 (payments), 4302 (widgets, React) and 4303 (account),
// each served from its dist/ (`qat federate` then `qat preview`, which sends CORS headers).
const qat = 'node ../../packages/toolchain/bin/qat.js'
const serve = (app, port) => ({ command: `${qat} preview ${app} --port ${port}`, url: `http://localhost:${port}/${app === 'shell' ? '' : 'qat.json'}`, reuseExistingServer: false, timeout: 60_000 })

export default defineConfig({
  testDir: 'e2e',
  testIgnore: 'hmr.spec.js',
  timeout: 30_000,
  workers: 1,
  use: {
    baseURL: 'http://localhost:4300',
    channel: 'chrome',
    headless: true,
    // the version tests rewrite the shell's document with page.route; a fulfilled document has no
    // address space, so Chrome's Local Network Access check would block its fetches to localhost
    launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] },
  },
  webServer: [
    { command: `node build.js && ${qat} preview shell --port 4300`, url: 'http://localhost:4300/', reuseExistingServer: false, timeout: 120_000 },
    serve('payments', 4301),
    serve('widgets', 4302),
    serve('angular-widgets', 4304),
    serve('account', 4303),
  ],
})
