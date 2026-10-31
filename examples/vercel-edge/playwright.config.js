import { defineConfig } from '@playwright/test'
import { origin } from './ports.js'

// The edge build in Vercel's Edge Runtime (serve.mjs): examples/ssr's render-mode suite, unchanged,
// against its generic edge build run as an Edge Function (11b B4, D304). The form suite is not run:
// the edge target leaves forms to the browser (QX-EDGE-NO-ALS); workerd runs it on edge-cloudflare.
export default defineConfig({
  timeout: 60_000,
  workers: 1,
  use: { channel: 'chrome', headless: true, baseURL: origin },
  projects: [{ name: 'render modes (edge, Vercel Edge Runtime)', testDir: '../ssr/e2e', testMatch: ['render-modes.spec.js', 'delta.spec.js'] }],
  webServer: { command: 'node serve.mjs', url: `${origin}/`, reuseExistingServer: false, timeout: 180_000 },
})
