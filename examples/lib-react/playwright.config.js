import { defineConfig } from '@playwright/test'

// the library built with `qat compress --lib`, the React app built with Vite, served by `vite preview`
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4199', channel: 'chrome', headless: true },
  webServer: {
    command: 'node ../../packages/toolchain/bin/qat.js compress --lib ../lib-elements && node node_modules/vite/bin/vite.js build && node node_modules/vite/bin/vite.js preview --port 4199 --strictPort',
    url: 'http://localhost:4199',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
