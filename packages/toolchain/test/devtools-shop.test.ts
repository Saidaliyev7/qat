// @vitest-environment happy-dom
// @qatjs/devtools on examples/shop (Phase 8 §6.3, B2/B3), as a recording build in happy-dom: a
// snapshot restored into a fresh copy of the app gives back every kind of state — the global cart
// store, the catalog's scoped store, component state, kept pages, the load cache, the router, form
// values and <Head> — and `qatjs repro` turns a recorded session into a Vitest test that passes.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bundleRecording } from '../src/repro.js'
import { reproCommand } from '../src/replay.js'

const repo = join(import.meta.dirname, '../../..')
const shop = join(repo, 'examples/shop')
const G = globalThis as any
let bundle = ''
let boots = 0

/** the listeners each app instance adds to window and document, removed before the next one boots */
const added: [EventTarget, string, any, any][] = []
for (const t of [window, document] as EventTarget[]) {
  const add = t.addEventListener.bind(t)
  t.addEventListener = (type: string, fn: any, o?: any) => (added.push([t, type, fn, o]), add(type, fn, o))
}

const wait = async (ok: () => unknown, ms = 5000) => {
  for (const end = Date.now() + ms; !ok(); ) {
    if (Date.now() > end) throw new Error('timed out: ' + ok.toString())
    await new Promise((r) => setTimeout(r, 10))
  }
}
const text = (sel: string) => document.querySelector(sel)?.textContent ?? null
const type = (sel: string, value: string) => {
  const el = document.querySelector(sel) as HTMLInputElement
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
const click = (sel: string) => (document.querySelector(sel) as HTMLElement).click()

/** a fresh copy of the shop at `url` (the previous one's listeners, DOM and storage gone), optionally restored to `start` */
async function boot(url: string, start?: unknown) {
  for (const [t, ty, fn, o] of added.splice(0)) t.removeEventListener(ty, fn, o)
  localStorage.clear()
  sessionStorage.clear()
  document.head.innerHTML = '<title>Qat Shop</title><meta name="description" content="A small shop built with Qat">'
  document.body.innerHTML = '<div id="app"></div>'
  history.replaceState(null, '', url)
  delete G.__qat_devtools
  delete G.__qat_dev_reg
  delete G.__qat_i18n
  if (start) G.__qat_restore = start
  else delete G.__qat_restore
  // (a new module URL: a new copy of the app and its runtime)
  await import(/* @vite-ignore */ pathToFileURL(bundle).href + '?boot=' + ++boots)
  const dt = G.__qat_devtools
  await dt.ready
  return dt
}
const navigate = async (dt: any, url: string, ready: () => unknown) => {
  await dt.navigate(url)
  await wait(ready)
}

/** the parts of a snapshot that must survive restore: instances compared without their creation URL */
const state = (s: any) => ({
  signals: s.signals,
  instances: s.instances.map((i: any) => JSON.stringify([i.component, i.signals ?? {}, i.forms ?? {}])).sort(),
  loads: s.loads.map((l: any) => [l.key, l.data]).sort(),
  router: { url: s.router.url, path: s.router.path, params: s.router.params },
  head: s.head,
})

beforeAll(async () => {
  bundle = await bundleRecording(shop)
}, 60_000)
afterAll(() => {
  for (const [t, ty, fn, o] of added.splice(0)) t.removeEventListener(ty, fn, o)
  rmSync(bundle, { force: true })
})

describe('snapshot → restore on examples/shop', () => {
  it('the catalog: the cart store, the scoped view store, component state, kept pages, the load cache, the router, <Head>', async () => {
    let dt = await boot('/products')
    await wait(() => text('button.toggle') === 'grid')
    click('button.toggle')
    await wait(() => text('button.toggle') === 'list')
    await navigate(dt, '/products/2', () => text('.detail h1') === 'Teapot')
    type('input.qty', '5')
    await navigate(dt, '/products/1', () => text('.detail h1') === 'Kettle')
    await wait(() => document.querySelector('.reviews li'))
    type('input.qty', '3')
    click('button.add')
    await wait(() => text('a.cart-link') === 'Cart (3)')
    const s1 = dt.snapshot()
    // every kind is in it, by graph id
    expect(s1.signals['src/stores/cart.js#cart.items']).toEqual([{ id: '1', name: 'Kettle', price: 40, qty: 3 }])
    const of = (s: any, c: string) => s.instances.filter((i: any) => i.component === c)
    expect(of(s1, 'src/layouts/catalog.qx#Catalog')[0].signals).toEqual({ 'src/stores/view.js#viewStore.mode': 'list' })
    expect(of(s1, 'src/pages/products/detail.qx#Detail').map((i: any) => [i.at, i.signals['src/pages/products/detail.qx#Detail.qty']])).toEqual([
      ['/products/2', 5],
      ['/products/1', 3],
    ])
    expect(s1.router).toMatchObject({ url: '/products/1', path: '/products/:id', params: { id: '1' } })
    expect(s1.router.keep).toContain('/products/2')
    expect(s1.loads.find((l: any) => l.key === '["reviews","1"]')).toMatchObject({ data: [{ text: 'Fast and quiet.' }], ids: ['src/pages/products/detail.qx#Detail.reviews'] })
    expect(s1.head).toMatchObject({ title: 'Kettle · Qat Shop' })

    // a fresh app, restored: the same state, the kept page back with its own
    dt = await boot('/products/1', s1)
    expect(text('.detail h1')).toBe('Kettle')
    expect(text('a.cart-link')).toBe('Cart (3)')
    expect((document.querySelector('input.qty') as HTMLInputElement).value).toBe('3')
    const s2 = dt.snapshot()
    expect(state(s2)).toEqual(state(s1))
    expect(s2.router.keep).toContain('/products/2')
    await navigate(dt, '/products/2', () => text('.detail h1') === 'Teapot')
    expect((document.querySelector('input.qty') as HTMLInputElement).value).toBe('5')
    await navigate(dt, '/products', () => text('button.toggle'))
    expect(text('button.toggle')).toBe('list')
  }, 30_000)

  it('the checkout: form values (and the cart its guard needs)', async () => {
    let dt = await boot('/products/1')
    await wait(() => text('.detail h1') === 'Kettle')
    click('button.add')
    await navigate(dt, '/checkout', () => document.querySelector('form.checkout'))
    type('input[name="email"]', 'ada@example.com')
    type('input[name="name"]', 'Ada')
    const s1 = dt.snapshot()
    expect(s1.instances.find((i: any) => i.component === 'src/pages/checkout.qx#Checkout').forms).toEqual({ 'src/pages/checkout.qx#Checkout.f': { email: 'ada@example.com', name: 'Ada', zip: '' } })
    expect(s1.head.title).toBe('Checkout · Qat Shop')

    dt = await boot('/checkout', s1)
    await wait(() => document.querySelector('form.checkout'))
    expect((document.querySelector('input[name="email"]') as HTMLInputElement).value).toBe('ada@example.com')
    expect((document.querySelector('input[name="name"]') as HTMLInputElement).value).toBe('Ada')
    expect(state(dt.snapshot())).toEqual(state(s1))
  }, 30_000)

  it('the replay of a bug on /products/:id restores the page data without a request (route loads and loads by graph id)', async () => {
    delete G.__api
    // (the stock count's first read, as the shop's live hub answers it: 12 B2)
    const real = G.fetch
    G.fetch = (u: unknown, ...a: unknown[]) => (String(u).startsWith('/__qat/live?k=') ? Promise.resolve(new Response('12')) : real(u, ...a))
    let dt = await boot('/products/1')
    await wait(() => text('.stock') === '12 in stock')
    G.fetch = real
    await wait(() => text('.detail h1') === 'Kettle' && text('.category') === 'Kitchen')
    await wait(() => document.querySelector('.reviews li'))
    expect(G.__api.calls).toEqual(expect.arrayContaining(['product 1', 'categories']))
    type('input.qty', '2')
    click('button.add')
    await wait(() => text('a.cart-link') === 'Cart (2)')
    const bug = dt.report()
    // the start state holds the route loads, by route id and params
    const start = bug.sequence.start
    expect(start.routeLoads.map((l: any) => [l.id, l.params])).toEqual(
      expect.arrayContaining([
        ['src/routes.js#/products/:id', { id: '1' }],
        ['src/routes.js#layout:/products', { id: '1' }],
      ]),
    )
    expect(start.routeLoads.find((l: any) => l.id === 'src/routes.js#/products/:id').data).toMatchObject({ product: { name: 'Kettle' }, category: { name: 'Kitchen' } })

    // the replay: a fresh app in the bug's start state, then its steps — no request for the page's data
    delete G.__api
    const fetched: unknown[] = []
    const fetch0 = G.fetch
    // (an API call: the message catalogs, data: URLs in this build, are the app's own files)
    G.fetch = (...a: unknown[]) => (String(a[0]).startsWith('data:') || fetched.push(a[0]), fetch0(...a))
    try {
      dt = await boot('/products/1', start)
      expect(text('.detail h1')).toBe('Kettle')
      expect(text('.category')).toBe('Kitchen')
      await wait(() => document.querySelector('.reviews li'))
      const r = await dt.replay(bug.sequence, { noRestore: true, timing: 'fast' })
      expect(r).toEqual({ done: 2 })
      expect(text('a.cart-link')).toBe('Cart (2)')
      expect(G.__api?.calls ?? []).toEqual([])
      expect(fetched).toEqual([])
    } finally {
      G.fetch = fetch0
    }
  }, 30_000)

  it('the checkout: what the submit handler writes after `await api.order(…)` is logged under the submit', async () => {
    const dt = await boot('/products/1')
    await wait(() => text('.detail h1') === 'Kettle')
    click('button.add')
    await navigate(dt, '/checkout', () => document.querySelector('form.checkout'))
    type('input[name="email"]', 'ada@example.com')
    type('input[name="name"]', 'Ada')
    type('input[name="zip"]', '12345')
    ;(document.querySelector('form.checkout') as HTMLFormElement).requestSubmit()
    await wait(() => location.pathname === '/done')
    const submit = dt.actions().find((e: any) => e.from === 'submit')
    const cleared = dt.actions().filter((e: any) => e.signal === 'src/stores/cart.js#cart.items').at(-1)
    expect(cleared).toMatchObject({ value: [], from: 'submit', target: 'form.checkout', seq: submit.seq, async: true })
    // (and the navigation it awaited, under the same submit)
    expect(dt.actions().find((e: any) => e.signal === 'router' && e.value === '/done')).toMatchObject({ seq: submit.seq, cause: 'submit' })
    const step = dt.report().sequence.steps.find((s: any) => s.event === 'submit')
    expect(step.writes).toContainEqual(expect.objectContaining({ signal: 'src/stores/cart.js#cart.items', value: [], async: true }))
  }, 30_000)

  it('a patch edits the running app through restore', async () => {
    const dt = await boot('/products/1')
    await wait(() => text('.detail h1') === 'Kettle')
    const p = dt.patch('src/stores/cart.js#cart.items', [{ id: '9', name: 'Lamp', price: 60, qty: 2 }])
    expect(p.patch).toBe(true)
    expect(text('a.cart-link')).toBe('Cart (0)')
    await dt.restore(p)
    expect(text('a.cart-link')).toBe('Cart (2)')
    await dt.restore(dt.patch('src/pages/products/detail.qx#Detail.qty', 7))
    expect((document.querySelector('input.qty') as HTMLInputElement).value).toBe('7')
  }, 30_000)
})

/** the committed bug: a real report() from `qatjs dev`, recorded by examples/shop/bugs/record.mjs (docs/debug.md) */
const bugFile = join(shop, 'bugs/cart-checkout.json')
const recorded = () => JSON.parse(readFileSync(bugFile, 'utf8'))

describe('examples/shop/bugs/cart-checkout.json', () => {
  it('is a report: snapshot v1 with a sequence v1, eight steps from /products/1 to the submit', () => {
    const bug = recorded()
    expect(bug.$schema).toMatch(/\/schema\/snapshot\/v1\.json$/)
    expect(bug.sequence.$schema).toMatch(/\/schema\/sequence\/v1\.json$/)
    expect(bug.sequence.url).toBe('/products/1')
    expect(bug.sequence.steps.map((s: any) => [s.event, s.target])).toEqual([
      ['input', 'input.qty'],
      ['click', 'button.add'],
      ['click', 'a.cart-link'],
      ['click', 'a.btn'],
      ['input', 'input[name="email"]'],
      ['input', 'input[name="name"]'],
      ['input', 'input[name="zip"]'],
      ['submit', 'form.checkout'],
    ])
    // (the write after `await api.order(…)`, under the submit: D210)
    expect(bug.sequence.steps[7].writes).toContainEqual({ signal: 'src/stores/cart.js#cart.items', value: [], async: true })
  })

  it('holds nothing sensitive: example data only, redaction lists present, no password, no order id, no browser version', () => {
    const bug = recorded()
    const text = JSON.stringify(bug)
    expect(Array.isArray(bug.redacted) && Array.isArray(bug.sequence.start.redacted)).toBe(true)
    // every email address is an RFC 2606 example
    for (const m of text.matchAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)) expect(m[0]).toMatch(/@example\.(com|org|net)$/)
    expect(text).not.toMatch(/password|token|secret|authorization|cookie/i)
    // (the order the backend returned lives in sessionStorage, not in a signal: never in the report)
    expect(text).not.toMatch(/"A\d{3,}"/)
    expect(bug.userAgent).not.toMatch(/Chrome\/[1-9]/)
  })

  it('the restore makes no API call (D211): the start state answers the route loads and the keyed load', async () => {
    const bug = recorded()
    delete G.__api
    const fetched: unknown[] = []
    const fetch0 = G.fetch
    // (an API call: the message catalogs, data: URLs in this build, are the app's own files)
    G.fetch = (...a: unknown[]) => (String(a[0]).startsWith('data:') || fetched.push(a[0]), fetch0(...a))
    try {
      const dt = await boot('/products/1', bug.sequence.start)
      expect(text('.detail h1')).toBe('Kettle')
      expect(text('.category')).toBe('Kitchen')
      await wait(() => document.querySelector('.reviews li'))
      expect(G.__api?.calls ?? []).toEqual([])
      expect(fetched).toEqual([])
      // and the steps replay to the recorded end: the order placed, the cart empty, on /done
      const r = await dt.replay(bug.sequence, { noRestore: true, timing: 'fast' })
      expect(r).toEqual({ done: 8 })
      await wait(() => location.pathname === '/done')
      // (the checkout's form is gone with its page: its values are what the replay wrote)
      const written = Object.fromEntries(dt.actions().filter((e: any) => e.signal in bug.sequence.expect).map((e: any) => [e.signal, e.value]))
      expect({ ...written, ...dt.current(Object.keys(bug.sequence.expect)) }).toEqual(bug.sequence.expect)
      expect(text('a.cart-link')).toBe('Cart (0)')
      expect(G.__api?.calls ?? []).toEqual([])
    } finally {
      G.fetch = fetch0
    }
  }, 30_000)
})

describe('qatjs repro', () => {
  const dir = join(shop, 'tests')
  // (a cache of its own for the Vitest these tests start: the suite's is being written by the run this
  // file is part of, and a second Vitest that finds it stale removes it under the first — ENOTEMPTY, D344)
  const NESTED_CACHE = join(repo, 'packages/toolchain/test/.out/devtools-vitest-cache')
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('--out outside the app: the test names the app by where the two really are (D375)', async () => {
    // (the system's temp folder is a link on macOS: /tmp is /private/tmp. The path was counted from
    // the folder as it was written, and the test resolves it from where the file really is — it
    // named a folder that is not there)
    const away = mkdtempSync(join(tmpdir(), 'qat-repro-'))
    try {
      await reproCommand(bugFile, shop, { out: join(away, 'nested/cart.test.ts'), log: () => {} })
      const code = readFileSync(join(away, 'nested/cart.test.ts'), 'utf8')
      const named = /repro\(join\(import\.meta\.dirname, ['"]([^'"]+)['"]\)/.exec(code)![1]
      expect(realpathSync(resolve(realpathSync(join(away, 'nested')), named))).toBe(realpathSync(shop))
    } finally {
      rmSync(away, { recursive: true, force: true })
    }
  })

  it('qatjs repro bugs/cart-checkout.json writes a happy-dom test that passes', async () => {
    await reproCommand(bugFile, shop, { out: 'tests/repro/cart-checkout.test.ts', log: () => {} })
    const test = join(dir, 'repro/cart-checkout.test.ts')
    const code = readFileSync(test, 'utf8')
    expect(code).toMatch(/^\/\/ @vitest-environment happy-dom\n/)
    expect(code).toContain('"src/stores/cart.js#cart.items": []')
    const out = execFileSync(process.execPath, [join(repo, 'node_modules/vitest/vitest.mjs'), 'run', test, '--fsModuleCachePath', NESTED_CACHE], { cwd: repo, encoding: 'utf8', env: { ...process.env, CI: '1' } })
    expect(out).toMatch(/1 passed/)
    rmSync(dir, { recursive: true, force: true })
  }, 120_000)

  it('a recorded session becomes tests/repro/<n>.test.ts, which runs in Vitest and passes', async () => {
    expect(existsSync(dir)).toBe(false)
    const dt = await boot('/products/1')
    await wait(() => text('.detail h1') === 'Kettle')
    type('input.qty', '2')
    click('button.add')
    await new Promise((r) => setTimeout(r, 40))
    click('a.cart-link')
    await wait(() => location.pathname === '/cart' && document.querySelector('.cart, main h1'))
    const bug = dt.report()
    expect(bug.sequence.steps.map((s: any) => [s.event, s.target])).toEqual([
      ['input', 'input.qty'],
      ['click', 'button.add'],
      ['click', 'a.cart-link'],
    ])
    const tmp = mkdtempSync(join(tmpdir(), 'qat-repro-'))
    const file = join(tmp, 'bug.json')
    writeFileSync(file, JSON.stringify(bug))
    await reproCommand(file, shop, { log: () => {} })
    const test = join(dir, 'repro/1.test.ts')
    const code = readFileSync(test, 'utf8')
    expect(code).toMatch(/^\/\/ @vitest-environment happy-dom\n\/\/ REVIEW: generated by `qatjs repro bug.json`/)
    expect(code).toContain('"src/stores/cart.js#cart.items"')
    expect(code).toContain('"src/pages/products/detail.qx#Detail.qty": 2')
    // it runs (its own Vitest, from the repository) and passes
    const out = execFileSync(process.execPath, [join(repo, 'node_modules/vitest/vitest.mjs'), 'run', test, '--fsModuleCachePath', NESTED_CACHE], { cwd: repo, encoding: 'utf8', env: { ...process.env, CI: '1' } })
    expect(out).toMatch(/1 passed/)
    rmSync(tmp, { recursive: true, force: true })
  }, 120_000)
})
