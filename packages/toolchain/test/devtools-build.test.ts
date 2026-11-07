// @qatjs/devtools in builds and browsers (Phase 8 §6.3, B2/B3), on a copy of examples/shop:
//   - dev-only code is stripped: a plain `qatjs compress` has nothing of devtools, the dev hooks or
//     the compiler's recording calls;
//   - `qatjs compress --report` is a recording build: report() works in production, with graph ids;
//   - `qatjs dev` records the action log; `qatjs replay bug.json --to-test` writes a Playwright test
//     that runs (against `qatjs dev`) and passes.
import { execFileSync } from 'node:child_process'
import { freePort } from '../../../scripts/test/free-port.mjs'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { validate } from '@qatjs/schemas'

const repo = join(import.meta.dirname, '../../..')
const bin = join(import.meta.dirname, '../bin/qatjs.js')
const out = join(import.meta.dirname, '.out/devtools')
const shop = join(out, 'shop')
const qat = (args: string[]) => execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 << 20 })
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))
/** `hot.w(hot.k(), await x)` (D210), under any name the minifier gives `hot` */
const AWAIT_HOOK = /\b([\w$]+)\.w\(\1\.k\(\),\s*await\b/
const js = (dist: string) => files(dist).filter((f) => f.endsWith('.js')).map((f) => readFileSync(f, 'utf8')).join('\n')

beforeAll(() => {
  rmSync(shop, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  cpSync(join(repo, 'examples/shop'), shop, { recursive: true, filter: (s) => !/[\\/](dist|test-results|playwright-report|\.out|e2e|node_modules|tests)$/.test(s) })
  // (its packages linked by their real paths: the copy sits elsewhere in the tree)
  const nm = join(repo, 'examples/shop/node_modules')
  mkdirSync(join(shop, 'node_modules/@qatjs'), { recursive: true })
  for (const name of readdirSync(nm)) {
    if (name.startsWith('.')) continue
    if (name.startsWith('@')) for (const sub of readdirSync(join(nm, name))) mkdirSync(join(shop, 'node_modules', name), { recursive: true }), symlinkSync(realpathSync(join(nm, name, sub)), join(shop, 'node_modules', name, sub), 'junction')
    else symlinkSync(realpathSync(join(nm, name)), join(shop, 'node_modules', name), 'junction')
  }
})
// (the links first, each unlinked: on Windows a recursive rm went into the junctions, into the
// packages' own read-only files — EPERM —, 14 D)
const unlinkLinks = (dir: string) => {
  if (!existsSync(dir)) return
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (lstatSync(p).isSymbolicLink()) unlinkSync(p)
    else if (e.startsWith('@')) unlinkLinks(p)
  }
}
// (and Node's own retry of a removal Windows refuses while a just-closed server or browser still
// holds a handle — EPERM, EBUSY: the cleanup's, not a test's, 14 D)
// On Windows the removal still met EPERM after its retries (runs 42406260689, 42408347174): a
// process the tests started keeps a handle. There the folder is left, and said — carried over to
// Part E, Windows named (find that handle); everywhere else a failed cleanup fails the file, D324.
afterAll(() => {
  if (process.env.QAT_KEEP_OUT) return
  unlinkLinks(join(shop, 'node_modules'))
  try {
    rmSync(out, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  } catch (e: any) {
    if (process.platform !== 'win32') throw e
    console.warn(`devtools-build: ${out} left (${e.code}): a handle is still held (carried over to Part E)`)
  }
})

describe('qatjs compress', () => {
  it('dev-only code is stripped: no devtools, no dev hooks, no recording calls in dist/', () => {
    qat(['compress', shop, '--out', join(out, 'dist'), '--no-cache'])
    const code = js(join(out, 'dist'))
    for (const s of ['__qat_dev_reg', '__qat_dev_load', '__qat_devtools', '__qat_restore', '@qatjs/devtools', '/@qatjs/hmr.js', '__qat_rec', 'hot.h(', 'hot.d(', 'hot.l(', 'hot.n(', 'hot.c(', 'hot.s(', '__qat_hot']) expect([s, code.includes(s)]).toEqual([s, false])
    // D214: none of the per-await instrumentation (D210: `hot.w(hot.k(), await x)`), by name or
    // minified (`e.w(e.k(),await x)`), and none of the devtools' hooks: the attribution (k, w), the
    // load hooks (lf, rl), the registry
    for (const s of ['hot.w(', 'hot.k(', 'hot.lf(', 'hot.rl(', '__qat_devtools_api', '__qat_devtools_agent']) expect([s, code.includes(s)]).toEqual([s, false])
    expect(AWAIT_HOOK.exec(code)?.[0] ?? null).toBeNull()
    // (and the shop's dev-only report() button, examples/shop/src/dev/report-button.js)
    for (const s of ['Download report()', 'mountReportButton', 'dev-report', 'report-button']) expect([s, code.includes(s)]).toEqual([s, false])
    expect(files(join(out, 'dist')).filter((f) => /report-button/.test(f))).toEqual([])
  }, 120_000)

  it('--report: a recording build — report() works in production, by graph id', async () => {
    const dist = join(out, 'dist-report')
    qat(['compress', shop, '--out', dist, '--no-cache', '--report'])
    const code = js(dist)
    expect(code).toContain('__qat_devtools')
    // (the per-await attribution is there, minified: the pattern the plain build is checked for)
    expect(code).toMatch(AWAIT_HOOK)
    expect(code).toContain('src/pages/products/detail.qx')
    // (the dev client is not in it: the recording calls go to @qatjs/devtools/hot)
    expect(code).not.toContain('/@qatjs/hmr.js')
    const { preview } = await import('../src/preview.js')
    const server: any = await preview({ root: shop, out: dist, port: 0, log: null as any })
    const browser = await chromium.launch({ channel: 'chrome' })
    try {
      const page = await browser.newPage()
      await page.goto(new URL('/products/1', server.url).href)
      await page.locator('.detail h1').waitFor()
      await page.locator('.qty').fill('2')
      await page.locator('button.add').click()
      await page.locator('a.cart-link', { hasText: 'Cart (2)' }).waitFor()
      const r = await page.evaluate(() => (globalThis as any).__qat_devtools.report())
      expect(validate(r)).toEqual([])
      expect(r.signals['src/stores/cart.js#cart.items']).toEqual([{ id: '1', name: 'Kettle', price: 40, qty: 2 }])
      expect(r.sequence.steps.map((s: any) => [s.event, s.target, s.handler])).toEqual([
        ['input', 'input.qty', 'src/pages/products/detail.qx#Detail.bind:value<input>'],
        ['click', 'button.add', 'src/pages/products/detail.qx#Detail.on:click<button>'],
      ])
      expect(r.userAgent).toMatch(/Chrome/)
    } finally {
      await browser.close()
      await server.close()
    }
  }, 120_000)
})

describe('qatjs dev and qatjs replay', () => {
  it('qatjs dev records; qatjs replay bug.json --to-test writes a Playwright test that runs and passes', async () => {
    const { dev } = await import('../src/dev.js')
    const s: any = await dev({ root: shop, port: 0, log: null })
    const browser = await chromium.launch({ channel: 'chrome' })
    let bug: any
    try {
      const page = await browser.newPage()
      await page.goto(new URL('/products/1', s.url).href)
      await page.locator('.detail h1').waitFor()
      await page.locator('.qty').fill('3')
      await page.locator('button.add').click()
      await page.locator('a.cart-link', { hasText: 'Cart (3)' }).waitFor()
      await page.getByRole('tab', { name: 'Reviews' }).click()
      await page.locator('.review-text').fill('Lovely')
      bug = await page.evaluate(() => (globalThis as any).__qat_devtools.report())
    } finally {
      await browser.close()
      await s.close()
    }
    expect(bug.sequence.steps[2].writes).toContainEqual({ signal: 'src/pages/products/detail.qx#Detail.tab', value: 'reviews', handler: 'src/pages/products/detail.qx#Detail.bind:value<Tabs>' })
    expect(bug.sequence.steps.map((x: any) => x.handler)).toEqual([
      'src/pages/products/detail.qx#Detail.bind:value<input>',
      'src/pages/products/detail.qx#Detail.on:click<button>',
      // (the tab's click; the page's tab is written by the parent's bind:value on <Tabs>)
      'src/components/tabs.qx#Tab.on:click<button>',
      'src/pages/products/detail.qx#Detail.bind:value<input>#2',
    ])
    writeFileSync(join(shop, 'bug.json'), JSON.stringify(bug))
    // (named so that the repository's Vitest never collects it: Playwright's, run below)
    qat(['replay', join(shop, 'bug.json'), shop, '--to-test', '--out', 'tests/replay/bug.pw.ts'])
    const spec = join(shop, 'tests/replay/bug.pw.ts')
    const code = readFileSync(spec, 'utf8')
    expect(code).toMatch(/^\/\/ REVIEW: generated by `qatjs replay bug.json --to-test`/)
    // it asserts the nodes the handlers' write sets reach (the graph), not the page
    expect(code).toContain('await expect(page.locator("a.cart-link")).toHaveText("Cart (3)")')
    expect(code).toContain('await expect(page.locator("input.qty")).toHaveValue("3")')
    expect(code).toContain('// src/layouts/shell.qx#Shell.<a>#3')
    expect(code).not.toContain('.detail h1')
    // and it runs and passes, against qatjs dev
    writeFileSync(
      join(shop, 'playwright.replay.config.js'),
      `export default { testDir: 'tests/replay', testMatch: '*.pw.ts', timeout: 30000, use: { baseURL: 'http://localhost:${freePort('devtools-replay')}', channel: 'chrome', headless: true }, webServer: { command: ${JSON.stringify(`node ${bin} dev . --port ${freePort('devtools-replay')}`)}, url: 'http://localhost:${freePort('devtools-replay')}', reuseExistingServer: false, timeout: 60000 } }\n`,
    )
    const cli = join(realpathSync(join(shop, 'node_modules/@playwright/test')), 'cli.js')
    const result = execFileSync(process.execPath, [cli, 'test', '-c', 'playwright.replay.config.js', '--reporter', 'line'], { cwd: shop, encoding: 'utf8', env: { ...process.env, CI: '1' } })
    expect(result).toMatch(/1 passed/)
    expect(existsSync(spec)).toBe(true)
  }, 240_000)

  it('the committed bug, bugs/cart-checkout.json: qatjs replay --to-test writes a Playwright test that passes', () => {
    qat(['replay', join(shop, 'bugs/cart-checkout.json'), shop, '--to-test', '--out', 'tests/replay/cart-checkout.pw.ts'])
    const code = readFileSync(join(shop, 'tests/replay/cart-checkout.pw.ts'), 'utf8')
    expect(code).toMatch(/^\/\/ REVIEW: generated by `qatjs replay cart-checkout.json --to-test`/)
    expect(code).toContain(`await page.locator("form.checkout").dispatchEvent('submit')`)
    // (the end of the recording: the order placed, the cart link back to 0)
    expect(code).toContain('await expect(page.locator("a.cart-link")).toHaveText("Cart (0)")')
    writeFileSync(
      join(shop, 'playwright.bug.config.js'),
      `export default { testDir: 'tests/replay', testMatch: 'cart-checkout.pw.ts', timeout: 30000, use: { baseURL: 'http://localhost:${freePort('devtools-replay-cart')}', channel: 'chrome', headless: true }, webServer: { command: ${JSON.stringify(`node ${bin} dev . --port ${freePort('devtools-replay-cart')}`)}, url: 'http://localhost:${freePort('devtools-replay-cart')}', reuseExistingServer: false, timeout: 60000 } }\n`,
    )
    const cli = join(realpathSync(join(shop, 'node_modules/@playwright/test')), 'cli.js')
    const result = execFileSync(process.execPath, [cli, 'test', '-c', 'playwright.bug.config.js', '--reporter', 'line'], { cwd: shop, encoding: 'utf8', env: { ...process.env, CI: '1' } })
    expect(result).toMatch(/1 passed/)
  }, 240_000)
})
