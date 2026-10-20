import { defineConfig } from '@playwright/test'

// QAT_SERVER=dev runs the suite against `qat dev`, =preview against dist/ via `qat preview`;
// QAT_MODE=server|static|island against the server-rendered build (the routes' default mode);
// the default serves the esbuild build (build.js) with serve.js.
const servers = {
  dev: { command: 'node ../../packages/toolchain/bin/qat.js dev . --port 4174', port: 4174 },
  preview: { command: 'node ../../packages/toolchain/bin/qat.js compress . && node ../../packages/toolchain/bin/qat.js preview . --port 4175', port: 4175 },
  build: { command: 'node serve.js', port: 4173 },
  // QAT_MODE=server|static|island: every route renders that way (`qat compress` → dist/server/, served by `qat preview`)
  mode: { command: 'node ../../packages/toolchain/bin/qat.js compress . && node ../../packages/toolchain/bin/qat.js preview . --port 4176', port: 4176 },
}
const s = servers[process.env.QAT_MODE ? 'mode' : (process.env.QAT_SERVER ?? 'build')]

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  use: { baseURL: `http://localhost:${s.port}`, channel: 'chrome', headless: true },
  webServer: { command: s.command, url: `http://localhost:${s.port}`, reuseExistingServer: false, timeout: 60_000 },
})
