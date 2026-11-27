// What a load gives, on its way from the server to the browser (D355). The page's state went as
// JSON: a Date arrived a string, a Map and a Set an empty object, NaN and Infinity null — the page
// the server wrote said one thing, the page it resumed into another, and `data.when.getFullYear()`
// threw there. A BigInt or an object that holds itself answered the whole page with a 500, though
// its markup was made. (`qatjs dev` renders in the browser: none of it showed there.)
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { preview } from '../src/preview.js'

const dir = join(process.cwd(), 'packages/toolchain/test/.out/resume-types')
const range = '^' + JSON.parse(readFileSync(join(process.cwd(), 'packages/toolchain/package.json'), 'utf8')).version
const USES = { '@qatjs/core': 'qat', '@qatjs/router': 'router', '@qatjs/load': 'load', '@qatjs/server': 'server', '@qatjs/resume': 'resume' }
const FILES: Record<string, string> = {
  'index.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
  'src/main.js': "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n",
  'src/kinds.js': `export const kinds = {
  date: () => ({ when: new Date(86400000) }),
  map: () => ({ m: new Map([['a', new Date(0)]]), s: new Set([1, 2]) }),
  big: () => ({ n: 12345678901234567890n }),
  numbers: () => ({ list: [1, undefined, 3], nan: NaN, inf: Infinity, neg: -Infinity, zero: -0 }),
  text: () => ({ plain: 'text', odd: '\\uE000d86400000', odder: '\\uE000\\uE000x' }),
  cycle: () => { const o = { name: 'loop' }; o.self = o; return o },
}
export const show = (d) => {
  if (!d) return String(d)
  const out = []
  if ('when' in d) out.push(d.when instanceof Date ? 'Date ' + d.when.getUTCFullYear() : typeof d.when)
  if ('m' in d) out.push(d.m instanceof Map ? 'Map ' + d.m.size + ' ' + (d.m.get('a') instanceof Date) : 'no map', d.s instanceof Set ? 'Set ' + [...d.s].join() : 'no set')
  if ('n' in d) out.push(typeof d.n + ' ' + d.n)
  if ('list' in d) out.push(String(d.list[1]), String(d.nan), String(d.inf), String(d.neg), String(Object.is(d.zero, -0)))
  if ('plain' in d) out.push(d.plain, JSON.stringify(d.odd), JSON.stringify(d.odder))
  if ('name' in d) out.push(d.name, String(d.self === d))
  return out.join(' | ')
}
`,
  'src/routes.js': `import { page, router } from '@qatjs/router'
import { kinds } from './kinds.js'
export default router({
  '/': page('./pages/home.qx', { mode: 'server' }),
  '/route/:kind': page('./pages/route.qx', { mode: 'server', load: ({ params }) => kinds[params.kind]() }),
  '/load/:kind': page('./pages/load.qx', { mode: 'server' }),
  '/haqqımızda': page('./pages/home.qx', { mode: 'server' }),
  '/istifadəçi/:kind': page('./pages/route.qx', { mode: 'server', load: ({ params }) => kinds[params.kind]() }),
  '*': page('./pages/missing.qx'),
})
`,
  'src/pages/home.qx': `export default function Home() {
  return <main><h1>home</h1>{for (const k of ['date', 'map', 'big', 'numbers', 'text', 'cycle'])}<a id={'route-' + k} href={'/route/' + k}>{k}</a>{/for}<a id="az" href="/istifadəçi/date">az</a></main>
}
`,
  'src/pages/missing.qx': `export default function Missing() { return <main><h1>missing</h1></main> }\n`,
  'src/pages/route.qx': `import { show } from '../kinds.js'
export default function Route({ data }) {
  let n = state(0)
  return <main><p id="shown">{show(data)}</p><button id="b" on:click={() => n++}>{n}</button></main>
}
`,
  'src/pages/load.qx': `import { params } from '@qatjs/router'
import { kinds, show } from '../kinds.js'
export default function Load() {
  const p = params()
  let r = load(async () => kinds[p.kind](), { key: () => ['kind', p.kind] })
  let n = state(0)
  return <main><p id="shown">{r.loading ? 'loading' : r.error ? 'error ' + r.error.message : show(r.data)}</p><button id="b" on:click={() => n++}>{n}</button></main>
}
`,
}
const WANT: Record<string, string> = {
  date: 'Date 1970',
  map: 'Map 1 true | Set 1,2',
  big: 'bigint 12345678901234567890',
  numbers: 'undefined | NaN | Infinity | -Infinity | true',
  text: 'text | "\uE000d86400000" | "\uE000\uE000x"',
  cycle: 'loop | true',
}

let server: Awaited<ReturnType<typeof preview>>
let browser: Browser
let page: Page
const errors: string[] = []
beforeAll(async () => {
  rmSync(dir, { recursive: true, force: true })
  for (const [f, text] of Object.entries(FILES)) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'resume-types', private: true, type: 'module', dependencies: Object.fromEntries(Object.keys(USES).map((n) => [n, range])) }))
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  for (const [n, folder] of Object.entries(USES)) symlinkSync(join(process.cwd(), 'packages', folder), join(dir, 'node_modules', n), 'junction')
  await compress({ root: dir, log: null })
  server = await preview({ root: dir, port: 0, log: null })
  browser = await chromium.launch({ channel: 'chrome' })
  page = await browser.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
}, 120_000)
afterAll(async () => {
  await browser?.close()
  await server?.close()
})
const shown = () => page.locator('#shown').textContent()
/** the page works: its button counts */
const alive = async () => (await page.click('#b'), page.locator('#b').textContent())

describe.each(Object.keys(WANT))('%s', (kind) => {
  it('as a route’s data: the server’s page, the page it resumes into, and the page come to by a link say the same', async () => {
    const res = await fetch(server.url + '/route/' + kind)
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(/<p id="shown">([\s\S]*?)<\/p>/.exec(html)?.[1].replace(/<!--.*?-->/g, '').replace(/&quot;/g, '"')).toBe(WANT[kind])
    await page.goto(server.url + '/route/' + kind)
    await page.waitForTimeout(300)
    expect([await shown(), await alive()]).toEqual([WANT[kind], '1'])
    await page.goto(server.url + '/')
    await page.click('#route-' + kind)
    await expect.poll(shown).toBe(WANT[kind])
    expect(await alive()).toBe('1')
  })
  it('as a component’s load', async () => {
    const res = await fetch(server.url + '/load/' + kind)
    expect(res.status).toBe(200)
    await page.goto(server.url + '/load/' + kind)
    await expect.poll(shown).toBe(WANT[kind])
    expect(await alive()).toBe('1')
  })
})
it('a route written in Azerbaijani: the server finds it, the browser finds it, a link leads to it (the browser’s path is percent-encoded: nobody could open it)', async () => {
  for (const path of ['/haqqımızda', '/haqq%C4%B1m%C4%B1zda', '/haqq%c4%b1m%c4%b1zda']) {
    const res = await fetch(server.url + path)
    expect([path, res.status, /<h1[^>]*>home/.test(await res.text())]).toEqual([path, 200, true])
  }
  await page.goto(server.url + '/haqqımızda')
  await page.waitForTimeout(300)
  expect(await page.locator('h1').textContent()).toBe('home')
  await page.click('#az')
  await expect.poll(shown).toBe(WANT.date)
  expect(new URL(page.url()).pathname).toBe('/istifad%C9%99%C3%A7i/date')
  await page.reload()
  await expect.poll(shown).toBe(WANT.date)
})
it('nothing threw in the browser', () => expect(errors).toEqual([]))
