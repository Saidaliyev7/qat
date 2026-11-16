// `qatjs dev` (main spec §9, additions §2): the server on a generated app — the import map (ESM
// packages served as they are, CommonJS pre-converted), transforms, `?import` modules, the proxy,
// the error overlay, env, and the HMR update kinds the server decides (the browser half is the
// Playwright matrix in examples/shop/e2e/hmr.spec.js).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { WebSocket } from 'ws'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { limit, median, samples } from '../../../scripts/ci/perf.mjs'
import { dev } from '../src/dev.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/dev-app')
const write = (file: string, text: string) => (mkdirSync(dirname(join(root, file)), { recursive: true }), writeFileSync(join(root, file), text))
const read = (file: string) => readFileSync(join(root, file), 'utf8')

function app() {
  rmSync(root, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'dev-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', 'esm-lib': '*', 'cjs-lib': '*' } }))
  write('node_modules/esm-lib/package.json', JSON.stringify({ name: 'esm-lib', version: '1.0.0', type: 'module', exports: { '.': './index.js', './extra': { import: './extra.js', require: './extra.cjs' } } }))
  write('node_modules/esm-lib/index.js', 'export const hello = "esm"\n')
  write('node_modules/esm-lib/extra.js', 'export const extra = 1\n')
  // (a package that ships its TypeScript sources, as @qatjs/ui's `virtual` does)
  write('node_modules/esm-lib/src.ts', 'export const n: number = 1\n')
  write('node_modules/cjs-lib/package.json', JSON.stringify({ name: 'cjs-lib', version: '2.0.0', main: 'index.js' }))
  write('node_modules/cjs-lib/index.js', 'exports.add = (a, b) => a + b\nexports.name = "cjs"\n')
  write('.env', 'PUBLIC_TITLE=Dev app\nSECRET=hunter2\n')
  write('index.html', '<!doctype html><html><head><title>x</title><link rel="stylesheet" href="/src/global.css"></head><body><script type="module" src="/src/main.js"></script></body></html>')
  write('src/global.css', 'body { margin: 0 }\n')
  write('src/main.js', "import { render } from '@qatjs/core'\nimport App from './app.qx'\nimport './theme.css'\nrender(App, document.body)\n")
  write('src/theme.css', ':root { --x: 1 }\n')
  write('src/app.qx', "import Widget from './widget.qx'\nexport default function App() {\n  return <main><h1>{import.meta.env.PUBLIC_TITLE}</h1><Widget /></main>\n}\n")
  write('src/widget.qx', "import { twice } from './util.js'\nimport { count } from './store.js'\nexport default function Widget() {\n  let n = state(1)\n  return <p class=\"w\">{twice(n)} {count}</p>\n}\n\n<style>\n.w { color: red; }\n</style>\n")
  write('src/util.js', 'export const twice = (n) => n * 2\n')
  write('src/store.js', "import { signal } from '@qatjs/core'\nexport const count = signal(0)\n")
  write('src/routes.js', "export default {}\n")
}

let server: Awaited<ReturnType<typeof dev>>
let api: ReturnType<typeof createServer>
const messages: any[] = []
let ws: WebSocket
const get = async (path: string) => {
  const r = await fetch(server.url + path)
  return { status: r.status, type: r.headers.get('content-type'), text: await r.text() }
}
/** the next HMR message after an edit */
// (`file`: the message for that file — a write can make the watcher fire twice, and the second
// message of the previous edit must not answer for this one; Phase 10 A1)
async function after(edit: () => void, kind?: string, file?: string) {
  const n = messages.length
  edit()
  for (let i = 0; i < 200; i++) {
    const m = messages.slice(n).find((m) => (!kind || m.kind === kind) && (!file || m.file === file || m.files?.includes(file)))
    if (m) return m
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('no HMR message' + (kind ? ` of kind ${kind}` : ''))
}

beforeAll(async () => {
  app()
  api = createServer((req, res) => res.end(`api:${req.method} ${req.url}`))
  await new Promise<void>((r) => api.listen(0, r))
  server = await dev({ root, port: 0, proxy: [`/api=http://localhost:${(api.address() as any).port}`], log: null })
  ws = new WebSocket(server.url.replace('http', 'ws') + '/__qat/hmr')
  ws.on('message', (d) => messages.push(JSON.parse(String(d))))
  await new Promise((r) => ws.on('open', r))
  // the page's modules, as a browser would request them
  for (const f of ['/src/main.js', '/src/app.qx', '/src/widget.qx', '/src/util.js', '/src/store.js', '/src/routes.js', '/src/theme.css?import', '/src/global.css']) await get(f)
})
afterAll(async () => {
  ws?.close()
  await server?.close()
  api?.close()
})

describe('qatjs dev: serving', () => {
  it('never serves a file outside its folders, however the path is spelled; a malformed URL is answered with the page, not the end of the server', async () => {
    // (the project's own package.json, three folders up from node_modules/.qat/deps, and two from a package)
    expect((await get('/@deps/..%2F..%2F..%2Fpackage.json')).status).toBe(404)
    expect((await get('/@deps/..%2F..%2F..%2F.env')).status).toBe(404)
    expect((await get('/@modules/esm-lib/..%2F..%2Fpackage.json')).status).toBe(404)
    expect((await get('/@modules/esm-lib/..%2F..%2F.env')).status).toBe(404)
    expect((await get('/@modules/esm-lib/index.js')).text).toContain('hello')
    // (a malformed %-escape: the page, whose router shows its '*' route — not the end of the server)
    expect((await get('/%E0%A4%A')).type).toContain('text/html')
    // a dot file is never served, and only this machine's pages are answered across origins
    expect((await get('/.env')).status).toBe(404)
    expect((await get('/src/.hidden/x.js')).status).toBe(404)
    // (but what dev itself writes for the page: the program graph, read by the devtools and explain())
    expect((await get('/.qat/graph.json')).status).toBe(200)
    expect((await get('/.qat/..%2F.env')).status).toBe(404)
    const cors = async (origin: string) => (await fetch(server.url + '/src/util.js', { headers: { origin } })).headers.get('access-control-allow-origin')
    expect(await cors('https://evil.example')).toBe(null)
    const other = `http://localhost:${Number(new URL(server.url).port) + 1}`
    expect(await cors(other)).toBe(other)
    expect(await cors('http://127.0.0.1:9')).toBe('http://127.0.0.1:9')
    expect((await get('/src/util.js')).status).toBe(200)
  })

  it('cold start on examples/shop is under 100 ms (Phase 4 DoD)', async () => {
    // (a perf gate: its median over 9 starts in CI against the calibrated limit, D232. Each start is
    // a new `qatjs dev` process — in one process every start after the first is warm, ~2 ms — and
    // its time is what it prints: `qatjs dev on … (N ms)`)
    const start = () =>
      new Promise<number>((resolve, reject) => {
        const p = spawn(process.execPath, [join(process.cwd(), 'packages/toolchain/bin/qatjs.js'), 'dev', join(process.cwd(), 'examples/shop'), '--port', '0'], { env: { ...process.env, QAT_NO_OPEN: '1' } })
        let out = ''
        const done = (f: () => void) => (p.kill(), f())
        p.stdout.on('data', (d) => {
          out += d
          const m = /qatjs dev on \S+ \((\d+) ms/.exec(out)
          if (m) done(() => resolve(Number(m[1])))
        })
        p.on('exit', (code) => done(() => reject(new Error(`qatjs dev exited (${code}) before it was ready: ${out}`))))
      })
    const times: number[] = []
    for (let i = 0, n = samples(1); i < n; i++) times.push(await start())
    const ms = median(times)
    expect(ms).toBeLessThan(limit('dev.cold-start.shop-ms', ms, 100))
  }, 60_000)

  it('index.html gets the import map before any module, then the dev client', async () => {
    const { text } = await get('/')
    const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(text)![1])
    expect(text.indexOf('importmap')).toBeLessThan(text.indexOf('/src/main.js'))
    expect(text).toContain('<script type="module" src="/@qatjs/hmr.js"></script>')
    expect(map.imports['esm-lib']).toBe('/@modules/esm-lib/index.js')
    expect(map.imports['esm-lib/extra']).toBe('/@modules/esm-lib/extra.js')
    expect(map.imports['esm-lib/']).toBe('/@modules/esm-lib/')
    expect(map.imports['@qatjs/core']).toMatch(/^\/@modules\/@qatjs\/core\/dist\/index\.js$/)
    expect(map.imports['cjs-lib']).toBe('/@deps/cjs_lib.js')
  })

  it('any other path falls back to index.html (single-page routing)', async () => {
    const r = await get('/products/42')
    expect(r.type).toBe('text/html')
    expect(r.text).toContain('importmap')
  })

  it('ESM packages are served as they are; CommonJS ones pre-converted once, with named exports', async () => {
    expect((await get('/@modules/esm-lib/index.js')).text).toBe('export const hello = "esm"\n')
    const cjs = await get('/@deps/cjs_lib.js')
    expect(cjs.type).toBe('text/javascript')
    const mod = await import('data:text/javascript;base64,' + Buffer.from(cjs.text).toString('base64'))
    expect(mod.add(2, 3)).toBe(5)
    expect(mod.name).toBe('cjs')
    expect(mod.default.name).toBe('cjs')
    expect(JSON.parse(read('node_modules/.qat/deps/_meta.json')).map).toEqual({ 'cjs-lib': '/@deps/cjs_lib.js' })
  })

  it('a package’s own .ts is transformed, as the app’s is (a module script, its types stripped)', async () => {
    const r = await get('/@modules/esm-lib/src.ts')
    expect([r.type, r.text]).toEqual(['text/javascript', expect.stringMatching(/^const n = 1;\nexport {/)])
  })

  it('.qx is compiled on request with the dev output (hot wrappers, state keys)', async () => {
    const { type, text } = await get('/src/widget.qx')
    expect(type).toBe('text/javascript')
    expect(text).toContain(`import { hot } from '/@qatjs/hmr.js'`)
    expect(text).toContain('hot.s("n", "number", () => signal(1))')
    expect(text).toContain('Widget = hot.c(import.meta.url, "Widget", Widget,')
    expect(text).toContain('_hot$css.css("q-')
  })

  it('module-scope signals in plain modules keep their identity across re-execution', async () => {
    expect((await get('/src/store.js')).text).toContain('export const count = __qat_hot.signal(import.meta.url, "count", signal, 0)')
  })

  it('CSS imported from JS is a module that injects (and on re-run replaces) one <style>', async () => {
    const { text } = await get('/src/main.js')
    expect(text).toContain(`import './theme.css?import'`)
    const css = await get('/src/theme.css?import')
    expect(css.type).toBe('text/javascript')
    expect(css.text).toContain('data-qat-css')
    expect(css.text).toContain('--x: 1')
  })

  it('--proxy forwards a path prefix to another server', async () => {
    expect((await get('/api/users?x=1')).text).toBe('api:GET /api/users?x=1')
  })

  it('a transform error answers with a module that shows the overlay at the .qx location', async () => {
    write('src/broken.qx', 'export default function B() {\n  return <div className="x" />\n}\n')
    const { text } = await get('/src/broken.qx')
    expect(text).toContain(`import { overlay } from '/@qatjs/hmr.js'`)
    const shown = JSON.parse(/overlay\((.*)\)\n/.exec(text)![1])
    expect(shown.file).toBe('/src/broken.qx')
    expect(shown.diagnostics[0]).toMatchObject({ code: 'QX-REACT-ATTR', line: 2 })
    rmSync(join(root, 'src/broken.qx'))
  })

  it('the dev client is served with HMR on', async () => {
    const { text } = await get('/@qatjs/hmr.js')
    expect(text).toContain('primary.HMR : true')
    expect(text).toContain('export const hot')
  })
})

describe('qatjs dev: env', () => {
  it('a module that reads import.meta.env gets the public variables only', async () => {
    const { text } = await get('/src/app.qx')
    const env = JSON.parse(/import\.meta\.env = (\{.*?\});/.exec(text)![1])
    expect(env).toEqual({ MODE: 'development', DEV: true, PROD: false, BASE_URL: '/', PUBLIC_TITLE: 'Dev app' })
    expect(text).not.toContain('hunter2')
  })

  it('env.d.ts types import.meta.env from the .env files', () => {
    expect(read('env.d.ts')).toContain('readonly PUBLIC_TITLE: string')
    expect(read('env.d.ts')).not.toContain('SECRET')
  })

  it('an unknown name, or a non-public one in client code, is a compile error', async () => {
    write('src/env-bad.js', 'export const a = import.meta.env.PUBLIC_NOPE\nexport const b = import.meta.env.SECRET\n')
    const { text } = await get('/src/env-bad.js')
    const shown = JSON.parse(/overlay\((.*)\)\n/.exec(text)![1])
    expect(shown.diagnostics.map((d: any) => `${d.line} ${d.code}`)).toEqual(['1 QX-ENV-UNKNOWN', '2 QX-ENV-PRIVATE'])
    rmSync(join(root, 'src/env-bad.js'))
  })
})

describe('qatjs dev: HMR update kinds (additions §2.2)', () => {
  it('only <style> changed → style: the new sheet for that component, nothing re-executes', async () => {
    const m = await after(() => write('src/widget.qx', read('src/widget.qx').replace('color: red', 'color: blue')))
    expect(m).toMatchObject({ kind: 'style', file: '/src/widget.qx' })
    expect(m.id).toMatch(/^q-/)
    expect(m.css).toContain('color: blue')
  })

  it('the JSX of a component changed → component: the module re-executes and swaps it', async () => {
    const m = await after(() => write('src/widget.qx', read('src/widget.qx').replace('class="w"', 'class="w" title="t"')))
    expect(m).toMatchObject({ kind: 'component', file: '/src/widget.qx', files: ['/src/widget.qx'] })
    // (a perf gate, the server's part of an HMR update: its median over more edits in CI, against its calibrated limit — D232)
    const times = [m.server]
    for (let i = 1, n = samples(1); i < n; i++) times.push((await after(() => write('src/widget.qx', read('src/widget.qx').replace(/title="t\d*"/, `title="t${i}"`)))).server)
    const ms = median(times)
    expect(ms).toBeLessThan(limit('dev.hmr-component.server-ms', ms, 50))
  }, 60_000)

  it("what qat writes itself (policy.d.ts, i18n.d.ts, routes.d.ts, .qat/graph.json) and test output are not edits: no reload (--no-hmr)", async () => {
    // (without HMR every change is a full reload: dev's own writes reloaded the page, B3/B4)
    const plain = await dev({ root, port: 0, hmr: false, log: null })
    const got: any[] = []
    const sock = new WebSocket(plain.url.replace('http', 'ws') + '/__qat/hmr')
    sock.on('message', (d) => got.push(JSON.parse(String(d))))
    await new Promise((r) => sock.on('open', r))
    try {
      await new Promise((r) => setTimeout(r, 300))
      got.length = 0
      write('policy.d.ts', '// written by qat\nexport {}\n')
      write('i18n.d.ts', '// written by qat\nexport {}\n')
      write('src/routes.d.ts', '// written by qat\nexport {}\n')
      write('.qat/graph.json', '{}\n')
      write('test-results/.last-run.json', '{}\n')
      await new Promise((r) => setTimeout(r, 500))
      expect(got).toEqual([])
      // (and a file of the app's own still reloads: the watcher is on)
      write('src/util.js', read('src/util.js') + '// edited\n')
      for (let i = 0; i < 100 && !got.length; i++) await new Promise((r) => setTimeout(r, 10))
      expect(got).toContainEqual(expect.objectContaining({ kind: 'reload' }))
    } finally {
      sock.close()
      await plain.close()
    }
  })

  it('a plain module → module: up the import graph to the first boundary; importers then load the new version', async () => {
    const m = await after(() => write('src/util.js', 'export const twice = (n) => n * 3\n'))
    expect(m).toMatchObject({ kind: 'module', file: '/src/util.js', files: ['/src/widget.qx'], affected: ['/src/util.js', '/src/widget.qx'] })
    expect((await get('/src/widget.qx')).text).toContain(`from './util.js?t=${m.t}'`)
  })

  it('a module of store/signal exports absorbs its own change (state kept by file + name)', async () => {
    const m = await after(() => write('src/store.js', "import { signal } from '@qatjs/core'\nexport const count = signal(5)\n"))
    expect(m).toMatchObject({ kind: 'module', files: ['/src/store.js'] })
  })

  it('routes.js → routes', async () => {
    const m = await after(() => write('src/routes.js', 'export default { a: 1 }\n'))
    expect(m).toMatchObject({ kind: 'routes', files: ['/src/routes.js'] })
  })

  it('a module no boundary absorbs (the entry) → reload', async () => {
    const m = await after(() => write('src/main.js', read('src/main.js') + '// edited\n'))
    expect(m).toMatchObject({ kind: 'reload', file: '/src/main.js' })
  })

  it('stylesheets → css; index.html and .env → reload (.env re-read)', async () => {
    expect(await after(() => write('src/global.css', 'body { margin: 1px }\n'))).toMatchObject({ kind: 'css', file: '/src/global.css' })
    expect(await after(() => write('src/theme.css', ':root { --x: 2 }\n'))).toMatchObject({ kind: 'css', file: '/src/theme.css' })
    expect(await after(() => write('index.html', read('index.html').replace('<title>x', '<title>y')), 'reload', '/index.html')).toMatchObject({ kind: 'reload' })
    expect(await after(() => write('.env', 'PUBLIC_TITLE=Renamed\n'), 'reload', '/.env')).toMatchObject({ kind: 'reload', file: '/.env' })
    expect((await get('/src/app.qx')).text).toContain('"PUBLIC_TITLE":"Renamed"')
  })

  it('a transform error → error (the previous version keeps running); the fix applies as a normal update', async () => {
    const good = read('src/widget.qx')
    const e = await after(() => write('src/widget.qx', good.replace('</p>', '</div>')), 'error')
    expect(e.file).toBe('/src/widget.qx')
    expect(e.diagnostics[0]).toMatchObject({ code: 'QX-PARSE', line: 5 })
    const m = await after(() => write('src/widget.qx', good.replace('class="w"', 'class="w2"')), 'component')
    expect(m.files).toEqual(['/src/widget.qx'])
  })

  it('files the page never loaded are ignored', async () => {
    const n = messages.length
    write('src/unused.qx', 'export default function U() { return <p /> }\n')
    await new Promise((r) => setTimeout(r, 150))
    expect(messages.length).toBe(n)
  })
})

describe('qatjs dev --no-hmr', () => {
  it('every change is a full reload, and the client only reloads', async () => {
    const s = await dev({ root, port: 0, hmr: false, log: null })
    const got: any[] = []
    const c = new WebSocket(s.url.replace('http', 'ws') + '/__qat/hmr')
    c.on('message', (d) => got.push(JSON.parse(String(d))))
    await new Promise((r) => c.on('open', r))
    expect(await (await fetch(s.url + '/')).text()).toContain('/@qatjs/hmr.js?reload')
    expect(await (await fetch(s.url + '/@qatjs/hmr.js?reload')).text()).toContain('primary.HMR : false')
    expect(await (await fetch(s.url + '/src/widget.qx')).text()).not.toContain('hot.c(')
    write('src/widget.qx', read('src/widget.qx').replace('color', 'background'))
    for (let i = 0; i < 100 && !got.some((m) => m.kind === 'reload'); i++) await new Promise((r) => setTimeout(r, 10))
    expect(got.filter((m) => m.kind !== 'reload')).toEqual([])
    expect(got.some((m) => m.kind === 'reload')).toBe(true)
    c.close()
    await s.close()
  })
})
