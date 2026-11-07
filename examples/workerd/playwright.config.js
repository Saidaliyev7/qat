import { defineConfig } from '@playwright/test'
import { origin, port } from './ports.js'

// The edge builds in workerd (serve.mjs): examples/ssr's progressive-form suite, unchanged, against
// its edge-cloudflare build, and a federated shell built for edge and edge-cloudflare rendering
// account (its own Node server) through /__qat/fragment; every server on a port the system picks
// (ports.js).
const qat = 'node ../../packages/toolchain/bin/qatjs.js'

export default defineConfig({
  timeout: 60_000,
  workers: 1,
  use: { channel: 'chrome', headless: true },
  projects: [
    { name: 'forms (edge-cloudflare)', testDir: '../ssr/e2e', testMatch: 'forms.spec.js', use: { baseURL: origin('ssr') } },
    { name: 'fragment (edge, edge-cloudflare)', testDir: 'e2e', testMatch: 'fragment.spec.js' },
  ],
  webServer: [
    { command: `${qat} federate ../federation/account && ${qat} preview ../federation/account --port ${port.account}`, url: `${origin('account')}/qat.json`, reuseExistingServer: false, timeout: 120_000 },
    { command: 'node serve.mjs', url: `${origin('edge-cloudflare')}/`, reuseExistingServer: false, timeout: 180_000 },
  ],
})
