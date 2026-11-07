// 10b B2, D287: static() at build — the corpus the prompt names (a menu from routes, an i18n table, a
// config object, a value no literal can be, a branch it folds), its 5 s cap, its cache.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { compile } from '@qatjs/compiler'
import { runStatics, withStatics } from '../src/static-eval.js'

const ws = join(import.meta.dirname, '.out/static-eval')
const write = (f: string, text: string) => (mkdirSync(dirname(join(ws, f)), { recursive: true }), writeFileSync(join(ws, f), text))
const build = (f: string, src: string) => {
  write(f, src)
  return withStatics(join(ws, f), (statics) => compile(src, { filename: join(ws, f), statics }), { root: ws })
}

beforeAll(() => {
  rmSync(ws, { recursive: true, force: true })
  write('package.json', '{ "name": "static-eval-app", "type": "module" }')
  write('src/routes.js', "export const routes = [{ path: '/', title: 'Home', nav: true }, { path: '/cart', title: 'Cart', nav: true }, { path: '/admin', title: 'Admin', nav: false }]\n")
  write('src/menu.js', 'export const buildMenu = (routes) => routes.filter((r) => r.nav).map((r) => ({ href: r.path, label: r.title }))\n')
  write('src/words.json', '{ "en": { "hello": "Hello" }, "az": { "hello": "Salam" } }')
})

describe('static() at build (the corpus)', () => {
  it('a menu from routes: the literal in place, the imports gone', async () => {
    const r = await build('src/nav.qx', "import { routes } from './routes.js'\nimport { buildMenu } from './menu.js'\nexport default function Nav() {\n  let menu = static(() => buildMenu(routes))\n  return <nav>{for (const m of menu)}<a key={m.href} href={m.href}>{m.label}</a>{/for}</nav>\n}\n")
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(r.code).toContain('const menu = ([{ "href": "/", "label": "Home" }, { "href": "/cart", "label": "Cart" }])')
    expect(r.code).not.toMatch(/routes\.js|menu\.js/)
  })
  it('an i18n table: a Map, from JSON', async () => {
    const r = await build('src/hello.qx', "import words from './words.json'\nexport default function Hello() {\n  const table = static(() => new Map(Object.entries(words).map(([l, w]) => [l, w.hello])))\n  return <p>{table.get('az')}</p>\n}\n")
    expect(r.code).toContain('const table = (new Map([["en", "Hello"], ["az", "Salam"]]))')
  })
  it('a config object: a Date, a Set, a typed array, numbers JSON cannot write', async () => {
    const r = await build('src/config.qx', "export default function C() {\n  const cfg = static(() => ({ at: new Date(0), tags: new Set(['a']), bytes: new Uint8Array([1, 2]), none: NaN, far: -Infinity }))\n  return <p>{cfg.tags.size}</p>\n}\n")
    expect(r.code).toContain('({ "at": new Date(0), "tags": new Set(["a"]), "bytes": new Uint8Array([1, 2]), "none": NaN, "far": -Infinity })')
  })
  it('a value no literal can be: QX-STATIC-VALUE, naming where', async () => {
    const fn = await build('src/bad.qx', 'export default function B() {\n  const x = static(() => ({ ok: 1, run: () => 1 }))\n  return <p>{x.ok}</p>\n}\n')
    expect(fn.diagnostics.map((d) => [d.code, d.message])).toEqual([['QX-STATIC-VALUE', 'static() gave a function at `the result.run`, which a build cannot write as a literal']])
    const inst = await build('src/bad2.qx', 'class Money {}\nexport default function B() {\n  const x = static(() => [new URL("https://x.az")])\n  return <p>{String(x)}</p>\n}\n')
    expect(inst.diagnostics[0].message).toBe('static() gave an instance of URL at `the result[0]`, which a build cannot write as a literal')
  })
  it('a runtime-only global or a value of the file: a compile error, before anything runs', () => {
    const codes = (src: string) => compile(src, { filename: join(ws, 'src/x.qx') }).diagnostics.map((d) => d.code)
    expect(codes('export default function A() { const w = static(() => window.innerWidth); return <p>{w}</p> }')).toEqual(['QX-STATIC-RUNTIME'])
    expect(codes('const n = Date.now()\nexport default function A() { const w = static(() => n + 1); return <p>{w}</p> }')).toEqual(['QX-STATIC-FREE'])
  })
  it('a branch it chooses folds: the other branch is not in the output', async () => {
    const r = await build('src/mode.qx', "import { routes } from './routes.js'\nexport default function M() {\n  const mode = static(() => (routes.length > 2 ? 'full' : 'compact'))\n  return <div>{if (mode === 'full')}<b>full</b>{else}<i>compact</i>{/if}</div>\n}\n")
    expect(r.code).toContain('<b>full</b>')
    expect(r.code).not.toContain('<i>compact</i>')
    expect(r.code).not.toContain('branch(')
  })
  it('without the toolchain (a plain compile): the call itself, run in the browser — the same value', () => {
    const r = compile("export default function A() { const n = static(() => 1 + 1); return <p>{n}</p> }", { filename: 'a.qx' })
    expect(r.code).toContain('const n = (() => 1 + 1)()')
    expect(r.meta.statics).toHaveLength(1)
  })
  it('the equivalence corpus\'s statics.json is what runStatics gives (packages/test/test/optimize/static)', async () => {
    const dir = join(process.cwd(), 'packages/test/test/optimize/static')
    const f = join(dir, 'nav.qx')
    const found = compile(readFileSync(f, 'utf8'), { filename: f }).meta.statics!
    const { results } = await runStatics(f, found, { root: process.cwd() })
    expect({ 'nav.qx': results }).toEqual(JSON.parse(readFileSync(join(dir, 'statics.json'), 'utf8')))
  })
  it('a call that runs longer than 5 s is stopped and said so', async () => {
    const r = await runStatics(join(ws, 'src/slow.qx'), [{ id: 'slow', code: '() => { for (;;) {} }', imports: [], line: 3 }], { root: ws })
    expect(r.errors.map((e) => e.message)).toEqual(['static() ran for more than 5 s'])
  }, 15_000)
  it('kept by what ran: the same code does not run again', async () => {
    let sets = 0
    const cache = { get: () => undefined, set: () => void sets++ }
    const s = [{ id: 'k', code: "() => 'once-' + 42", imports: [], line: 1 }]
    const a = await runStatics(join(ws, 'src/k.qx'), s, { root: ws, cache })
    const b = await runStatics(join(ws, 'src/k.qx'), s, { root: ws, cache })
    expect([a.results.k, b.results.k, sets]).toEqual([{ code: '"once-42"', value: 'once-42' }, { code: '"once-42"', value: 'once-42' }, 1])
  })
})
