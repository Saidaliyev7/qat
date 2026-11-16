// Resume of a federation fragment, in a real browser, over generated shapes (D343). A shell mounts
// a remote's routes with `ssr: 'fragment'`: the shell's server asks the remote's own server for the
// page, puts its HTML and its state into the shell's page, and the browser resumes it with the
// remote's code. The claim there crosses two builds and two servers; examples/federation tests one
// profile page by hand. Here the remote's page is the pairs of the eight parts of resume-shapes —
// an element, a text, a space, a dynamic value, a component, a branch, a branch with an else, a
// list — in an element's children, a branch, a component's children and a list's row, once with
// the same value on both sides and once where the browser starts from another.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freePort } from '../../../scripts/test/free-port.mjs'

const dir = join(process.cwd(), 'packages/toolchain/test/.out/fragment-shapes')
const bin = join(process.cwd(), 'packages/toolchain/bin/qatjs.js')
const USES = { '@qatjs/core': 'qat', '@qatjs/router': 'router', '@qatjs/load': 'load', '@qatjs/server': 'server', '@qatjs/resume': 'resume', '@qatjs/federate': 'federate', '@qatjs/toolchain': 'toolchain' }
const ports = { shell: freePort('fragment-shapes-shell'), parts: freePort('fragment-shapes-parts') }
const at = (app: keyof typeof ports) => `http://localhost:${ports[app]}`

interface Part { src: string; text: (n: number) => string; els: (n: number) => number }
const PARTS: Record<string, Part> = {
  E: { src: '<b>e</b>', text: () => 'e', els: () => 1 },
  T: { src: 'txt', text: () => 'txt', els: () => 0 },
  S: { src: ' ', text: () => '', els: () => 0 },
  D: { src: '{String(n)}', text: (n) => '' + n, els: () => 0 },
  C: { src: '<Badge>{`c${n}`}</Badge>', text: (n) => 'c' + n, els: () => 1 },
  I: { src: '{if (n > 0)}<i>i</i>{/if}', text: () => 'i', els: () => 1 },
  J: { src: '{if (n > 1)}<u>j</u>{else}<s>k</s>{/if}', text: (n) => (n > 1 ? 'j' : 'k'), els: () => 1 },
  F: { src: '{for (const x of [n, n + 1])}<em key={x}>{String(x)}</em>{/for}', text: (n) => `${n}${n + 1}`, els: () => 2 },
}
const PLACES: Record<string, { wrap: (inner: string) => string; els: number }> = {
  children: { wrap: (x) => x, els: 0 },
  branch: { wrap: (x) => `{if (n)}${x}{/if}`, els: 0 },
  component: { wrap: (x) => `<Box>${x}</Box>`, els: 1 },
  row: { wrap: (x) => `{for (const k of [1])}<p key={k}>${x}</p>{/for}`, els: 1 },
}
const keys = Object.keys(PARTS)
const pairs = keys.flatMap((a) => keys.map((b) => a + b)).filter((r) => !/[TS][TS]/.test(r))
interface Shape { id: string; run: string; place: string; src: string }
const SHAPES: Shape[] = Object.keys(PLACES).flatMap((place) => pairs.map((run, i) => ({ id: `${place}-${run}-${i}`, run, place, src: PLACES[place].wrap([...run].map((k) => PARTS[k].src).join('')) })))
const expected = (s: Shape, n: number) => ({ text: [...s.run].map((k) => PARTS[k].text(n)).join(''), els: [...s.run].reduce((sum, k) => sum + PARTS[k].els(n), 0) + PLACES[s.place].els })
const READ = `Object.fromEntries([...document.querySelectorAll('[data-shape]')].map((d) => [d.dataset.shape, { text: d.textContent.replace(/\\s+/g, ''), els: d.querySelectorAll('*').length }]))`

const servers: ChildProcess[] = []
let browser: Browser
const run = (args: string[], cwd: string) => {
  const r = spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8', env: { ...process.env, QAT_NO_OPEN: '1' } })
  expect(r.status, r.stdout + r.stderr).toBe(0)
}
/** `qatjs preview <app>` on its port, once it answers `path` */
async function serve(app: keyof typeof ports, path: string) {
  const p = spawn(process.execPath, [bin, 'preview', app, '--port', String(ports[app])], { cwd: dir, env: { ...process.env, QAT_NO_OPEN: '1' }, stdio: 'ignore' })
  servers.push(p)
  for (let i = 0; i < 200; i++) {
    if ((await fetch(at(app) + path).catch(() => null))?.ok) return
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error(`${app} did not start`)
}

beforeAll(async () => {
  rmSync(dir, { recursive: true, force: true })
  const write = (f: string, text: string) => (mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), text))
  const pkg = (name: string) => JSON.stringify({ name, private: true, type: 'module', dependencies: Object.fromEntries(Object.keys(USES).map((n) => [n, '*'])) })
  for (const app of ['parts', 'shell']) {
    write(`${app}/package.json`, pkg('fragment-shapes-' + app))
    mkdirSync(join(dir, app, 'node_modules/@qatjs'), { recursive: true })
    for (const [name, folder] of Object.entries(USES)) symlinkSync(join(process.cwd(), 'packages', folder), join(dir, app, 'node_modules', name), 'junction')
  }
  // the remote: two pages of the shapes, the second starting from another value in the browser
  write('parts/qat.federate.js', "export default {\n  name: 'parts',\n  exposes: { './routes': { client: './src/routes.js', server: './src/routes.js' } },\n}\n")
  write('parts/src/routes.js', "import { page } from '@qatjs/router'\n\nexport default {\n  '/': page('./same.qx'),\n  '/differs': page('./differs.qx'),\n}\n")
  write('parts/src/badge.qx', 'export default function Badge(props) {\n  return <b class="badge">{props.children}</b>\n}\n')
  write('parts/src/box.qx', 'export default function Box(props) {\n  return <section>{props.children}</section>\n}\n')
  const page = (start: string) =>
    `import Badge from './badge.qx'\nimport Box from './box.qx'\nexport default function P() {\n  let n = state(${start})\n  return (\n    <main class="parts">\n      <button id="more" on:click={() => n++}>more</button>\n${SHAPES.map((s) => `      <div data-shape="${s.id}">${s.src}</div>`).join('\n')}\n    </main>\n  )\n}\n`
  write('parts/src/same.qx', page('1'))
  write('parts/src/differs.qx', page("typeof localStorage === 'undefined' ? 1 : 2"))
  // the shell: a page of its own, and the remote's routes as fragments of the remote's server
  write('shell/qat.federate.js', `export default {\n  name: 'shell',\n  remotes: { parts: '${at('parts')}/qat.json' },\n}\n`)
  write('shell/index.html', '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>shell</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>')
  write('shell/src/main.js', "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n")
  write('shell/src/routes.js', "import { page, router } from '@qatjs/router'\nimport { remote } from '@qatjs/federate'\nexport default router({\n  '/': page('./home.qx', { mode: 'server' }),\n  '/parts/**': remote('parts', './routes', { ssr: 'fragment', timeout: 5000 }),\n})\n")
  write('shell/src/home.qx', 'export default function Home() {\n  return <main><h1>shell</h1><a id="same" href="/parts">same</a> <a id="differs" href="/parts/differs">differs</a></main>\n}\n')
  run(['federate', 'parts'], dir)
  await serve('parts', '/qat.json')
  run(['federate', 'shell'], dir)
  await serve('shell', '/')
  browser = await chromium.launch({ channel: 'chrome' })
}, 240_000)
afterAll(async () => {
  await browser?.close()
  for (const p of servers) p.kill()
})

describe(`a federation fragment resumed in Chrome: ${SHAPES.length} shapes`, () => {
  for (const [path, n0, what] of [
    ['/parts', 1, 'the same value on both sides'],
    ['/parts/differs', 2, 'the browser starts from another value'],
  ] as const)
    it(`${path}: ${what}`, async () => {
      // the shell's server sent the remote's page, rendered by the remote's server
      const html = await (await fetch(at('shell') + path)).text()
      expect(html).toContain(`data-shape="${SHAPES[0].id}"`)
      expect(html).toContain(`data-shape="${SHAPES.at(-1)!.id}"`)
      const page = await browser.newPage()
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]))
      page.on('console', (m) => m.type() === 'error' && !/status of 404/.test(m.text()) && errors.push(m.text().split('\n')[0]))
      try {
        await page.goto(at('shell') + path)
        await page.waitForFunction(() => !!(self as any).__qatr && document.querySelector('#more'))
        await page.waitForTimeout(200)
        const wrong = async (n: number) => {
          const got: Record<string, { text: string; els: number }> = await page.evaluate(READ)
          return SHAPES.filter((s) => JSON.stringify(got[s.id]) !== JSON.stringify(expected(s, n))).map((s) => `${s.id}: ${s.src} → ${JSON.stringify(got[s.id])}, expected ${JSON.stringify(expected(s, n))}`)
        }
        expect(await wrong(n0), 'after resume').toEqual([])
        await page.click('#more')
        await page.waitForTimeout(50)
        expect(await wrong(n0 + 1), 'after one more').toEqual([])
        expect(errors).toEqual([])
      } finally {
        await page.close()
      }
    }, 60_000)
})
