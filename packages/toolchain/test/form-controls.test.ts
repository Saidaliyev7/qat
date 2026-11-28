// @qatjs/form's radios and selects in Chrome (D357). D356 fixed them — every radio of a name was
// given the field's value, a select whose options come after it showed another value than the
// field's, `<select multiple>` was its first option — and proved it in happy-dom alone: here the
// browser's own controls say it, under `qatjs dev`.
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium, firefox, webkit, type Browser } from 'playwright-core'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { dev } from '../src/dev.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/form-controls')
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'form-controls', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/form': '*', '@qatjs/store': '*' } }),
  'index.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
  'src/main.js': "import { render } from '@qatjs/core'\nimport App from './app.qx'\nimport './cart.js'\nrender(App, document.getElementById('app'))\n",
  // (a store two tabs share, D357: a Date in it, and each tab following the other's write)
  'src/cart.js': "import { store } from '@qatjs/store'\nexport const cart = store({ name: 'cart', state: { items: [], at: new Date(0) }, actions: { add(s, x) { s.items.push(x); s.at = new Date(Date.UTC(2026, 10, 28)) } }, persist: 'local' })\nglobalThis.cart = cart\n",
  'src/app.qx': `import { form } from '@qatjs/form'
export default function App() {
  let f = form({ plan: { value: 'free', required: true }, country: { value: 'az' }, tags: { value: ['b'] } })
  let countries = state([])
  let sent = state('')
  globalThis.f = f
  return (
    <form novalidate on:submit={f.submit((v) => (sent = JSON.stringify(v)))}>
      <label><input type="radio" id="free" value="free" ref={f.field('plan')} /> Free</label>
      <label><input type="radio" id="pro" value="pro" ref={f.field('plan')} /> Pro</label>
      <select id="country" ref={f.field('country')}>
        {for (const c of countries)}
          <option value={c}>{c}</option>
        {/for}
      </select>
      <select id="tags" multiple ref={f.field('tags')}>
        <option value="a">A</option>
        <option value="b">B</option>
        <option value="c">C</option>
      </select>
      <button id="load" type="button" on:click={() => (countries = ['tr', 'az', 'ge'])}>load</button>
      <button id="send">send</button>
      <output id="sent">{sent}</output>
    </form>
  )
}
`,
}
let browser: Browser
let server: any
beforeAll(async () => {
  rmSync(root, { recursive: true, force: true })
  for (const [f, text] of Object.entries(FILES)) mkdirSync(dirname(join(root, f)), { recursive: true }), writeFileSync(join(root, f), text)
  mkdirSync(join(root, 'node_modules/@qatjs'), { recursive: true })
  symlinkSync(join(process.cwd(), 'packages/qat'), join(root, 'node_modules/@qatjs/core'), 'junction')
  symlinkSync(join(process.cwd(), 'packages/form'), join(root, 'node_modules/@qatjs/form'), 'junction')
  symlinkSync(join(process.cwd(), 'packages/store'), join(root, 'node_modules/@qatjs/store'), 'junction')
  // (QAT_BROWSER=webkit|firefox: the same in that engine, D358)
  browser = process.env.QAT_BROWSER === 'webkit' ? await webkit.launch() : process.env.QAT_BROWSER === 'firefox' ? await firefox.launch() : await chromium.launch({ channel: 'chrome' })
  server = await dev({ root, port: 0, log: null })
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await server?.close?.()
})

it('radios keep their values and say the checked one; a select shows its value once its options come; a multiple select is its list', async () => {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(server.url + '/')
  await page.waitForSelector('#pro')
  const radios = () => page.evaluate(() => ['free', 'pro'].map((id) => { const el = document.getElementById(id) as HTMLInputElement; return [el.value, el.name, el.checked] }))
  expect(await radios()).toEqual([['free', 'plan', true], ['pro', 'plan', false]])
  await page.click('#pro')
  expect([await radios(), await page.evaluate(() => (globalThis as any).f.values.plan)]).toEqual([[['free', 'plan', false], ['pro', 'plan', true]], 'pro'])
  // (the options arrive: the select shows the field's value, not its first option)
  await page.click('#load')
  await page.waitForFunction(() => (document.getElementById('country') as HTMLSelectElement).options.length === 3)
  await page.waitForFunction(() => (document.getElementById('country') as HTMLSelectElement).value === 'az')
  await page.selectOption('#country', 'ge')
  // (a multiple select: what the field held is selected, and what is selected is the field)
  expect(await page.evaluate(() => [...(document.getElementById('tags') as HTMLSelectElement).selectedOptions].map((o) => o.value))).toEqual(['b'])
  await page.selectOption('#tags', ['a', 'c'])
  await page.click('#send')
  await page.waitForFunction(() => document.getElementById('sent')!.textContent !== '')
  expect([JSON.parse((await page.textContent('#sent'))!), errors]).toEqual([{ plan: 'pro', country: 'ge', tags: ['a', 'c'] }, []])
  await page.close()
}, 60_000)

it('two tabs of one browser hold one persisted store: a write in one is the other’s state, and a kept Date is a Date after a reload', async () => {
  const context = await browser.newContext()
  const [a, b] = [await context.newPage(), await context.newPage()]
  for (const p of [a, b]) {
    await p.goto(server.url + '/')
    await p.waitForFunction(() => !!(globalThis as any).cart)
  }
  const items = (p: typeof a) => p.evaluate(() => [...(globalThis as any).cart.items()])
  await a.evaluate(() => (globalThis as any).cart.add('from a'))
  await b.waitForFunction(() => (globalThis as any).cart.items().length === 1)
  await b.evaluate(() => (globalThis as any).cart.add('from b'))
  await a.waitForFunction(() => (globalThis as any).cart.items().length === 2)
  expect([await items(a), await items(b)]).toEqual([['from a', 'from b'], ['from a', 'from b']])
  await a.reload()
  await a.waitForFunction(() => !!(globalThis as any).cart)
  expect(await a.evaluate(() => { const c = (globalThis as any).cart; return [[...c.items()], c.at() instanceof Date, c.at().getUTCFullYear()] })).toEqual([['from a', 'from b'], true, 2026])
  await context.close()
}, 60_000)
