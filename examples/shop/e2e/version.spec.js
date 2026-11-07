// The live version transition on the shop (11b B2, D302), a live build (the copy imports
// @qatjs/core/version/live): the checkout open with what the customer
// typed, a deploy, and the page switched in place — or not, and why. Each scenario builds a copy of
// the shop with `qatjs compress`, serves it with `qatjs preview`, opens the checkout, changes the copy,
// builds it again into the same dist/ (the earlier build kept), and lets the page see the newer one.
//   (a) a validation changed → switched in place, what was typed intact, the newer rule in force
//   (b) the draft store gains `address: null` → migrated by itself, switched, intact
//   (c) a draft field renamed without `migrate` → QX-STORE-MIGRATION-NEEDED: the build stops
//   (d) the same with `version: 2` and its `migrate` → switched, intact
//   (e) the API contract changed → kept: the open session places its order, the next navigation
//       loads the newer build
// And server-rendered (12 A1, D310: QAT_MODE=server, the page resumed from the server's HTML):
//   (f) (a) again: switched in place, the resumed shell untouched, intact, the newer rule in force
//   (g) the resumed shell's markup changed → kept: the next navigation loads the newer build
import { expect, test } from '@playwright/test'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const shop = join(import.meta.dirname, '..')
const qat = join(shop, '../../packages/toolchain/bin/qatjs.js')
test.describe.configure({ mode: 'serial' })
// (it builds and serves copies of its own: one run is enough, whatever the suite's mode)
test.skip(!!process.env.QAT_MODE || !!process.env.QAT_SERVER || !!process.env.QAT_BASE, 'the live transition builds and serves its own copies')
test.setTimeout(120_000)

const root = join(tmpdir(), `qat-shop-version-${process.pid}`)
/** a copy of the shop, its packages linked one by one (its own build cache) */
function copy(name) {
  const to = join(root, name)
  rmSync(to, { recursive: true, force: true })
  mkdirSync(join(to, 'node_modules'), { recursive: true })
  for (const e of readdirSync(shop)) if (!['node_modules', 'dist', 'dist-pwa', 'test-results', '.out', 'playwright-report', 'e2e'].includes(e)) cpSync(join(shop, e), join(to, e), { recursive: true })
  for (const e of readdirSync(join(shop, 'node_modules'))) {
    if (e === '.qat') continue
    if (!e.startsWith('@')) symlinkSync(realpathSync(join(shop, 'node_modules', e)), join(to, 'node_modules', e), 'junction')
    else {
      mkdirSync(join(to, 'node_modules', e))
      for (const p of readdirSync(join(shop, 'node_modules', e))) symlinkSync(realpathSync(join(shop, 'node_modules', e, p)), join(to, 'node_modules', e, p), 'junction')
    }
  }
  // (a live build: the deploy opts in, and its draft is a versioned store — D302)
  writeFileSync(join(to, 'src/main.js'), "import '@qatjs/core/version/live'\n" + readFileSync(join(to, 'src/main.js'), 'utf8'))
  const store = join(to, 'src/stores/checkout.js')
  writeFileSync(store, readFileSync(store, 'utf8').replace("  persist: 'session',", "  version: 1,\n  persist: 'session',"))
  return to
}
/** the copies' routes' default mode: client, or server (f, g) */
let mode = {}
const run = (dir, ...args) => spawnSync(process.execPath, [qat, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, QAT_NO_OPEN: '1', ...mode } })
const build = (dir) => {
  const r = run(dir, 'compress', '.')
  expect(r.status, r.stderr).toBe(0)
  return JSON.parse(readFileSync(join(dir, 'dist/versions.json'), 'utf8')).current.id
}
const edit = (dir, file, from, to) => {
  const text = readFileSync(join(dir, file), 'utf8')
  expect(text, `${file} has ${from}`).toContain(from)
  writeFileSync(join(dir, file), text.replace(from, to))
}
/** `qatjs preview` of the copy's dist/: its URL, and how to stop it */
const serve = (dir, port = 0) =>
  new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [qat, 'preview', '.', '--port', String(port)], { cwd: dir, env: { ...process.env, QAT_NO_OPEN: '1' } })
    let out = ''
    p.stdout.on('data', (d) => {
      out += d
      const m = /on (http:\/\/\S+)/.exec(out)
      if (m) resolve({ url: m[1].replace(/\/$/, ''), stop: () => p.kill(), exited: new Promise((r) => p.on('exit', r)) })
    })
    p.on('exit', (code) => reject(new Error(`qatjs preview exited (${code}): ${out}`)))
  })
let server
test.afterEach(() => server?.stop())
/** a deploy of a server-rendered build: its server restarted on the same address, with the newer build */
async function redeploy(dir) {
  const port = Number(new URL(server.url).port)
  server.stop()
  await server.exited
  server = await serve(dir, port)
}
test.afterAll(() => rmSync(root, { recursive: true, force: true }))

/** the checkout, open, with what the customer typed; a mark on the page (gone if it reloads) */
async function checkout(page, url) {
  await page.goto(url + '/products/5')
  await page.locator('.add').click()
  await page.locator('.cart-link').click()
  await page.getByText('Checkout').click()
  await page.locator('input[name=email]').fill('ann@example.com')
  await page.locator('input[name=name]').fill('Ann')
  await page.locator('input[name=zip]').fill('12345')
  // (nothing focused: a quiet moment)
  await page.locator('h1').click()
  await page.evaluate(() => (globalThis.__mark = 1))
  await jitter(page)
}
/**
 * Phase 14 B: QAT_VERSION_JITTER=1 (with --repeat-each 50) puts a random wait — 0 to 1.5 s, seeded
 * by the repetition — before the deploy and between the build and the page seeing it
 */
let jitterSeed = 1
const jitter = (page) => (process.env.QAT_VERSION_JITTER ? page.waitForTimeout(((jitterSeed = (jitterSeed * 16807) % 2147483647) % 1500)) : Promise.resolve())
test.beforeEach(({}, info) => void (jitterSeed = 1 + info.repeatEachIndex * 7919))
/** the tab comes back: @qatjs/core/version reads versions.json */
const back = async (page) => (await jitter(page), page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))))
const status = (page) => page.evaluate(() => globalThis.__qat?.explain?.('version'))
const typed = async (page) => [await page.locator('input[name=email]').inputValue(), await page.locator('input[name=name]').inputValue(), await page.locator('input[name=zip]').inputValue()]

test('(a) a validation changed: switched in place; what was typed stays, the newer rule holds', async ({ page }) => {
  const dir = copy('a')
  const first = build(dir)
  server = await serve(dir)
  await checkout(page, server.url)
  edit(dir, 'src/pages/checkout.qx', "'A ZIP code is 5 digits'", "'A ZIP code: five digits'")
  const second = build(dir)
  await back(page)
  await expect.poll(async () => JSON.stringify(await status(page)), { timeout: 15_000 }).toContain('switched')
  expect(await status(page)).toMatchObject({ running: second, reason: null })
  expect(first).not.toBe(second)
  expect([await page.evaluate(() => globalThis.__mark), await typed(page)]).toEqual([1, ['ann@example.com', 'Ann', '12345']])
  // (the newer build's rule: its message, at a submit tried)
  await page.locator('input[name=zip]').fill('123')
  await page.getByText('Place order').click()
  await expect(page.locator('.ui-field:has(input[name=zip]) .ui-field-error')).toHaveText('A ZIP code: five digits')
  await expect(page).toHaveURL(/\/checkout$/)
})

test('(b) the draft gains a field: migrated by itself, switched; intact', async ({ page }) => {
  const dir = copy('b')
  build(dir)
  server = await serve(dir)
  await checkout(page, server.url)
  edit(dir, 'src/stores/checkout.js', "state: { email: '', fullName: '', zip: '' },", "state: { email: '', fullName: '', zip: '', address: null },")
  edit(dir, 'src/pages/checkout.qx', "<h1>{t('checkout.heading')}</h1>", "<h1>{t('checkout.heading')}</h1>\n      <p class=\"address\">{draft.address ?? 'no address yet'}</p>")
  build(dir)
  await back(page)
  await expect.poll(async () => (await status(page))?.state, { timeout: 15_000 }).toBe('switched')
  await expect(page.locator('.address')).toHaveText('no address yet')
  expect([await page.evaluate(() => globalThis.__mark), await typed(page)]).toEqual([1, ['ann@example.com', 'Ann', '12345']])
})

test('(c) a draft field renamed without migrate: the build stops, the page runs on', async ({ page }) => {
  const dir = copy('c')
  const first = build(dir)
  server = await serve(dir)
  await checkout(page, server.url)
  edit(dir, 'src/stores/checkout.js', "state: { email: '', fullName: '', zip: '' },", "state: { email: '', fullName: '', postcode: '' },")
  edit(dir, 'src/stores/checkout.js', 's.email = s.fullName = s.zip = ', 's.email = s.fullName = s.postcode = ')
  edit(dir, 'src/pages/checkout.qx', 'zip: draft().zip', 'zip: draft().postcode')
  edit(dir, 'src/pages/checkout.qx', '(draft.zip = f.values.zip)', '(draft.postcode = f.values.zip)')
  const r = run(dir, 'compress', '.')
  expect(r.status).not.toBe(0)
  expect(r.stderr + r.stdout).toMatch(/QX-STORE-MIGRATION-NEEDED[\s\S]*src\/stores\/checkout\.js#draft[\s\S]*`zip` removed and `postcode` added/)
  expect(JSON.parse(readFileSync(join(dir, 'dist/versions.json'), 'utf8')).current.id).toBe(first)
  await back(page)
  await page.waitForTimeout(500)
  expect((await status(page))?.state).toBe('running')
  expect(await typed(page)).toEqual(['ann@example.com', 'Ann', '12345'])
})

test('(d) the same rename with version 2 and its migrate: switched; intact', async ({ page }) => {
  const dir = copy('d')
  build(dir)
  server = await serve(dir)
  await checkout(page, server.url)
  edit(dir, 'src/stores/checkout.js', "state: { email: '', fullName: '', zip: '' },", "state: { email: '', fullName: '', postcode: '' },")
  edit(dir, 'src/stores/checkout.js', 's.email = s.fullName = s.zip = ', 's.email = s.fullName = s.postcode = ')
  edit(dir, 'src/stores/checkout.js', 'version: 1,', 'version: 2,\n  migrate: { 2: (s) => ({ ...s, postcode: s.zip }) },')
  edit(dir, 'src/pages/checkout.qx', 'zip: draft().zip', 'zip: draft().postcode')
  edit(dir, 'src/pages/checkout.qx', '(draft.zip = f.values.zip)', '(draft.postcode = f.values.zip)')
  build(dir)
  await back(page)
  await expect.poll(async () => JSON.stringify(await status(page)), { timeout: 15_000 }).toContain('"switched"')
  expect([await page.evaluate(() => globalThis.__mark), await typed(page)]).toEqual([1, ['ann@example.com', 'Ann', '12345']])
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('qat:checkout')))).toEqual({ email: 'ann@example.com', fullName: 'Ann', postcode: '12345' })
})

test('(e) the API contract changed: kept — the order is placed, the next navigation loads the newer build', async ({ page }) => {
  const dir = copy('e')
  const first = build(dir)
  server = await serve(dir)
  await checkout(page, server.url)
  const api = JSON.parse(readFileSync(join(dir, 'openapi.json'), 'utf8'))
  api.components.schemas.OrderRequest.properties.note = { type: 'string', maxLength: 200 }
  writeFileSync(join(dir, 'openapi.json'), JSON.stringify(api, null, 2) + '\n')
  expect(run(dir, 'api').status).toBe(0)
  const second = build(dir)
  await back(page)
  await expect.poll(async () => (await status(page))?.state, { timeout: 15_000 }).toBe('kept')
  expect((await status(page)).reason).toBe('the api operation orders.create changed')
  expect([await page.evaluate(() => globalThis.__mark), await typed(page), await page.locator('meta[name=qat-version]').getAttribute('content')]).toEqual([1, ['ann@example.com', 'Ann', '12345'], first])
  // (the open session finishes on its build; the navigation after the order is a full one)
  await page.getByText('Place order').click()
  await expect(page).toHaveURL(/\/done$/)
  await expect(page.locator('.order')).toContainText('ann@example.com')
  expect([await page.evaluate(() => globalThis.__mark), await page.locator('meta[name=qat-version]').getAttribute('content')]).toEqual([undefined, second])
})

test.describe('server-rendered', () => {
  test.beforeAll(() => (mode = { QAT_MODE: 'server' }))
  test.afterAll(() => (mode = {}))

  test('(f) a validation changed on a resumed page: switched in place; the resumed shell untouched; intact; the newer rule holds', async ({ page }) => {
    const dir = copy('f')
    const first = build(dir)
    expect(JSON.parse(readFileSync(join(dir, 'dist/versions.json'), 'utf8')).current.markup['src/layouts/shell.qx']).toMatch(/^[0-9a-f]{12}$/)
    server = await serve(dir)
    expect(await (await page.request.get(server.url + '/products/5')).text()).toContain('id="qat-state"')
    await checkout(page, server.url)
    // (the shell, claimed from the server's HTML: the same node after the switch)
    await page.evaluate(() => (globalThis.__brand = document.querySelector('.brand')))
    edit(dir, 'src/pages/checkout.qx', "'A ZIP code is 5 digits'", "'A ZIP code: five digits'")
    const second = build(dir)
    await redeploy(dir)
    await back(page)
    await expect.poll(async () => JSON.stringify(await status(page)), { timeout: 15_000 }).toContain('switched')
    expect(await status(page)).toMatchObject({ running: second, reason: null })
    expect(first).not.toBe(second)
    expect([await page.evaluate(() => globalThis.__mark), await page.evaluate(() => globalThis.__brand === document.querySelector('.brand')), await typed(page)]).toEqual([1, true, ['ann@example.com', 'Ann', '12345']])
    await page.locator('input[name=zip]').fill('123')
    await page.getByText('Place order').click()
    await expect(page.locator('.ui-field:has(input[name=zip]) .ui-field-error')).toHaveText('A ZIP code: five digits')
    await expect(page).toHaveURL(/\/checkout$/)
    // (the resumed shell still runs: the cart link follows the store)
    await expect(page.locator('.cart-link')).toContainText('1')
  })

  test('(g) the resumed shell’s markup changed: kept, with the reason; the next navigation loads the newer build', async ({ page }) => {
    const dir = copy('g')
    const first = build(dir)
    server = await serve(dir)
    await checkout(page, server.url)
    edit(dir, 'src/layouts/shell.qx', '<a class="brand" href={to.home()} i18n-ignore>Qat Shop</a>', '<a class="brand" href={to.home()} i18n-ignore>Qat Shop ·</a>')
    const second = build(dir)
    await redeploy(dir)
    await back(page)
    await expect.poll(async () => (await status(page))?.state, { timeout: 15_000 }).toBe('kept')
    expect((await status(page)).reason).toBe('src/layouts/shell.qx: its markup changed')
    expect([await page.evaluate(() => globalThis.__mark), await typed(page), await page.locator('meta[name=qat-version]').getAttribute('content')]).toEqual([1, ['ann@example.com', 'Ann', '12345'], first])
    await page.locator('.brand').click()
    await expect(page.locator('.brand')).toHaveText('Qat Shop ·')
    expect([await page.evaluate(() => globalThis.__mark), await page.locator('meta[name=qat-version]').getAttribute('content')]).toEqual([undefined, second])
  })
})
