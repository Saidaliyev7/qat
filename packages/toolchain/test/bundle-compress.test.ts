// `qatjs compress`, Phase 7b (additions §6.2.1), on copies of examples/shop:
// - the chunks Rolldown writes are the plan's (exact per-route sets);
// - module-level content addressing: chunks import stable names, the import map maps them to
//   hashed files, and an edit re-addresses only the chunk that holds the module;
// - incremental: the cache in node_modules/.qat/compress, --no-cache, safe to delete or damage;
// - deterministic: two fresh directories, the same bytes; proof.json and its verification;
// - report.json and the diff of a sample change, --fail-on.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { validate } from '@qatjs/schemas'
import { compress } from '../src/compress.js'
import { packageOf, verify } from '../src/bundle/graph.js'
import { diffReports, formatDiff } from '../src/bundle/report.js'
import { verifyProof } from '../src/bundle/proof.js'
import { keygen } from '../src/sign.js'
import { buildTwice } from '../../../scripts/ci/deterministic.mjs'

const repo = join(import.meta.dirname, '../../..')
const shop = join(repo, 'examples/shop')
const tmp = join(import.meta.dirname, '.out/bundle')
const bin = join(import.meta.dirname, '../bin/qatjs.js')

/** a copy of the shop (its packages linked) that a test may edit */
function copy(name: string) {
  const to = join(tmp, name)
  rmSync(to, { recursive: true, force: true })
  mkdirSync(to, { recursive: true })
  for (const e of readdirSync(shop)) if (!['node_modules', 'dist', 'test-results', '.out', 'playwright-report'].includes(e)) cpSync(join(shop, e), join(to, e), { recursive: true })
  // (each package linked, not node_modules itself: the copy keeps its own node_modules/.qat, the
  // incremental cache — shared, it raced with the tests that build the shop at the same time;
  // junctions: no symlink privilege needed on Windows, symlinks elsewhere)
  // (a scope, @qatjs, is a folder of links: each of its packages is linked to its real folder, one
  // link deep — a link to the scope's folder put two junctions in a row, which Rolldown's resolver
  // on Windows did not follow: the scoped packages were left unbundled, D233)
  mkdirSync(join(to, 'node_modules'))
  const link = (from: string, at: string) => symlinkSync(realpathSync(from), at, 'junction')
  for (const e of readdirSync(join(shop, 'node_modules'))) {
    if (e === '.qat') continue
    if (!e.startsWith('@')) link(join(shop, 'node_modules', e), join(to, 'node_modules', e))
    else {
      mkdirSync(join(to, 'node_modules', e))
      for (const p of readdirSync(join(shop, 'node_modules', e))) link(join(shop, 'node_modules', e, p), join(to, 'node_modules', e, p))
    }
  }
  // (these builds are about a build's own output: no earlier build kept — retention, D300, would keep
  // the chunks of the build before an edit; its own test is versions.test.ts)
  const pkg = JSON.parse(readFileSync(join(to, 'package.json'), 'utf8'))
  writeFileSync(join(to, 'package.json'), JSON.stringify({ ...pkg, qat: { ...pkg.qat, retain: 0 } }, null, 2) + '\n')
  return to
}
let edited = 0
const edit = (file: string, from: string, to: string) => {
  const text = readFileSync(file, 'utf8')
  expect(text).toContain(from)
  writeFileSync(file, text.replace(from, to))
  edited = Date.now()
}
const assets = (root: string) => new Set(readdirSync(join(root, 'dist/assets')).filter((f) => f.endsWith('.js')))

let app: string
let first: Awaited<ReturnType<typeof compress>>
beforeAll(async () => {
  app = copy('shop')
  edited = Date.now()
  first = await compress({ root: app, cache: false, log: null })
}, 60_000)
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

describe('exact per-route sets', () => {
  it('every module is placed by a rule, and the report says which', () => {
    // (compress keeps the plan on the result's report: every module with its chunk and rule)
    const modules = first.report.modules
    expect(Object.keys(modules).length).toBeGreaterThan(30)
    expect(new Set(Object.values(modules).map((m: any) => m.rule))).toEqual(new Set(['entry', 'split', 'own', 'merged', 'route-set', 'package']))
  })

  it('verify() reports a chunk holding two units or a unit split over two chunks', () => {
    const p: any = { units: [{ name: 'a' }, { name: 'b' }], placement: new Map([['x', { unit: 0 }], ['y', { unit: 1 }], ['z', { unit: 0 }]]) }
    expect(verify(p, [{ fileName: 'a.js', moduleIds: ['x', 'z'] }, { fileName: 'b.js', moduleIds: ['y'] }])).toEqual([])
    expect(verify(p, [{ fileName: 'a.js', moduleIds: ['x', 'y'] }, { fileName: 'c.js', moduleIds: ['z'] }]).length).toBe(2)
  })

  /** what packageOf says of @qatjs/form's entry, by its real path and by its path through the app's node_modules (Windows triage) */
  const probe = () => {
    const linked = join(app, 'node_modules/@qatjs/form/dist/index.js')
    const of = packageOf(app)
    return JSON.stringify({ real: [realpathSync(linked), of(realpathSync(linked))], linked: [linked, of(linked)], modules: Object.entries(first.report.modules).slice(0, 12), chunks: first.report.chunks.map((c: any) => [c.name, c.file, c.rule, c.modules]) })
  }
  it('each route lists its set; no route loads the form package but the two with a form', () => {
    const sets = Object.fromEntries(first.report.routes.map((r: any) => [r.path, r.chunks]))
    for (const [path, chunks] of Object.entries(sets) as [string, string[]][]) expect(chunks.includes('form.js'), `${path}: ${chunks.join(', ')} — packageOf: ${probe()}`).toBe(path === '/checkout' || path === '/contact')
  })
})

describe('module-level content addressing', () => {
  it('chunks import each other by stable names; the import map maps each to its hashed file', () => {
    const html = readFileSync(join(app, 'dist/index.html'), 'utf8')
    const map = JSON.parse(/<script type="importmap"[^>]*>(.*?)<\/script>/.exec(html)![1])
    const files = assets(app)
    for (const [from, to] of Object.entries(map.imports) as [string, string][]) {
      expect(from).toMatch(/^\/assets\/[\w.-]+\.js$/)
      expect(to).toMatch(/^\/assets\/[\w.-]+-[\w-]{8}\.js$/)
      expect(files.has(to.slice('/assets/'.length))).toBe(true)
      expect(map.integrity[to] ?? new RegExp(`${to}" integrity="sha384-`).exec(html)?.[0]).toBeTruthy()
    }
    // no chunk names another chunk by its hashed name
    const hashed = [...files]
    for (const f of hashed) {
      const code = readFileSync(join(app, 'dist/assets', f), 'utf8')
      for (const other of hashed) if (other !== f) expect(code.includes(other), `${f} names ${other}`).toBe(false)
    }
  })

  it('a leaf component edit re-addresses only the chunk that holds it', async () => {
    const before = assets(app)
    edit(join(app, 'src/components/review-count.qx'), 'class="badge"', 'class="badge count"')
    await compress({ root: app, log: null })
    const after = assets(app)
    const fresh = [...after].filter((f) => !before.has(f))
    expect(fresh.length).toBe(1)
    expect(fresh[0]).toMatch(/^list-/) // (review-count.qx is merged into the products list page)
    edit(join(app, 'src/components/review-count.qx'), 'class="badge count"', 'class="badge"')
    await compress({ root: app, log: null })
    expect(assets(app)).toEqual(before)
  })

  it('a dynamic import preloads its set through the import map', () => {
    const routes = [...assets(app)].find((f) => f.startsWith('routes-'))!
    const code = readFileSync(join(app, 'dist/assets', routes), 'utf8')
    expect(code).toMatch(/__qatP\(\[[\d,]+\],\(\)=>import\(`\.\/home\.js`\)\)/)
    expect(code).toContain('function __qatP(d,f){const t=[')
    expect(code).toContain('import.meta.resolve(')
  })
})

describe('incremental compress', () => {
  it('a build with no change compiles nothing; a one-file change compiles that file', async () => {
    const none = await compress({ root: app, log: null })
    expect(none.compiled).toBe(0)
    edit(join(app, 'src/pages/done.qx'), 'class="order"', 'class="order id"')
    const one = await compress({ root: app, log: null })
    expect(one.compiled).toBe(1)
    edit(join(app, 'src/pages/done.qx'), 'class="order id"', 'class="order"')
    await compress({ root: app, log: null })
  }, 30_000)

  it('--no-cache is a full build with the same output', async () => {
    const cached = readFileSync(join(app, 'dist/proof.json'), 'utf8')
    const full = await compress({ root: app, cache: false, log: null })
    expect(full.compiled).toBeGreaterThan(10)
    const files = (t: string) => JSON.parse(t).files
    const now = files(readFileSync(join(app, 'dist/proof.json'), 'utf8'))
    const was = files(cached)
    expect(Object.keys(now).filter((f) => now[f] !== was[f])).toEqual([])
    expect(readFileSync(join(app, 'dist/proof.json'), 'utf8')).toBe(cached)
  }, 30_000)

  it('the cache is safe to delete, or to damage, at any time', async () => {
    const proof = readFileSync(join(app, 'dist/proof.json'), 'utf8')
    rmSync(join(app, 'node_modules/.qat/compress'), { recursive: true, force: true })
    // (node_modules is the shop's, linked: its cache folder is the one removed)
    const a = await compress({ root: app, log: null })
    expect(a.compiled).toBeGreaterThan(10)
    expect(readFileSync(join(app, 'dist/proof.json'), 'utf8')).toBe(proof)
    writeFileSync(join(app, 'node_modules/.qat/compress/cache.bin'), 'not a cache')
    await compress({ root: app, log: null })
    expect(readFileSync(join(app, 'dist/proof.json'), 'utf8')).toBe(proof)
    // and a dist/ with a stale file is cleaned
    writeFileSync(join(app, 'dist/assets/stale-AAAAAAAA.js'), 'old')
    await compress({ root: app, log: null })
    expect(existsSync(join(app, 'dist/assets/stale-AAAAAAAA.js'))).toBe(false)
  }, 60_000)

  // (the incremental build reuses compile results, facts, sizes, the chunk plan and the trim
  // decision, and skips reading unchanged sources: what it writes must be a clean build's bytes)
  it.each([
    ['a leaf component', 'src/components/review-count.qx', 'class="badge"', 'class="badge count"'],
    ['a shared component (the shell, on every route)', 'src/layouts/shell.qx', 'Qat Shop\n        </a>', 'Qat Store\n        </a>'],
    ['a store', 'src/stores/cart.js', 'n + i.qty * i.price', 'n + i.price * i.qty'],
  ])('one edit to %s: the incremental output is byte-identical to a clean build', async (_, file, from, to) => {
    // (a source changed in the last 2 s is read again whatever its stat: the files are older than
    // that here, so the incremental build knows every one but the edited file by its stat)
    await new Promise((r) => setTimeout(r, Math.max(0, edited + 2100 - Date.now())))
    await compress({ root: app, cache: false, log: null })
    edit(join(app, file), from, to)
    try {
      const one = await compress({ root: app, log: null })
      // (a component is compiled again; a store is a plain module. A component 10a (f)'s plan gives
      // static props — review-count's — twice: as the plan reads its graph, then with its props
      // (D282); the shell is a layout, a route renders it: once)
      expect(one.compiled).toBe(file.endsWith('review-count.qx') ? 2 : file.endsWith('.qx') ? 1 : 0)
      expect(one.read).toBe(1)
      await compress({ root: app, out: 'dist-clean', cache: false, log: null })
      expect(treeDiff(join(app, 'dist'), join(app, 'dist-clean'))).toEqual([])
    } finally {
      edit(join(app, file), to, from)
      rmSync(join(app, 'dist-clean'), { recursive: true, force: true })
    }
    await compress({ root: app, log: null })
  }, 60_000)
})

describe('incremental compress: new chunks, the route table unchanged', () => {
  // (D248: the graph job read an unchanged route table it had not been sent when the chunks changed —
  // a module split out and shared by two pages — and the build failed with "Symbol(missing)")
  it('a module two pages start sharing: the incremental build succeeds, byte-identical to a clean one', async () => {
    await new Promise((r) => setTimeout(r, Math.max(0, edited + 2100 - Date.now())))
    await compress({ root: app, log: null })
    const lib = join(app, 'src/lib/stamp.js')
    mkdirSync(join(app, 'src/lib'), { recursive: true })
    writeFileSync(lib, "export const stamp = (s) => '#' + s\n")
    const uses = ['src/pages/done.qx', 'src/pages/contact.qx']
    const line = "import { Head } from '@qatjs/head'\n"
    const shared = line + "import { stamp } from '../lib/stamp.js'\nglobalThis.__stamp = stamp\n"
    for (const f of uses) edit(join(app, f), line, shared)
    try {
      await compress({ root: app, log: null })
      await compress({ root: app, out: 'dist-clean', cache: false, log: null })
      expect(treeDiff(join(app, 'dist'), join(app, 'dist-clean'))).toEqual([])
    } finally {
      for (const f of uses) edit(join(app, f), shared, line)
      rmSync(lib)
      rmSync(join(app, 'dist-clean'), { recursive: true, force: true })
    }
    await compress({ root: app, log: null })
  }, 90_000)
})

/** the files that differ between two folders (present in one only, or with other bytes) */
function treeDiff(a: string, b: string) {
  const list = (d: string, at = ''): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(join(d, e.name), at + e.name + '/') : [at + e.name]))
  const la = new Set(list(a))
  const lb = new Set(list(b))
  return [...[...la].filter((f) => !lb.has(f)).map((f) => `only in ${a}: ${f}`), ...[...lb].filter((f) => !la.has(f)).map((f) => `only in ${b}: ${f}`), ...[...la].filter((f) => lb.has(f) && !readFileSync(join(a, f)).equals(readFileSync(join(b, f)))).map((f) => `differs: ${f}`)]
}

describe('deterministic output', () => {
  it('two fresh directories, the same bytes (client, and server-rendered with prerendered pages)', () => {
    const client = buildTwice(shop)
    expect(client.problems).toEqual([])
    const before = process.env.QAT_MODE
    process.env.QAT_MODE = 'static'
    try {
      const statics = buildTwice(shop)
      expect(statics.problems).toEqual([])
      expect(statics.files).toBeGreaterThan(client.files)
    } finally {
      if (before === undefined) delete process.env.QAT_MODE
      else process.env.QAT_MODE = before
    }
  }, 180_000)

  it('proof.json lists every file; verifyProof finds a change, an addition, a removal; --sign signs it', async () => {
    const dist = join(app, 'dist')
    const proof = JSON.parse(readFileSync(join(dist, 'proof.json'), 'utf8'))
    expect(validate(proof, 'proof')).toEqual([])
    expect(proof.files['index.html']).toMatch(/^sha256-/)
    expect(proof.toolchain.name).toBe('@qatjs/toolchain')
    expect(verifyProof(dist)).toEqual({ valid: true, problems: [], signed: null })
    const html = readFileSync(join(dist, 'index.html'), 'utf8')
    writeFileSync(join(dist, 'index.html'), html + '<!-- x -->')
    writeFileSync(join(dist, 'extra.txt'), 'x')
    const r = verifyProof(dist)
    expect(r.valid).toBe(false)
    expect(r.problems).toEqual(['extra.txt: not in the proof (added after the build)', 'index.html: changed since the build'])
    // signed
    const keys = keygen()
    writeFileSync(join(tmp, 'k.pem'), keys.private)
    writeFileSync(join(tmp, 'k.pub.pem'), keys.public)
    await compress({ root: app, sign: join(tmp, 'k.pem'), log: null })
    const signed = JSON.parse(readFileSync(join(dist, 'proof.json'), 'utf8'))
    expect(signed.signature.alg).toBe('ed25519')
    expect(verifyProof(dist, { key: join(tmp, 'k.pub.pem') }).valid).toBe(true)
    expect(verifyProof(dist, { key: keygen().public }).problems).toEqual(['signature: signed by another key'])
    // the CLI: qatjs verify dist/proof.json
    expect(execFileSync(process.execPath, [bin, 'verify', join(dist, 'proof.json'), '--key', join(tmp, 'k.pub.pem')], { encoding: 'utf8' })).toMatch(/files match[\s\S]*signed by/)
  }, 60_000)
})

describe('report.json and the regression gate', () => {
  it('validates; each route has its set, sizes, units, dependencies, env names', () => {
    const report = JSON.parse(readFileSync(join(app, 'dist/report.json'), 'utf8'))
    expect(report.$schema).toBe('https://qat.dev/schema/report/v1.json')
    expect(report.version).toBe(1)
    expect(validate(report, 'report')).toEqual([])
    const detail = report.routes.find((r: any) => r.path === '/products/:id')
    expect(detail.chunks).toEqual(expect.arrayContaining(['main.js', 'qat.js', 'detail.js', 'catalog.js', 'shell.js']))
    expect(detail.units).toEqual(expect.arrayContaining(['core', 'branch', 'events.direct']))
    expect(detail.dependencies).toEqual(expect.arrayContaining([expect.stringMatching(/^@qatjs\/router@/), expect.stringMatching(/^@qatjs\/core@/)]))
    expect(report.totals.js).toBe(report.chunks.reduce((n: number, c: any) => n + c.gzip, 0))
  })

  it('a sample change: --compare shows the size delta, the unit it brings and the new dependency; --fail-on sets the verdict', async () => {
    const prev = join(tmp, 'prev-report.json')
    cpSync(join(app, 'dist/report.json'), prev)
    // the cart page starts to use <Portal> and @qatjs/form
    const cart = join(app, 'src/pages/cart.tsx')
    const text = readFileSync(cart, 'utf8')
    writeFileSync(join(app, 'src/sample.js'), `import { Portal } from '@qatjs/core/portal'\nimport { form } from '@qatjs/form'\nexport const sample = [Portal, form]\n`)
    writeFileSync(cart, `import { sample } from '../sample.js'\nexport const __sample = sample\n` + text)
    const r = await compress({ root: app, compare: prev, failOn: ['size', 'deps'], log: null })
    writeFileSync(cart, text)
    rmSync(join(app, 'src/sample.js'))
    expect(r.diff.sizes.find((s: any) => s.path === '/cart').delta).toBeGreaterThan(0)
    expect(r.diff.units.map((u: any) => u.unit)).toContain('portal')
    expect(r.diff.units.find((u: any) => u.unit === 'portal').bytes).toBeGreaterThan(0)
    expect(r.diff.dependencies.map((d: any) => d.dependency.replace(/@[^@]*$/, '')), JSON.stringify({ deps: r.diff.dependencies, routes: r.report?.routes?.find((x: any) => x.path === '/cart') })).toEqual(['@qatjs/form'])
    expect(r.failed).toEqual([expect.stringMatching(/^size: /), expect.stringMatching(/^deps: @qatjs\/form@/)])
    const md = formatDiff(r.diff, { markdown: true })

    expect(md).toContain('| `/cart` |')
    expect(md).toMatch(/this change brings `portal` into 1 route, \+[\d.]+ k?B each/)
    // and an unchanged build: no diff
    const same = diffReports(r.report, r.report)
    expect(same.changed).toBe(false)
    expect(formatDiff(same)).toBe('report: no change from the last build')
  }, 60_000)
})
