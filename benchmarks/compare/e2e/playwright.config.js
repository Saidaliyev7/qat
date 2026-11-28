// One suite for every implementation: APP=<name> picks it (its built files are listed in apps.json).
import { defineConfig } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const app = process.env.APP ?? 'qat'
const apps = JSON.parse(readFileSync(join(import.meta.dirname, '../apps.json'), 'utf8'))
const port = 4100 + Object.keys(apps).indexOf(app)
export default defineConfig({
  testDir: '.',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', headless: true },
  webServer: { command: `node ../shared/serve.mjs ../apps/${app}/${apps[app].dist} ${port}`, url: `http://localhost:${port}/api/items/1`, reuseExistingServer: false, timeout: 30_000 },
})
