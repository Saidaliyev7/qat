// The program graph (additions §6.3, Phase 8 B1): the files' graphs joined (program-graph.js), in
// compress (dist/graph.json, the route slices) and in dev (.qat/graph.json, per transform).
//   - cross-file edges: a store field read in five components, an emit chain three levels deep,
//     `provide` in a layout and `inject` in a lazily loaded page, a federation expose and its shell;
//   - round-trip: written, read (@qatjs/graph), the same;
//   - incremental: dev's graph, made transform by transform (with edits, in any order), is the one
//     a full rebuild makes; compress's one-file build is its clean build's;
//   - stable ids: a no-op rebuild changes nothing; a file move changes its ids' path and nothing else;
//   - Windows: ids are made of `/` paths (path.win32 gives the same ids);
//   - slices: each route's ≤ 2 kB gzip, on examples/shop and the scale app.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import * as nodePath from 'node:path'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { diff, merge, readGraph } from '@qatjs/graph'
import { validate } from '@qatjs/schemas'
import { compile, compileRoutes, moduleGraph } from '@qatjs/compiler'
import { buildGraph, devGraph, graphBuilder, graphPath } from '../src/program-graph.js'
import { wanted } from '../src/bundle/program.js'
import { compress } from '../src/compress.js'
import { createTransformer } from '../src/transform.js'
import { loadEnv } from '../src/env.js'

const repo = join(import.meta.dirname, '../../..')
const bin = join(import.meta.dirname, '../bin/qatjs.js')
const out = join(import.meta.dirname, '.out/program-graph')
const qat = (args: string[]) => execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 << 20 })

/** the cross-file corpus: one app with each kind of edge that crosses files */
const APP: Record<string, string> = {
  'index.html': '<!doctype html><html><head><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
  'package.json': '{ "name": "graph-app", "private": true, "type": "module" }',
  'src/main.js': "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n",
  'src/routes.js': "import { layout, page, router } from '@qatjs/router'\nexport default router({\n  '/': layout('./layouts/main.qx', {\n    '/': page('./pages/home.qx'),\n    '/lazy': page('./pages/lazy.qx'),\n  }),\n})\n",
  'src/keys.js': "export const Theme = Symbol('theme')\nexport const Prefs = Symbol('prefs')\n",
  'src/prefs.js': "import { signal } from '@qatjs/core'\nexport const dark = signal(false)\n",
  'src/stores/cart.js': "import { store } from '@qatjs/store'\nexport const cart = store({\n  state: { items: [], open: false },\n  derived: { count: (s) => s.items.length },\n  actions: { add(s, x) { s.items.push(x) }, toggle(s) { s.open = !s.open } },\n})\n",
  'src/layouts/main.qx': "import { Prefs, Theme } from '../keys.js'\nimport { dark } from '../prefs.js'\nexport default function Main() {\n  provide(Theme, 'dark')\n  provide(Prefs, dark)\n  return <div class=\"main\"><qat-outlet /></div>\n}\n",
  'src/pages/lazy.qx': "import { Prefs, Theme } from '../keys.js'\nexport default function Lazy() {\n  const theme = inject(Theme)\n  const prefs = inject(Prefs)\n  return <p>{theme}{prefs}</p>\n}\n",
  'src/components/child.qx': "export default function Child() {\n  let emit = emits<{ pick: number }>()\n  return <button on:click={() => emit('pick', 1)}>pick</button>\n}\n",
  'src/components/parent.qx': "import Child from './child.qx'\nexport default function Parent() {\n  let emit = emits<{ pick: number }>()\n  return <Child on:pick={(v) => emit('pick', v)} />\n}\n",
  'src/components/grand.qx': "import Parent from './parent.qx'\nexport default function Grand() {\n  let last = state(0)\n  return <div><Parent on:pick={(v) => (last = v)} /><output>{last}</output></div>\n}\n",
  'src/pages/home.qx':
    "import { cart } from '../stores/cart.js'\nimport Grand from '../components/grand.qx'\n" +
    [1, 2, 3, 4, 5].map((i) => `import R${i} from '../components/r${i}.qx'`).join('\n') +
    "\nexport default function Home() {\n  return <main><Grand />" +
    [1, 2, 3, 4, 5].map((i) => `<R${i} />`).join('') +
    "<button on:click={() => cart.add(1)}>add</button></main>\n}\n",
  ...Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`src/components/r${i}.qx`, `import { cart } from '../stores/cart.js'\nexport default function R${i}() {\n  return <p>{cart.count} in cart ${i}</p>\n}\n`])),
}

/** a federation remote and its shell */
const REMOTE: Record<string, string> = {
  'package.json': '{ "name": "payments", "private": true, "type": "module" }',
  'qat.federate.js': "export default { name: 'payments', exposes: { './routes': './src/routes.js' } }\n",
  'src/routes.js': "import { page } from '@qatjs/router'\nexport default {\n  '/': page('./pages/pay.qx'),\n}\n",
  'src/pages/pay.qx': 'export default function Pay() {\n  let paid = state(false)\n  return <button on:click={() => (paid = true)}>{paid}</button>\n}\n',
}
const SHELL: Record<string, string> = {
  'index.html': APP['index.html'],
  'package.json': '{ "name": "shell", "private": true, "type": "module" }',
  'src/main.js': APP['src/main.js'],
  'src/routes.js': "import { page, router } from '@qatjs/router'\nimport { remote } from '@qatjs/federate'\nexport default router({\n  '/': page('./pages/home.qx'),\n  '/pay/**': remote('payments', './routes'),\n})\n",
  'src/pages/home.qx': 'export default function Home() {\n  return <p>shell</p>\n}\n',
}

const write = (dir: string, files: Record<string, string>) => {
  rmSync(dir, { recursive: true, force: true })
  for (const [f, t] of Object.entries(files)) mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), t)
  // (the app's @qatjs/store, installed: compress stops on an import nothing resolves, 14 D)
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  symlinkSync(join(import.meta.dirname, '../../store'), join(dir, 'node_modules/@qatjs/store'), 'junction')
  return dir
}

let app: string
beforeAll(() => {
  mkdirSync(out, { recursive: true })
  app = write(join(out, 'app'), APP)
})
afterAll(() => rmSync(join(out, 'moved'), { recursive: true, force: true }))

describe('cross-file edges, resolved', () => {
  let g: ReturnType<typeof readGraph>
  beforeAll(async () => {
    g = readGraph((await buildGraph(app)).text(), { validate: true })
  })
  it('a store field read in five components: five readers, its writer, and the handler calling the action', () => {
    const count = 'src/stores/cart.js#cart.count'
    expect(g.readers(count).sort()).toEqual([1, 2, 3, 4, 5].map((i) => `src/components/r${i}.qx#R${i}.<p>`))
    expect(g.out(count, 'reads').map((e) => e[2])).toEqual(['src/stores/cart.js#cart.items'])
    expect(g.writers('src/stores/cart.js#cart.items')).toEqual(['src/stores/cart.js#cart.add'])
    expect(g.node('src/pages/home.qx#Home.on:click<button>')?.calls).toEqual(['src/stores/cart.js#cart.add'])
    // (the store as a whole: every field's readers)
    expect(g.readers('src/stores/cart.js#cart')).toEqual(expect.arrayContaining(['src/components/r1.qx#R1.<p>', 'src/stores/cart.js#cart.count']))
  })
  it('an emit chain three levels deep: child → parent handler → parent emit → grand handler → state', () => {
    expect(g.out('src/components/child.qx#Child.emit:pick', 'emits').map((e) => e[2])).toEqual(['src/components/parent.qx#Parent.on:pick<Child>'])
    expect(g.node('src/components/parent.qx#Parent.on:pick<Child>')?.calls).toEqual(['src/components/parent.qx#Parent.emit:pick'])
    expect(g.out('src/components/parent.qx#Parent.emit:pick', 'emits').map((e) => e[2])).toEqual(['src/components/grand.qx#Grand.on:pick<Parent>'])
    const reach = g.reach('src/components/child.qx#Child.on:click<button>', { kinds: ['calls', 'emits', 'writes'] })
    expect([...reach]).toEqual(expect.arrayContaining(['src/components/grand.qx#Grand.on:pick<Parent>', 'src/components/grand.qx#Grand.last']))
  })
  it('provide in a layout, inject in a lazily loaded page: provides → injects across the split point', () => {
    expect(g.out('src/layouts/main.qx#Main.provide:Theme', 'provides').map((e) => e[2])).toEqual(['src/pages/lazy.qx#Lazy.inject:Theme'])
    expect(g.node('src/pages/lazy.qx#Lazy.inject:Theme')?.token).toBe('src/keys.js#Theme')
    // (9c B1: the inject reads the value provided — a module signal here; a literal provides no node)
    expect(g.out('src/pages/lazy.qx#Lazy.inject:Prefs', 'reads').map((e) => e[2])).toEqual(['src/prefs.js#dark'])
    expect(g.out('src/pages/lazy.qx#Lazy.inject:Theme', 'reads')).toEqual([])
    expect(g.out('src/routes.js#/lazy', 'renders').map((e) => e[2])).toEqual(['src/layouts/main.qx#Main', 'src/pages/lazy.qx#Lazy'])
  })
  it('a federation expose and the shell that mounts it: one graph when the two are merged', async () => {
    const remote = write(join(out, 'remote'), REMOTE)
    const shell = write(join(out, 'shell'), SHELL)
    const r = readGraph((await buildGraph(remote, { name: 'payments', exposes: { './routes': 'src/routes.js' } })).text(), { validate: true })
    const s = readGraph((await buildGraph(shell, { remotes: ['payments'] })).text(), { validate: true })
    const target = 'payments:qat.federate.js#./routes'
    expect(s.out('src/routes.js#/pay/**', 'imports').map((e) => e[2])).toEqual([target])
    expect(s.node(target)?.kind).toBe('remote')
    const m = merge(s, r)
    expect(m.node(target)?.kind).toBe('expose')
    expect(m.out(target, 'imports').map((e) => e[2])).toEqual(['payments:src/routes.js'])
    expect([...m.reach('src/routes.js#/pay/**')]).toEqual(expect.arrayContaining(['payments:src/pages/pay.qx#Pay', 'payments:src/pages/pay.qx#Pay.paid']))
  })
})

describe('the file', () => {
  it('round-trip: written, read, the same; it validates against the graph schema', async () => {
    const text = (await buildGraph(app)).text()
    const json = JSON.parse(text)
    expect(validate(json)).toEqual([])
    expect(readGraph(text).toJSON()).toEqual(json)
    expect(readGraph(JSON.stringify(readGraph(text).toJSON())).toJSON()).toEqual(json)
    expect(json.counts).toEqual({ nodes: json.nodes.length, edges: json.edges.length })
  })
  it('stable ids: a no-op rebuild is byte-identical', async () => {
    expect((await buildGraph(app)).text()).toBe((await buildGraph(app)).text())
  })
  it('a file move changes the path part of its ids, and nothing else', async () => {
    const moved = write(join(out, 'moved'), APP)
    mkdirSync(join(moved, 'src/widgets'), { recursive: true })
    renameSync(join(moved, 'src/components/r1.qx'), join(moved, 'src/widgets/r1.qx'))
    writeFileSync(join(moved, 'src/pages/home.qx'), APP['src/pages/home.qx'].replace("'../components/r1.qx'", "'../widgets/r1.qx'"))
    const a = readGraph((await buildGraph(app)).text())
    const b = readGraph((await buildGraph(moved)).text())
    const from = 'src/components/r1.qx'
    const to = 'src/widgets/r1.qx'
    const rename = (x: string) => (x === from || x.startsWith(from + '#') ? to + x.slice(from.length) : x)
    // the moved file's ids: the same declarations, the new path
    expect(b.nodes.filter((n) => n.id.startsWith(to)).map((n) => n.id)).toEqual(a.nodes.filter((n) => n.id.startsWith(from)).map((n) => rename(n.id)))
    // every id and edge: the same, renamed
    expect(new Set(b.nodes.map((n) => n.id))).toEqual(new Set(a.nodes.map((n) => rename(n.id))))
    expect(new Set(b.edges.map((e) => e.join(' ')))).toEqual(new Set(a.edges.map((e) => e.map(rename).join(' '))))
    // what diff() sees: the moved file's nodes removed and added, and nothing changed but spans in its importer
    const d = diff(a, b)
    expect(d.nodes.removed.every((x) => x.startsWith(from))).toBe(true)
    expect(d.nodes.added.every((x) => x.startsWith(to))).toBe(true)
    expect(d.nodes.changed.every((c) => c.id.startsWith('src/pages/home.qx') && c.fields.every((f) => f === 'span'))).toBe(true)
  })
  it('Windows: the same ids from `\\` paths, either drive-letter case (path.win32)', () => {
    const w = nodePath.win32
    expect(graphPath('C:\\app', 'C:\\app\\src\\pages\\home.qx', w)).toBe('src/pages/home.qx')
    expect(graphPath('C:\\app', 'c:\\app\\src\\pages\\home.qx', w)).toBe('src/pages/home.qx')
    expect(graphPath('C:\\app', 'C:/app/src/pages/home.qx', w)).toBe('src/pages/home.qx')
    expect(graphPath('C:\\app', 'C:\\app2\\x.qx', w)).toBe(null)
    expect(graphPath('C:\\app', 'C:\\app\\node_modules\\qat\\x.js', w)).toBe(null)
    // the same files under a Windows root and a POSIX root: the same graph, byte for byte
    const files = Object.keys(APP).filter((f) => /\.(qx|js)$/.test(f))
    const make = (root: string, path: typeof nodePath.posix) => {
      const b = graphBuilder({ root: '/', exists: (f) => files.includes(f) })
      for (const f of files) {
        const abs = path.join(root, ...f.split('/'))
        const rel = graphPath(root, abs, path)!
        const text = APP[f]
        b.set(rel, /routes\.js$/.test(f) ? compileRoutes(text, { filename: f, program: true }).program! : f.endsWith('.qx') ? compile(text, { filename: f, program: true }).meta.program! : moduleGraph(f, text)!)
      }
      return b.text()
    }
    expect(make('C:\\Users\\me\\app', nodePath.win32 as any)).toBe(make('/home/me/app', nodePath.posix))
  })
})

describe('incremental, never a full rebuild: the result is the full rebuild', () => {
  it('dev: transform by transform, in any order, with edits and a removal, is the full rebuild', async () => {
    const dir = write(join(out, 'dev'), APP)
    const files = Object.keys(APP).filter((f) => /\.(qx|js)$/.test(f)).map((f) => join(dir, f))
    const env = loadEnv(dir, 'development', { command: 'serve' })
    const tx = createTransformer({ root: dir, env, hmr: true })
    const graph = devGraph(dir)
    tx.onProgram = (f: string, g: any) => graph.update(f, g)
    // (a shuffled order, deterministic)
    const order = [...files].sort((a, b) => ((a.length * 7919) % 13) - ((b.length * 7919) % 13) || (a < b ? -1 : 1))
    for (const f of order) await tx.transform(f)
    const edit = (f: string, from: string, to: string) => {
      const p = join(dir, f)
      writeFileSync(p, readFileSync(p, 'utf8').replace(from, to))
      // (a new mtime: the transformer's cache sees the change)
      const t = statSync(p).mtimeMs / 1000 + 5
      utimesSync(p, t, t)
      tx.invalidate(p)
    }
    edit('src/components/r3.qx', '{cart.count} in cart', '<b>{cart.count}</b> in the cart')
    await tx.transform(join(dir, 'src/components/r3.qx'))
    edit('src/stores/cart.js', 'open: false', 'open: false, note: null')
    await tx.transform(join(dir, 'src/stores/cart.js'))
    // (a file that leaves the app and comes back: dev's watcher invalidates it, the next request transforms it)
    graph.update(join(dir, 'src/components/r5.qx'), null)
    tx.invalidate(join(dir, 'src/components/r5.qx'))
    await tx.transform(join(dir, 'src/components/r5.qx'))
    graph.flush()
    const incremental = readFileSync(join(dir, '.qat/graph.json'), 'utf8')
    const full = (await buildGraph(dir, { files })).text()
    expect(incremental).toBe(full)
    expect(JSON.parse(incremental).nodes.some((n: any) => n.id === 'src/stores/cart.js#cart.note')).toBe(true)
  })
  it('the builder: segments replaced one at a time give the text a fresh builder gives', () => {
    const files = Object.keys(APP).filter((f) => /\.(qx|js)$/.test(f))
    const frag = (f: string, text = APP[f]) => (/routes\.js$/.test(f) ? compileRoutes(text, { filename: f, program: true }).program! : f.endsWith('.qx') ? compile(text, { filename: f, program: true }).meta.program! : moduleGraph(f, text)!)
    const exists = (f: string) => files.includes(f)
    const a = graphBuilder({ root: '/x', exists })
    for (const f of [...files].reverse()) a.set(f, frag(f))
    a.text()
    a.set('src/components/child.qx', frag('src/components/child.qx', APP['src/components/child.qx'].replace("'pick', 1", "'pick', 2")))
    a.remove('src/components/r2.qx')
    a.text()
    a.set('src/components/r2.qx', frag('src/components/r2.qx'))
    const b = graphBuilder({ root: '/x', exists })
    for (const f of files) b.set(f, frag(f))
    b.set('src/components/child.qx', frag('src/components/child.qx', APP['src/components/child.qx'].replace("'pick', 1", "'pick', 2")))
    expect(a.text()).toBe(b.text())
  })
})

describe('compress: dist/graph.json and the route slices', () => {
  let shop: string
  beforeAll(() => {
    shop = join(out, 'shop')
    rmSync(shop, { recursive: true, force: true })
    cpSync(join(repo, 'examples/shop'), shop, { recursive: true, filter: (s) => !/[\\/](dist|test-results|playwright-report|\.out|e2e)$/.test(s) })
    rmSync(join(shop, 'node_modules'), { recursive: true, force: true })
    // (links made absolute: as written, `../../../../packages/x` points nowhere from the copy, and
    // compress now stops on an import nothing resolves — the build had left them bare, 14 D)
    cpSync(join(repo, 'examples/shop/node_modules'), join(shop, 'node_modules'), { recursive: true, verbatimSymlinks: false })
  })
  const sizes = (dist: string) => {
    const dir = join(dist, 'graph/routes')
    const files: string[] = []
    const walk = (d: string) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(d, e.name)) : files.push(join(d, e.name))))
    walk(dir)
    return files.map((f) => ({ file: f, json: JSON.parse(readFileSync(f, 'utf8')), gzip: gzipSync(readFileSync(f)).length }))
  }
  it('the shop: graph.json, a slice per route ≤ 2 kB gzip, a part per chunk; all valid', () => {
    qat(['compress', shop, '--no-cache'])
    const g = JSON.parse(readFileSync(join(shop, 'dist/graph.json'), 'utf8'))
    expect(validate(g)).toEqual([])
    const routes = g.nodes.filter((n: any) => n.kind === 'route').map((n: any) => n.id)
    const slices = sizes(join(shop, 'dist'))
    expect(slices.map((s) => s.json.slice).sort()).toEqual([...routes].sort())
    for (const s of slices) {
      expect(validate(s.json)).toEqual([])
      expect(s.gzip).toBeLessThanOrEqual(2000)
      // (a slice names its chunks only, D207: no hashed file in it)
      for (const n of s.json.nodes.filter((n: any) => n.kind === 'chunk')) expect(n).toEqual({ id: n.id, kind: 'chunk' })
    }
    // (the index, the one unhashed file: every route's slice and every chunk's part by its hashed name)
    const index = JSON.parse(readFileSync(join(shop, 'dist/graph/index.json'), 'utf8'))
    expect(validate(index)).toEqual([])
    expect(index.$schema).toBe('https://qat.dev/schema/graph/v2.json')
    expect(index.slice).toBe('index')
    const indexRoutes = index.nodes.filter((n: any) => n.kind === 'route')
    const indexChunks = index.nodes.filter((n: any) => n.kind === 'chunk')
    expect(indexRoutes.length + indexChunks.length).toBe(index.nodes.length)
    expect(indexRoutes.map((n: any) => n.id).sort()).toEqual([...routes].sort())
    for (const n of indexRoutes) {
      expect(n.file).toMatch(/^graph\/routes\/.+-[\w-]{8}\.json$/)
      expect(JSON.parse(readFileSync(join(shop, 'dist', n.file), 'utf8')).slice).toBe(n.id)
    }
    // (each chunk to its part's hashed file, and the file holds that chunk; every slice's chunk is in it)
    expect(indexChunks.map((n: any) => n.file).sort()).toEqual(readdirSync(join(shop, 'dist/graph/chunks')).map((c) => 'graph/chunks/' + c).sort())
    for (const n of indexChunks) {
      expect(n.file).toMatch(new RegExp(`^graph/chunks/${n.id.slice(6).replace(/[~.]/g, '\\$&')}-[\\w-]{8}\\.json$`))
      expect(JSON.parse(readFileSync(join(shop, 'dist', n.file), 'utf8')).slice).toBe(n.id)
    }
    const mapped = new Set(indexChunks.map((n: any) => n.id))
    for (const s of slices) for (const n of s.json.nodes.filter((n: any) => n.kind === 'chunk')) expect(mapped.has(n.id)).toBe(true)
    // (a part's and a slice's name is its content's hash)
    for (const f of [...readdirSync(join(shop, 'dist/graph/chunks')).map((c) => 'graph/chunks/' + c), ...indexRoutes.map((n: any) => n.file)]) {
      const text = readFileSync(join(shop, 'dist', f))
      expect(f.endsWith('-' + createHash('sha256').update(text).digest('base64url').slice(0, 8) + '.json')).toBe(true)
    }
    // (every chunk's part, and the route → chunk and chunk → chunk edges in graph.json)
    expect(g.edges.some((e: any) => e[1] === 'chunk')).toBe(true)
    expect(g.nodes.filter((n: any) => n.kind === 'chunk').length).toBe(readdirSync(join(shop, 'dist/graph/chunks')).length)
    // (proof.json lists them all, and verifies)
    expect(qat(['verify', join(shop, 'dist/proof.json')])).toMatch(/valid/)
  })
  it('a one-file build after an edit is byte-identical to a clean build (graph.json and every slice)', () => {
    qat(['compress', shop])
    const f = join(shop, 'src/pages/checkout.qx')
    const text = readFileSync(f, 'utf8')
    writeFileSync(f, text.replace("<h1>{t('checkout.heading')}</h1>", "<h1>{t('checkout.heading')}</h1>\n      <p class=\"hint\">{f.submitting}</p>"))
    try {
      qat(['compress', shop])
      const snap = (d: string) => Object.fromEntries([join(d, 'graph.json'), join(d, 'graph/index.json'), ...sizes(d).map((s) => s.file), ...readdirSync(join(d, 'graph/chunks')).map((c) => join(d, 'graph/chunks', c))].map((p) => [p.slice(d.length).replaceAll('\\', '/'), readFileSync(p, 'utf8')]))
      const incremental = snap(join(shop, 'dist'))
      expect(incremental['/graph.json']).toMatch(/Checkout\.<p>/)
      qat(['compress', shop, '--no-cache', '--out', 'dist-clean'])
      expect(snap(join(shop, 'dist-clean'))).toEqual(incremental)
    } finally {
      writeFileSync(f, text)
    }
  })
  it('parts follow the JS chunks: an edit renames the parts it changes and rewrites the index, no slice (D207); the old files are pruned', () => {
    qat(['compress', shop])
    const list = (d: string) => readdirSync(join(shop, 'dist/graph', d)).sort()
    const routeFiles = () => (readdirSync(join(shop, 'dist/graph/routes'), { recursive: true }) as string[]).filter((x) => String(x).endsWith('.json')).sort()
    const stamp = () => Object.fromEntries(routeFiles().map((f) => [f, statSync(join(shop, 'dist/graph/routes', f)).mtimeMs]))
    const before = { chunks: list('chunks'), index: JSON.parse(readFileSync(join(shop, 'dist/graph/index.json'), 'utf8')), routes: stamp() }
    const sliceOf = (index: any, path: string) => index.nodes.find((n: any) => n.path === path).file
    const partOf = (index: any, chunk: string) => index.nodes.find((n: any) => n.id === chunk).file
    const f = join(shop, 'src/pages/checkout.qx')
    const text = readFileSync(f, 'utf8')
    writeFileSync(f, text.replace("<h1>{t('checkout.heading')}</h1>", "<h1>{t('checkout.heading')}</h1>\n      <p class=\"hint\">{f.submitting}</p>"))
    try {
      qat(['compress', shop])
      const after = { chunks: list('chunks'), index: JSON.parse(readFileSync(join(shop, 'dist/graph/index.json'), 'utf8')) }
      const gone = before.chunks.filter((c) => !after.chunks.includes(c))
      const added = after.chunks.filter((c) => !before.chunks.includes(c))
      // (one part renamed: the checkout chunk's; every other keeps its name and its bytes)
      expect(gone).toHaveLength(1)
      expect(added).toHaveLength(1)
      expect(added[0].replace(/-[\w-]{8}\.json$/, '')).toBe(gone[0].replace(/-[\w-]{8}\.json$/, ''))
      // (the index maps the chunk to the new part; every slice keeps its name and is not written again)
      const chunk = 'chunk:' + added[0].replace(/-[\w-]{8}\.json$/, '')
      expect(partOf(after.index, chunk)).toBe('graph/chunks/' + added[0])
      expect(partOf(before.index, chunk)).toBe('graph/chunks/' + gone[0])
      expect(sliceOf(after.index, '/checkout')).toBe(sliceOf(before.index, '/checkout'))
      expect(sliceOf(after.index, '/')).toBe(sliceOf(before.index, '/'))
      expect(stamp()).toEqual(before.routes)
      // (what the last build wrote and this one does not name is gone, as in assets/; proof.json agrees)
      expect(existsSync(join(shop, 'dist/graph/chunks', gone[0]))).toBe(false)
      expect(routeFiles().length).toBe(after.index.nodes.filter((n: any) => n.kind === 'route').length)
      expect(qat(['verify', join(shop, 'dist/proof.json')])).toMatch(/valid/)
    } finally {
      writeFileSync(f, text)
    }
  })
  it('graph/index.json is served as manifest.json is (no-cache, never precached), its parts and slices as the hashed chunks are (D207)', async () => {
    qat(['compress', shop, '--pwa', '--out', 'dist-pwa'])
    const dist = join(shop, 'dist-pwa')
    const index = JSON.parse(readFileSync(join(dist, 'graph/index.json'), 'utf8'))
    const part = index.nodes.find((n: any) => n.kind === 'chunk').file
    const slice = index.nodes.find((n: any) => n.kind === 'route').file
    const { preview } = await import('../src/preview.js')
    const { serveStatic } = await import('@qatjs/server/node')
    const node = serveStatic(dist)
    const server = await preview({ root: shop, out: 'dist-pwa', port: 0, log: null })
    try {
      for (const [path, cache] of [
        ['/manifest.json', 'no-cache'],
        ['/graph/index.json', 'no-cache'],
        ['/' + part, 'public, max-age=31536000, immutable'],
        ['/' + slice, 'public, max-age=31536000, immutable'],
      ]) {
        // (qatjs preview, and the node adapter's static files)
        expect([path, (await fetch(server.url + path)).headers.get('cache-control')]).toEqual([path, cache])
        expect([path, (await node(new Request('http://x' + path)))?.headers.get('cache-control')]).toEqual([path, cache])
      }
    } finally {
      await server.close()
    }
    // (the service worker precaches neither, and caches graph/ as it caches manifest.json: not at all)
    const precache = JSON.parse(/const PRECACHE = (\[.*?\])\.map/.exec(readFileSync(join(dist, 'sw.js'), 'utf8'))![1])
    expect(precache.filter((u: string) => /manifest\.json|graph/.test(u))).toEqual([])
  })
  it('dev-only code never reaches dist/: no HMR client, no __qat, no .qat path', () => {
    qat(['compress', shop])
    for (const f of readdirSync(join(shop, 'dist/assets')).filter((f) => f.endsWith('.js'))) expect(readFileSync(join(shop, 'dist/assets', f), 'utf8')).not.toMatch(/@qatjs\/hmr|__qat_dev|\.qat\/graph|graphId/)
  })
  it('qatjs graph: a neighborhood as a table and as Mermaid, from dist/graph.json', () => {
    const table = qat(['graph', shop, '--component', 'Checkout'])
    expect(table).toMatch(/^component\s+src\/pages\/checkout\.qx#Checkout:\d+:\d+/m)
    expect(table).toMatch(/calls\s+src\/pages\/checkout\.qx#Checkout\.on:submit<form>\s+→ src\/stores\/cart\.js#cart\.clear/)
    const mermaid = qat(['graph', shop, '--signal', 'cart.items', '--mermaid'])
    expect(mermaid.split('\n')[0]).toBe('graph LR')
    expect(mermaid).toMatch(/-->\|writes\|/)
    const route = JSON.parse(qat(['graph', shop, '--route', '/checkout', '--json']))
    expect(route.nodes[0].id).toBe('src/routes.js#/checkout')
    expect(qat(['graph', shop])).toMatch(/\d+ nodes, \d+ edges/)
  })
})

describe('the worker gets only the graphs it reads (D198)', () => {
  const g = (imports: string[], reexports: string[] = []) => JSON.stringify({ nodes: [], edges: [], exports: {}, imports: imports.map((spec) => ({ spec })), reexports: reexports.map((spec) => ({ name: '*', spec })) })
  const mods: [string, { text: () => string; fresh?: boolean }, string][] = [
    ['src/pages/a.qx', { text: () => g(['../stores/cart.js', '../lib/index.js', '@qatjs/core']), fresh: true }, 'k1'],
    ['src/stores/cart.js', { text: () => g(['./other.js']), fresh: false }, 'k2'],
    ['src/lib/index.js', { text: () => g([], ['./deep.js']), fresh: false }, 'k3'],
    ['src/lib/deep.js', { text: () => g(['./never.js']), fresh: false }, 'k4'],
    ['src/stores/other.js', { text: () => g([]), fresh: false }, 'k5'],
    ['src/pages/b.qx', { text: () => g([]), fresh: false }, 'k6'],
  ]
  const last = new Map(mods.map(([rel, , key]) => [rel, key]))
  it('the changed files, what they import, and the re-exports those follow; nothing else', () => {
    expect([...wanted(mods, last)].sort()).toEqual(['src/lib/deep.js', 'src/lib/index.js', 'src/pages/a.qx', 'src/stores/cart.js'])
  })
  it('a file of other content than the last graph build read (an undo the compile cache had) counts as changed', () => {
    const undo = mods.map((m) => (m[0] === 'src/pages/a.qx' ? ([m[0], { ...m[1], fresh: false }, m[2]] as (typeof mods)[number]) : m))
    expect(wanted(undo, last).size).toBe(0)
    expect([...wanted(undo, new Map([...last, ['src/pages/b.qx', 'old']]))]).toEqual(['src/pages/b.qx'])
  })
})

describe('a store edit that keeps its interface: no cross-file join (Phase 8 close-out)', () => {
  // (the cross-file corpus, compressed: cart.js is read by five components and written by home's handler)
  let dir: string
  const store = () => join(dir, 'src/stores/cart.js')
  const snap = (d: string) => {
    const files: string[] = [join(d, 'graph.json')]
    const walk = (x: string) => readdirSync(x, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(x, e.name)) : files.push(join(x, e.name))))
    walk(join(d, 'graph'))
    return Object.fromEntries(files.map((p) => [p.slice(d.length).replaceAll('\\', '/'), readFileSync(p, 'utf8')]))
  }
  const clean = async () => {
    rmSync(join(dir, 'dist-clean'), { recursive: true, force: true })
    await compress({ root: dir, out: 'dist-clean', cache: false, log: null })
    return snap(join(dir, 'dist-clean'))
  }
  beforeAll(async () => {
    dir = write(join(out, 'respan'), APP)
    await compress({ root: dir, log: null })
  })
  it('a new initial value (only spans move): the last segment with new spans, nothing joined, the clean build byte for byte', async () => {
    const text = readFileSync(store(), 'utf8')
    const before = snap(join(dir, 'dist'))['/graph.json']
    writeFileSync(store(), text.replace('items: []', 'items: [ ]'))
    try {
      const r = await compress({ root: dir, log: null })
      expect(r.graph?.respanned).toEqual(['src/stores/cart.js'])
      expect(r.graph?.remade).toEqual([])
      const incremental = snap(join(dir, 'dist'))
      // (the store's nodes carry the new spans)
      expect(incremental['/graph.json']).not.toEqual(before)
      expect(await clean()).toEqual(incremental)
    } finally {
      writeFileSync(store(), text)
      await compress({ root: dir, log: null })
    }
  })
  it('a field added (its interface changed): the store and the segments that read it are joined again, the clean build byte for byte', async () => {
    const text = readFileSync(store(), 'utf8')
    writeFileSync(store(), text.replace('open: false', 'open: false, note: 1'))
    try {
      const r = await compress({ root: dir, log: null })
      expect(r.graph?.respanned).toEqual([])
      expect(r.graph?.remade).toContain('src/stores/cart.js')
      for (const i of [1, 2, 3, 4, 5]) expect(r.graph?.remade).toContain(`src/components/r${i}.qx`)
      expect(r.graph?.remade).toContain('src/pages/home.qx')
      const incremental = snap(join(dir, 'dist'))
      expect(incremental['/graph.json']).toMatch(/cart\.note/)
      expect(await clean()).toEqual(incremental)
    } finally {
      writeFileSync(store(), text)
      await compress({ root: dir, log: null })
    }
  })
  it('an action that writes another field (the same interface, another shape): made again, not respanned, the clean build byte for byte', async () => {
    const text = readFileSync(store(), 'utf8')
    writeFileSync(store(), text.replace('toggle(s) { s.open = !s.open }', 'toggle(s) { s.items = [] }'))
    try {
      const r = await compress({ root: dir, log: null })
      expect(r.graph?.respanned).toEqual([])
      expect(r.graph?.remade).toEqual(['src/stores/cart.js'])
      expect(await clean()).toEqual(snap(join(dir, 'dist')))
    } finally {
      writeFileSync(store(), text)
      await compress({ root: dir, log: null })
    }
  })
  it('a clean build into an old dist/ removes only what it does not write there', async () => {
    writeFileSync(join(dir, 'dist/graph/chunks/stale-AAAAAAAA.json'), '{}')
    mkdirSync(join(dir, 'dist/graph/routes/gone'), { recursive: true })
    writeFileSync(join(dir, 'dist/graph/routes/gone/x-AAAAAAAA.json'), '{}')
    await compress({ root: dir, cache: false, log: null })
    expect(existsSync(join(dir, 'dist/graph/chunks/stale-AAAAAAAA.json'))).toBe(false)
    expect(existsSync(join(dir, 'dist/graph/routes/gone'))).toBe(false)
    expect(await clean()).toEqual(snap(join(dir, 'dist')))
    expect(qat(['verify', join(dir, 'dist/proof.json')])).toMatch(/valid/)
  })
})

describe('the scale app: route slices ≤ 2 kB gzip', () => {
  it('300 components, 60 routes (every route reaches the whole component tree)', () => {
    const scale = join(repo, 'benchmarks/scale')
    execFileSync(process.execPath, [join(scale, 'generate.js'), '--routes', '60', '--out', 'app-graph-test'], { stdio: 'ignore' })
    const dir = join(scale, 'app-graph-test')
    try {
      qat(['compress', dir, '--no-cache'])
      const dist = join(dir, 'dist')
      const files: string[] = []
      const walk = (d: string) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(d, e.name)) : files.push(join(d, e.name))))
      walk(join(dist, 'graph/routes'))
      expect(files.length).toBe(61)
      const gz = files.map((f) => gzipSync(readFileSync(f)).length).sort((a, b) => a - b)
      expect(gz[gz.length - 1]).toBeLessThanOrEqual(2000)
      const g = JSON.parse(readFileSync(join(dist, 'graph.json'), 'utf8'))
      expect(g.counts.nodes).toBeGreaterThan(10000)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
