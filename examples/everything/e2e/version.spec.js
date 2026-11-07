// Phase 14 C: a deploy mid-session, on the whole app (a live build: src/main.js imports
// @qatjs/core/version/live). A copy of the app is built with `qatjs compress` against the remotes this suite
// serves, opened, its state changed; the copy is changed and built again into the same dist/, and
// the open page sees the newer build when its tab comes back.
//   (a) a handler changed → switched in place: the revenue the user changed stays, the newer
//       handler runs at the next click
//   (b) server-rendered (QAT_MODE=server|island): the shell's markup changed → kept, with the
//       reason; the next navigation loads the newer build
import { expect, test } from '@playwright/test'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { port } from './ports.js'

const here = join(import.meta.dirname, '..')
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const root = join(tmpdir(), `qat-everything-version-${process.pid}`)
const REMOTES = { payments: 'PAYMENTS', 'ng-orders': 'NG_ORDERS', 'vue-widgets': 'VUE_WIDGETS' }
// (the remotes as e2e/serve.mjs serves them, and the notes' origin)
const env = { ...process.env, QAT_NO_OPEN: '1', QAT_PUBLIC_NOTES_URL: `http://localhost:${port.notes}/`, ...Object.fromEntries(Object.entries(REMOTES).map(([app, key]) => [`QAT_TEST_PORT_FED_${key}`, String(port[app])])) }

/** a copy of the app, its packages linked one by one (its own build cache) */
function copy(name) {
  const to = join(root, name)
  rmSync(to, { recursive: true, force: true })
  mkdirSync(join(to, 'node_modules'), { recursive: true })
  for (const e of readdirSync(here)) if (!['node_modules', 'dist', 'test-results', 'playwright-report', 'e2e', '.qat'].includes(e)) cpSync(join(here, e), join(to, e), { recursive: true })
  for (const e of readdirSync(join(here, 'node_modules'))) {
    if (e === '.qat' || e === '.bin') continue
    if (!e.startsWith('@')) symlinkSync(realpathSync(join(here, 'node_modules', e)), join(to, 'node_modules', e), 'junction')
    else {
      mkdirSync(join(to, 'node_modules', e))
      for (const p of readdirSync(join(here, 'node_modules', e))) symlinkSync(realpathSync(join(here, 'node_modules', e, p)), join(to, 'node_modules', e, p), 'junction')
    }
  }
  return to
}
const build = (dir) => {
  const r = spawnSync(process.execPath, [qat, 'compress', '.'], { cwd: dir, encoding: 'utf8', env })
  expect(r.status, r.stderr).toBe(0)
  return JSON.parse(readFileSync(join(dir, 'dist/versions.json'), 'utf8')).current.id
}
const edit = (dir, file, from, to) => {
  const text = readFileSync(join(dir, file), 'utf8')
  expect(text, `${file} has ${from}`).toContain(from)
  writeFileSync(join(dir, file), text.replace(from, to))
}
/** `qatjs preview` of the copy's dist/: its URL, and how to stop it */
const serve = (dir, at = 0) =>
  new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [qat, 'preview', '.', '--port', String(at)], { cwd: dir, env })
    let out = ''
    const seen = (d) => {
      out += d
      const m = /on (http:\/\/\S+)/.exec(out)
      if (m) resolve({ url: m[1].replace(/\/$/, ''), stop: () => p.kill(), exited: new Promise((r) => p.on('exit', r)) })
    }
    p.stdout.on('data', seen)
    p.stderr.on('data', seen)
    p.on('exit', (code) => reject(new Error(`qatjs preview exited (${code}): ${out}`)))
  })
let server
test.afterEach(() => server?.stop())
test.afterAll(() => rmSync(root, { recursive: true, force: true }))
/** a deploy of a server-rendered build: its server restarted on the same address, with the newer build */
async function redeploy(dir) {
  const at = Number(new URL(server.url).port)
  server.stop()
  await server.exited
  server = await serve(dir, at)
}

/** the tab comes back: @qatjs/core/version reads versions.json */
const back = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
const status = (page) => page.evaluate(() => globalThis.__qat?.explain?.('version'))
const revenue = async (page) => Number((await page.locator('.revenue b').textContent()).replace(/[^\d.-]/g, ''))

test('(a) a handler changed: switched in place; the revenue changed stays, the newer handler runs', async ({ page }) => {
  const dir = copy('a')
  const first = build(dir)
  server = await serve(dir)
  await page.goto(server.url + '/')
  const r0 = await revenue(page)
  await page.locator('.discount').click()
  await expect.poll(() => revenue(page)).toBeLessThan(r0)
  const r1 = await revenue(page)
  await page.evaluate(() => (globalThis.__mark = 1))
  // (the deploy: the discount takes 2 now)
  edit(dir, 'src/pages/dashboard.qx', 'lines[0].price - 1)', 'lines[0].price - 2)')
  const second = build(dir)
  expect(second).not.toBe(first)
  await back(page)
  await expect.poll(async () => (await status(page))?.state, { timeout: 15_000 }).toBe('switched')
  expect(await status(page)).toMatchObject({ running: second, reason: null })
  // (the same page, its state intact)
  expect([await page.evaluate(() => globalThis.__mark), await revenue(page)]).toEqual([1, r1])
  await page.locator('.discount').click()
  await expect.poll(() => revenue(page)).toBe(r1 - 2 * (r0 - r1))
})

test('(b) server-rendered, the shell’s markup changed: kept, with the reason; the next navigation loads it', async ({ page }) => {
  test.skip(!['server', 'island'].includes(process.env.QAT_MODE ?? ''), 'a resumed page: QAT_MODE=server or island')
  const dir = copy('b')
  const first = build(dir)
  server = await serve(dir)
  await page.goto(server.url + '/')
  await page.evaluate(() => (globalThis.__mark = 1))
  // (the shell's own markup: what the server rendered this page with, and its next pages need)
  edit(dir, 'src/layouts/shell.qx', '<main class="page"><qat-outlet /></main>', '<main class="page" data-deploy="2"><qat-outlet /></main>')
  const second = build(dir)
  await redeploy(dir)
  await back(page)
  await expect.poll(async () => (await status(page))?.state, { timeout: 15_000 }).toBe('kept')
  expect((await status(page)).reason).toBe('src/layouts/shell.qx: its markup changed')
  expect([await page.evaluate(() => globalThis.__mark), await page.locator('main[data-deploy]').count(), await page.locator('meta[name=qat-version]').getAttribute('content')]).toEqual([1, 0, first])
  // (a navigation that loads a document: the newer build's)
  await page.goto(server.url + '/orders')
  await expect(page.locator('main.page[data-deploy="2"]')).toHaveCount(1)
  expect([await page.evaluate(() => globalThis.__mark), await page.locator('meta[name=qat-version]').getAttribute('content')]).toEqual([undefined, second])
})
