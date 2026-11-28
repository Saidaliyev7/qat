import { defineConfig } from '@playwright/test'
import { freePort } from '../../scripts/test/free-port.mjs'

const port = freePort('shop')

// QAT_SERVER=dev runs the suite against `qatjs dev`, =preview against dist/ via `qatjs preview`;
// QAT_MODE=server|static|island against the server-rendered build (the routes' default mode);
// the default serves the esbuild build (build.js) with serve.js. QAT_BASE=/shop/ (with preview or
// QAT_MODE) builds with `--base /shop/` and runs every spec under it (e2e/test.js).
const base = process.env.QAT_BASE ? ` --base ${process.env.QAT_BASE}` : ''
const servers = {
  dev: { command: `node ../../packages/toolchain/bin/qatjs.js dev . --port ${port}`, port },
  preview: { command: `node ../../packages/toolchain/bin/qatjs.js compress .${base} && node ../../packages/toolchain/bin/qatjs.js preview . --port ${port}`, port },
  build: { command: `node serve.js`, port },
  // QAT_MODE=server|static|island: every route renders that way (`qatjs compress` → dist/server/, served by `qatjs preview`)
  mode: { command: `node ../../packages/toolchain/bin/qatjs.js compress .${base} && node ../../packages/toolchain/bin/qatjs.js preview . --port ${port}`, port },
}
const s = servers[process.env.QAT_MODE ? 'mode' : (process.env.QAT_SERVER ?? 'build')]

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  // (QAT_BROWSER=firefox|webkit runs the suite in that engine, as Playwright ships it: D358)
  use: { baseURL: `http://localhost:${s.port}`, ...(process.env.QAT_BROWSER ? { browserName: process.env.QAT_BROWSER } : { channel: 'chrome' }), headless: true },
  // (serve.js, the build mode, reads PORT)
  webServer: { command: s.command, env: { ...process.env, PORT: String(port) }, url: `http://localhost:${s.port}${process.env.QAT_BASE ?? ''}`, reuseExistingServer: false, timeout: 60_000 },
})
