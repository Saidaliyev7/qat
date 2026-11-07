import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

// the library built with `qatjs compress --lib`, the React app built with Vite, served by `vite preview`
const port = freePort('lib-react')
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: {
    command: `node ../../packages/toolchain/bin/qatjs.js compress --lib ../lib-elements && node node_modules/vite/bin/vite.js build && node node_modules/vite/bin/vite.js preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
