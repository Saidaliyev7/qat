// A page rendered once, opened with a query (D351). A `'static'` route — prerendered by `qatjs
// compress --static`, or rendered at its first request — is one page for its path, whatever the
// URL's query; the browser's `query()` reads the URL. Its loads were resumed with the page's
// values and stayed so: `/?q=b` showed the list of `/`, under a field that said "b" (found on
// examples/market's static build: /catalog?q=lamp listed all 240 products). A load of such a page
// starts with the page's value and then loads as usual, for what the URL says.
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { preview } from '../src/preview.js'

const out = join(process.cwd(), 'packages/toolchain/test/.out/static-query')
const range = '^' + JSON.parse(readFileSync(join(process.cwd(), 'packages/toolchain/package.json'), 'utf8')).version
const USES = { '@qatjs/core': 'qat', '@qatjs/router': 'router', '@qatjs/load': 'load', '@qatjs/server': 'server', '@qatjs/resume': 'resume' }
const FILES = (mode: string): Record<string, string> => ({
  'index.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
  'src/main.js': "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n",
  'src/routes.js': `import { page, router } from '@qatjs/router'\nexport default router({ '/': page('./pages/list.qx', { mode: '${mode}' }) })\n`,
  'src/pages/list.qx': `import { query } from '@qatjs/router'
const ALL = ['apple', 'banana', 'blueberry', 'cherry']
const find = (q) => new Promise((ok) => setTimeout(() => ok(ALL.filter((x) => x.includes(q))), 20))
export default function List() {
  const q = query('q', '')
  let list = load(() => find(q()), { key: () => ['list', q()] })
  return (
    <main>
      <input id="q" aria-label="Search" bind:value={q} />
      <p id="n">{list.data ? list.data.length : '…'}</p>
      <ul>{for (const x of list.data ?? [])}<li key={x}>{x}</li>{/for}</ul>
    </main>
  )
}
`,
})
function app(name: string, adapter: string, mode: string) {
  const dir = join(out, name)
  rmSync(dir, { recursive: true, force: true })
  for (const [f, text] of Object.entries(FILES(mode))) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, private: true, type: 'module', dependencies: Object.fromEntries(Object.keys(USES).map((n) => [n, range])), qat: { adapter } }))
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  for (const [n, folder] of Object.entries(USES)) symlinkSync(join(process.cwd(), 'packages', folder), join(dir, 'node_modules', n), 'junction')
  return dir
}

let browser: Browser
let page: Page
const servers: { close(): Promise<void> }[] = []
const errors: string[] = []
beforeAll(async () => {
  browser = await chromium.launch({ channel: 'chrome' })
  page = await browser.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
}, 60_000)
afterAll(async () => {
  await browser?.close()
  for (const s of servers) await s.close()
})
const items = () => page.evaluate(() => [...document.querySelectorAll('li')].map((l) => l.textContent))

describe.each([
  ['a static host: qatjs compress --static', 'static', 'server', true],
  ['a server: a route of mode static', 'node', 'static', false],
])('%s', (_, adapter, mode, prerenderAll) => {
  let url = ''
  beforeAll(async () => {
    const dir = app(adapter + '-' + mode, adapter, mode)
    await compress({ root: dir, static: prerenderAll, log: null })
    const server = await preview({ root: dir, port: 0, log: null })
    servers.push(server)
    url = server.url
  }, 60_000)

  it('opened with a query: the list is the query’s', async () => {
    await page.goto(url + '/?q=b')
    await expect.poll(items).toEqual(['banana', 'blueberry'])
    expect([await page.inputValue('#q'), await page.textContent('#n')]).toEqual(['b', '2'])
    // (and it goes on working: another search, and none)
    await page.fill('#q', 'ch')
    await expect.poll(items).toEqual(['cherry'])
    await page.fill('#q', '')
    await expect.poll(items).toEqual(['apple', 'banana', 'blueberry', 'cherry'])
  })
  it('opened without one: the page’s own list, and no request for it', async () => {
    await page.goto(url + '/')
    await expect.poll(items).toEqual(['apple', 'banana', 'blueberry', 'cherry'])
    expect(await page.textContent('#n')).toBe('4')
    expect(errors).toEqual([])
  })
})
