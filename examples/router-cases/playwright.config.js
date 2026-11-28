import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

const port = freePort('router-cases')

// QAT_SERVER=dev (default) runs against `qatjs dev`, =preview against dist/ from `qatjs compress`.
const servers = {
  dev: { command: `node ../../packages/toolchain/bin/qatjs.js dev . --port ${port}`, port },
  preview: { command: `node ../../packages/toolchain/bin/qatjs.js compress . && node ../../packages/toolchain/bin/qatjs.js preview . --port ${port}`, port },
}
const s = servers[process.env.QAT_SERVER ?? 'dev']

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${s.port}`, ...(process.env.QAT_BROWSER ? { browserName: process.env.QAT_BROWSER } : { channel: 'chrome' }), headless: true },
  webServer: { command: s.command, url: `http://localhost:${s.port}`, reuseExistingServer: false, timeout: 60_000 },
})
