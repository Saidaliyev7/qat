// What the measurements share: the list of implementations, a server for one, Chrome, the median.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

export const here = join(import.meta.dirname, '..')
export const apps = JSON.parse(readFileSync(join(here, 'apps.json'), 'utf8'))
export const names = (process.env.APPS ? process.env.APPS.split(',') : Object.keys(apps)).filter((n) => apps[n])
export const dist = (name) => join(here, 'apps', name, apps[name].dist)

/** the shared server over an implementation's built files */
export async function serve(name, port = 4200 + Object.keys(apps).indexOf(name)) {
  const child = spawn(process.execPath, [join(here, 'shared/serve.mjs'), dist(name), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((ok, no) => {
    child.stdout.once('data', ok)
    child.once('exit', () => no(new Error('the server did not start')))
  })
  return { url: `http://localhost:${port}`, close: () => new Promise((r) => (child.once('exit', r), child.kill())) }
}

export const chrome = () => chromium.launch({ channel: 'chrome', headless: true })
export const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
export const stats = (xs, digits = 1) => ({ median: +median(xs).toFixed(digits), min: +Math.min(...xs).toFixed(digits), max: +Math.max(...xs).toFixed(digits), runs: xs.length })
/** Lighthouse's "slow 4G": 1.6 Mbit/s down, 750 kbit/s up, 150 ms round trip */
export const SLOW_4G = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }
