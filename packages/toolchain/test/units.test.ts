// Core trimming in `qatjs compress` (additions §6.2): what the reader finds in compiled modules, the
// kept units and flags, --analyze, and whole builds — a static landing page, an app with lists and
// events, --full-core, a federation remote's `uses` and a shell's union.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { compile } from '@qatjs/compiler'
import { describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { importMap, scanPackages } from '../src/modules.js'
import { analysisText, catalogue, decide, scanModule, usesFindings } from '../src/units.js'

const cat = catalogue(process.cwd())!
const units = (code: string, file = 'a.js') => scanModule(cat, code, { file })
const qx = (src: string) => {
  const r = compile(src, { filename: 'a.qx' })
  return scanModule(cat, r.code, { file: 'a.qx', map: r.map })
}
const names = (fs: { unit: string; type?: string }[]) => [...new Set(fs.map((f) => f.unit + (f.type ? ':' + f.type : '')))].sort()

describe('reading a module', () => {
  it('the catalogue is the installed runtime’s: units, flags, the qat entry’s exports', () => {
    expect(Object.keys(cat.units)).toEqual(expect.arrayContaining(['core', 'list', 'list.key', 'events.delegated', 'transition', 'boundary', 'deep']))
    expect(cat.names).toEqual(expect.arrayContaining(['signal', 'list', 'on', 'render', 'selector']))
    expect(cat.exports['@qatjs/core']).toMatch(/dist[\\/]units[\\/]index\.js$/)
  })

  it('.qx: each syntax names its unit, at its line and column in the source', () => {
    const src = `export default function App(p) {
  let n = state(0)
  let rows = state([])
  return <main>
    <button on:click={() => n++} class:on={n > 1}>+</button>
    <form on:submit|prevent={() => {}} style:color={p.c}></form>
    <input on:keydown|capture={() => {}} title={p.t} />
    {for (const r of rows)}<i key={r}>{r}</i>{/for}
    {for (const [i, r] of entries(rows))}<b>{i}</b>{/for}
    {if (n > 2)}<p>big</p>{/if}
  </main>
}`
    const fs = qx(src)
    expect(names(fs)).toEqual(['attr', 'branch', 'class', 'deep', 'events.delegated:click', 'events.direct', 'list', 'list.index', 'list.key', 'style'])
    const at = (u: string) => fs.find((f) => f.unit === u)!.at
    expect(at('class')).toMatchObject({ file: 'a.qx', line: 5 })
    expect(at('events.direct')).toMatchObject({ line: 6 }) // on:submit (not delegated)
    expect(at('list.key')).toMatchObject({ line: 8 })
    expect(at('list.index')).toMatchObject({ line: 9 })
    expect(at('branch')).toMatchObject({ line: 10 })
    expect(fs.find((f) => f.unit === 'events.direct' && f.syntax.includes('keydown'))!.syntax).toBe('on:keydown with |capture or |passive')
  })

  it('secondary entries: {try}, transition:, <Portal>, <Dynamic>, spreads, deep Map state', () => {
    const fs = qx(`import X from './x.qx'
export default function A(p) {
  let m = state(new Map())
  return <div>{try}<X {...p} />{catch (e)}<i>no</i>{/try}<Portal><p transition:fade>a</p></Portal><Dynamic component={p.c} /></div>
}`)
    expect(names(fs)).toEqual(expect.arrayContaining(['boundary', 'transition', 'portal', 'dynamic', 'props', 'deep', 'deep.collections']))
  })

  it('plain JS: literal event types; anything the reader cannot follow keeps everything it could reach', () => {
    expect(names(units(`import { on } from '@qatjs/core'\non(b, 'input', f)\non(b, 'scroll', f)`))).toEqual(['events.delegated:input', 'events.direct'])
    expect(names(units(`import { on } from '@qatjs/core'\non(b, type, f)`))).toEqual(['events.delegated:*', 'events.direct'])
    expect(names(units(`import { on as listen } from '@qatjs/core'\nconst h = listen`))).toEqual(['events.delegated:*', 'events.direct'])
    expect(names(units(`import { list } from '@qatjs/core'\nlist(xs, row)`))).toEqual(['list', 'list.index'])
    expect(names(units(`import { list } from '@qatjs/core'\nlist(xs, (x) => x)`))).toEqual(['list'])
    expect(names(units(`import { template } from '@qatjs/core'\ntemplate('<a></a>'); template('<g></g>', true)`))).toEqual(['svg'])
    expect(names(units(`import { render } from '@qatjs/core'\nrender(App, el); render(App, el, { onError })`))).toEqual(['boundary'])
    expect(names(units(`import { render } from '@qatjs/core'\nrender(App, el, { foo: 1 })`))).toEqual([])
    expect(names(units(`import * as q from '@qatjs/core'`))).toEqual(['*'])
    expect(names(units(`export * from '@qatjs/core'`))).toEqual(['*'])
    // the renderer used directly: a method is its unit; as a value, every unit a method of it has —
    // never the whole core (no method of it reaches {for}, a transition, a boundary)
    expect(names(units(`import { dom } from '@qatjs/core'\ndom.setStyle(el, 'color', 'red')`))).toEqual(['style'])
    expect(names(units(`import { dom } from '@qatjs/core'\ndom.insert(p, dom.text('a')); dom.remove(n)`))).toEqual([])
    // (a renderer made from it is no use of a unit: what a flag removed is not in the copy either)
    expect(names(units(`import { dom, setRenderer } from '@qatjs/core'\nsetRenderer({ ...dom, text: (v) => dom.text(v), setStyle: (e, k, v) => dom.setStyle(e, k, v) })`))).toEqual(['style'])
    expect(names(units(`import { dom, setRenderer } from '@qatjs/core'\nsetRenderer(dom)`))).toEqual(['attr', 'class', 'events.delegated:*', 'events.direct', 'prop', 'style', 'svg'])
    expect(names(units(`import { dom } from '@qatjs/core'\ndom[name](el)`))).toEqual(['attr', 'class', 'events.delegated:*', 'events.direct', 'prop', 'style', 'svg'])
    expect(names(units(`const q = await import('@qatjs/core')`))).toEqual(['*'])
    expect(names(units(`import '@qatjs/core/deep/collections'`))).toEqual(['deep.collections'])
    // CommonJS: what require() returns is not followed — the full core (a call through it met a core without its unit)
    expect(names(units(`const q = require('@qatjs/core')\nq.on(el, 'click', f); q.attr(el, 'title', g)`))).toEqual(['*'])
    expect(names(units(`const { list } = require('@qatjs/core')\nlist(xs, (x, i) => i())`))).toEqual(['*'])
    expect(names(units(`const { fade } = module.require('@qatjs/core/transition')`))).toEqual(['*'])
    expect(decide(cat, units(`const q = require('@qatjs/core')`)).full).toBe(true)
    // (not a require of the core: nothing)
    expect(names(units(`const p = require.resolve('@qatjs/core'); const x = require('./@qatjs/core.js')`))).toEqual([])
    expect(names(units(`import { type Signal, signal } from '@qatjs/core'\nsignal(1)`, 'a.ts'))).toEqual([])
  })
})

describe('deciding', () => {
  it('flags follow the kept units; `needs` pull their unit in; the table holds the delegated types', () => {
    const t = decide(cat, [...units(`import { on, list } from '@qatjs/core'\non(a, 'click', f); on(a, 'input', g)\nlist(xs, (x) => x, (x) => x.id)`)])
    expect([...t.kept.keys()].sort()).toEqual(['core', 'events.delegated', 'list', 'list.key'])
    expect(t.define).toMatchObject({ __QAT_DELEGATE__: 'true', __QAT_LISTEN__: 'false', __QAT_LIST__: 'true', __QAT_LIST_KEY__: 'true', __QAT_LIST_INDEX__: 'false', __QAT_STYLE__: 'false', __QAT_EVENTS__: '"click|input"' })
    expect(t.uses).toEqual(['events.delegated:click', 'events.delegated:input', 'list', 'list.key'])
    // a unit known only from a remote's qat.json counts the same
    const u = decide(cat, usesFindings(['transition', 'events.delegated:*'], 'remote pay'))
    expect(u.define).toMatchObject({ __QAT_TRANSITION__: 'true', __QAT_DELEGATE__: 'true', __QAT_EVENTS__: '""' })
  })
  it('anything unfollowable is the full core', () => {
    const t = decide(cat, units(`import * as q from '@qatjs/core'`))
    expect(t.full).toBe(true)
    expect(t.removed).toEqual([])
    expect(Object.values(t.define).filter((v) => v === 'false')).toEqual([])
  })
})

/** a project outside the workspace packages (qat resolves from the toolchain's node_modules) */
function app(name: string, files: Record<string, string>) {
  const root = join(process.cwd(), 'packages/toolchain/test/.out', name)
  rmSync(root, { recursive: true, force: true })
  for (const [f, c] of Object.entries({ 'package.json': JSON.stringify({ name, private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }), 'index.html': '<!doctype html><html><head></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>', ...files })) {
    mkdirSync(join(root, f, '..'), { recursive: true })
    writeFileSync(join(root, f), c)
  }
  return root
}

describe('qatjs compress: the trimmed core', () => {
  it('a static landing page: ≤ 2 kB of core, no list, branch, events or binders; --analyze says why', async () => {
    const root = app('landing', {
      'src/main.js': `import { render } from '@qatjs/core'\nimport Landing from './landing.qx'\nrender(Landing, document.getElementById('app'))\n`,
      'src/landing.qx': `export default function Landing() {\n  return <main>\n    <h1>Qat</h1>\n    <p>Setup runs once.</p>\n    <a href="/docs">Docs</a>\n  </main>\n}\n`,
    })
    const logs: string[] = []
    const r = await compress({ root, log: (m: string) => logs.push(m), analyze: true })
    // (2001 B since an effect stopped by hand leaves its owner's list, D364: 10 B of room, D366)
    expect(r.core!.gzip).toBeLessThanOrEqual(2010)
    expect(r.core!.full).toBeGreaterThan(4000)
    expect(r.core!.removed).toEqual(expect.arrayContaining(['list', 'branch', 'events.delegated', 'events.direct', 'attr', 'class', 'style', 'svg', 'transition', 'boundary']))
    const text = logs.join('\n')
    expect(text).toMatch(/core units — core \d\.\d\d kB gzip \(the full core: 4\.\d\d kB\)/)
    expect(text).toMatch(/removed  list +nothing uses `\{for\}`/)
    const js = readFileSync(join(root, 'dist/assets', r.chunks.find((c) => c.entry)!.file), 'utf8')
    expect(js).not.toMatch(/composedPath|Int32Array|__QAT_/)
    expect(JSON.parse(readFileSync(join(root, 'dist/core.json'), 'utf8')).removed).toEqual(r.core!.removed)
  }, 30_000)

  it('an app: kept units name their syntax, file and line; the delegation table has its two types', async () => {
    const root = app('trim-app', {
      'src/main.js': `import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n`,
      'src/app.qx': `export default function App() {\n  let todos = state([{ id: 1, t: 'a' }])\n  let text = state('')\n  return <main>\n    <input bind:value={text} />\n    <button on:click={() => todos.push({ id: todos.length + 1, t: text })}>add</button>\n    <ul>{for (const t of todos)}<li key={t.id}>{t.t}</li>{/for}</ul>\n  </main>\n}\n`,
    })
    const logs: string[] = []
    const r = await compress({ root, log: (m: string) => logs.push(m), analyze: true })
    expect(r.core!.events).toEqual(['click', 'input'])
    expect(r.core!.units).toEqual(expect.arrayContaining(['list', 'list.key', 'prop', 'events.delegated', 'deep']))
    const text = logs.join('\n')
    expect(text).toMatch(/kept     list\.key +\{for\} with key=\{…\} at src\/app\.qx:7:\d+/)
    expect(text).toMatch(/kept     events\.delegated +on:input at src\/app\.qx:5:\d+ \(\+1 more\) — table: click, input/)
    expect(r.core!.gzip).toBeLessThan(r.core!.full)
    const js = r.chunks.map((c) => readFileSync(join(root, 'dist/assets', c.file), 'utf8')).join('\n')
    expect(js).toContain('^(click|input)$')
    expect(js).not.toContain('pointer')
  }, 30_000)

  it('--full-core keeps every unit', async () => {
    const root = app('landing-full', { 'src/main.js': `import { render, template } from '@qatjs/core'\nrender(() => template('<p>x</p>')(), document.body)\n` })
    const r = await compress({ root, log: null, fullCore: true })
    expect(r.core).toBeNull()
    const js = r.chunks.map((c) => readFileSync(join(root, 'dist/assets', c.file), 'utf8')).join('\n')
    expect(js).toContain('composedPath')
  }, 30_000)

  it('dev always loads the full core (dist/, not dist/units/)', async () => {
    const root = app('dev-core', { 'src/main.js': `import { signal } from '@qatjs/core'\n` })
    const { imports } = await importMap(root, scanPackages(root))
    expect(imports['@qatjs/core']).toMatch(/^\/@modules\/@qatjs\/core\/dist\/index\.js$/)
  })
})

describe('qatjs compress: federation', () => {
  const fed = (name: string, cfg: string, files: Record<string, string>) => app(name, { 'qat.federate.js': cfg, ...files })

  it('a remote writes `uses` into qat.json and shares the full core', async () => {
    const root = fed('fed-remote', `export default { name: 'pay', exposes: { './routes': './src/routes.js' } }`, {
      'src/routes.js': `import Page from './page.qx'\nexport default { '/': Page }\n`,
      'src/page.qx': `export default function Page() {\n  let n = state(0)\n  return <button on:click={() => n++} class:on={n > 0}>{n}</button>\n}\n`,
    })
    rmSync(join(root, 'index.html'))
    const r = await compress({ root, log: null })
    const m = JSON.parse(readFileSync(join(root, 'dist/qat.json'), 'utf8'))
    expect(m.uses).toEqual(['class', 'events.delegated:click'])
    expect(m.shared['@qatjs/core'].trimmed).toBeUndefined()
    expect(r.core!.note).toMatch(/remote shares the full core/)
  }, 30_000)

  it('a shell: the union of its own units and every remote’s `uses`; its shared qat names what it left out', async () => {
    const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ name: 'pay', framework: 'qat', exposes: {}, uses: ['class', 'events.delegated:keydown'] })))
    await new Promise<void>((done) => server.listen(0, 'localhost', done))
    const port = (server.address() as any).port
    try {
      const root = fed('fed-shell', `export default { name: 'shell', remotes: { pay: 'http://localhost:${port}/qat.json' } }`, {
        'src/main.js': `import { render, on, template } from '@qatjs/core'\nconst b = template('<button>x</button>')()\non(b, 'click', () => {})\nrender(() => b, document.body)\n`,
      })
      const r = await compress({ root, log: null })
      expect(r.core!.events).toEqual(['click', 'keydown'])
      expect(r.core!.units).toEqual(expect.arrayContaining(['class', 'events.delegated']))
      const m = JSON.parse(readFileSync(join(root, 'dist/qat.json'), 'utf8'))
      expect(m.shared['@qatjs/core'].trimmed).toEqual(expect.arrayContaining(['list', 'style', 'transition']))
      expect(m.shared['@qatjs/core'].trimmed).not.toContain('class')
      expect(m.shared['@qatjs/core'].events).toEqual(['click', 'keydown'])
      const html = readFileSync(join(root, 'dist/index.html'), 'utf8')
      expect(html).toContain('__qatFederate.checkUnits')
      expect(html).toContain('"trimmed":[')
    } finally {
      server.close()
    }
  }, 30_000)

  it('a shell whose remote cannot be read keeps the full core (and says why)', async () => {
    const root = fed('fed-shell-offline', `export default { name: 'shell', remotes: { pay: 'http://localhost:9/qat.json' } }`, {
      'src/main.js': `import { render, template } from '@qatjs/core'\nrender(() => template('<p>x</p>')(), document.body)\n`,
    })
    const r = await compress({ root, log: null })
    expect(r.core!.note).toMatch(/not trimmed: remote pay/)
    expect(r.core!.removed).toEqual([])
    expect(JSON.parse(readFileSync(join(root, 'dist/qat.json'), 'utf8')).shared['@qatjs/core'].trimmed).toBeUndefined()
  }, 30_000)
})

describe('--analyze text', () => {
  it('lists every unit once, kept or removed', () => {
    const t = decide(cat, units(`import { branch } from '@qatjs/core'\nbranch(() => 0, [])`, 'src/x.js'))
    const text = analysisText(cat, t, { size: 1800, fullSize: 4060 })
    for (const u of Object.keys(cat.units)) expect(text).toMatch(new RegExp(`(kept|removed) +${u.replace('.', '\\.')} `))
    expect(text).toMatch(/kept     branch +`\{if\}` \/ `\{switch\}` at src\/x\.js:2:1/)
  })
})
