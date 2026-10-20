import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '../hidden',
  timeout: 20_000,
  expect: { timeout: 4_000 },
  workers: 1,
  retries: 0,
  use: { baseURL: process.env.BASE_URL, channel: 'chrome', headless: true },
})
