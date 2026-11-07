// Exact per-route sets on the scale app (Phase 7b, additions §6.2.1), against the network: each
// sampled route, opened directly in Chrome, loads exactly the chunks app/dist/report.json lists for
// it, and every one of them is preloaded; a navigation adds only the next route's chunks. The
// router's viewport prefetch (other routes' sets, on purpose) is turned off.
//   node route-sets.mjs [--every 50]     (after `qatjs compress app`)
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const here = import.meta.dirname
const app = join(here, 'app')
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
const every = Number(process.argv.includes('--every') ? process.argv[process.argv.indexOf('--every') + 1] : 50)
const report = JSON.parse(readFileSync(join(app, 'dist/report.json'), 'utf8'))
const files = new Map(report.chunks.map((c) => [c.name, '/' + c.file]))
const setOf = (path) => new Set(report.routes.find((r) => r.path === path).chunks.map((c) => files.get(c)))

const port = 4290
const server = spawn(process.execPath, [qat, 'preview', app, '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] })
await new Promise((r) => server.stdout.once('data', r))
const browser = await chromium.launch({ channel: 'chrome' })
const paths = ['/', ...report.routes.map((r) => r.path).filter((p) => /^\/p\d+$/.test(p) && (Number(p.slice(2)) % every === 0 || p === '/p1' || p === '/p999'))]
const problems = []
const open = async () => {
  const page = await browser.newPage()
  await page.addInitScript(() => delete window.IntersectionObserver)
  const requested = []
  page.on('request', (req) => {
    const u = new URL(req.url())
    if (u.pathname.startsWith('/assets/') && u.pathname.endsWith('.js')) requested.push(u.pathname)
  })
  return { page, requested }
}
const preloaded = (page) => page.evaluate(() => [...document.querySelectorAll('link[rel=modulepreload], script[type=module][src]')].map((l) => new URL(l.href ?? l.src).pathname))
const check = (label, set, got, pre, already = new Set()) => {
  for (const f of got) if (!set.has(f)) problems.push(`${label}: ${f} loaded, not in the set`)
  for (const f of new Set(got.filter((x, i) => got.indexOf(x) !== i))) problems.push(`${label}: ${f} requested twice`)
  for (const f of set) if (!already.has(f) && !got.includes(f)) problems.push(`${label}: ${f} in the set, never loaded`)
  for (const f of set) if (!pre.has(f)) problems.push(`${label}: ${f} not preloaded`)
}
let chunks = 0
for (const path of paths) {
  const { page, requested } = await open()
  const n = path === '/' ? 0 : Number(path.slice(2))
  await page.goto(`http://localhost:${port}${path}`)
  await page.locator('h1', { hasText: `Page ${n}` }).waitFor()
  await page.waitForLoadState('networkidle')
  const set = setOf(path)
  chunks += set.size
  check(path, set, requested, new Set(await preloaded(page)))
  await page.close()
}
// a navigation: / → /p500 through the layout's link
{
  const { page, requested } = await open()
  await page.goto(`http://localhost:${port}/`)
  await page.locator('h1', { hasText: 'Page 0' }).waitFor()
  await page.waitForLoadState('networkidle')
  requested.length = 0
  await page.click('a[href="/p500"]')
  await page.locator('h1', { hasText: 'Page 500' }).waitFor()
  await page.waitForLoadState('networkidle')
  check('/ → /p500', setOf('/p500'), requested, new Set(await preloaded(page)), setOf('/'))
  await page.close()
}
await browser.close()
server.kill()
console.log(`${paths.length} routes opened directly (${chunks} chunks in their sets) and one navigation: ${problems.length ? problems.length + ' problems' : 'every request in the route set, every chunk of the set loaded and preloaded'}`)
for (const p of problems.slice(0, 30)) console.log('  ' + p)
process.exitCode = problems.length ? 1 : 0
