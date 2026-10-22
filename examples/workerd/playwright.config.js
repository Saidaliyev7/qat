import { defineConfig } from '@playwright/test'

// The edge builds in workerd (serve.mjs): examples/ssr's progressive-form suite, unchanged, against
// its edge-cloudflare build (4390), and a federated shell built for edge (4391) and
// edge-cloudflare (4392) rendering account (4393, its own Node server) through /__qat/fragment.
const qat = 'node ../../packages/toolchain/bin/qat.js'

export default defineConfig({
  timeout: 60_000,
  workers: 1,
  use: { channel: 'chrome', headless: true },
  projects: [
    { name: 'forms (edge-cloudflare)', testDir: '../ssr/e2e', testMatch: 'forms.spec.js', use: { baseURL: 'http://localhost:4390' } },
    { name: 'fragment (edge, edge-cloudflare)', testDir: 'e2e', testMatch: 'fragment.spec.js' },
  ],
  webServer: [
    { command: `${qat} federate ../federation/account && ${qat} preview ../federation/account --port 4393`, url: 'http://localhost:4393/qat.json', reuseExistingServer: false, timeout: 120_000 },
    { command: 'node serve.mjs', url: 'http://localhost:4392/', reuseExistingServer: false, timeout: 180_000 },
  ],
})
