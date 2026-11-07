// Phase 7b's bundler mechanisms in `qatjs compress` (additions §6.2.1), on whole builds:
// - semantic shaking: a fixture date formatter that declares qat.shake.json (examples/bundle-cases/
//   vendor/tiny-date) drops the name tables its callers never select; without the manifest, nothing;
// - audience builds: dist/<name>/ has no trace of the routes the audience lacks (a grep over every
//   file), its own SRI, CSP and audit; a link into a removed route fails the build and `qatjs check`;
// - locale-split chunks: per-chunk, per-locale message files from `t('literal')` calls.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { negotiate } from '../src/bundle/locale.js'
import { readManifest } from '../src/bundle/shake.js'

const repo = process.cwd()
const bin = join(repo, 'packages/toolchain/bin/qatjs.js')
const example = join(repo, 'examples/bundle-cases')
const out = join(repo, 'packages/toolchain/test/.out')
const quiet = () => {}

/** a project outside the workspace packages (qat and @qatjs/router resolve from the toolchain's node_modules) */
function app(name: string, files: Record<string, string>, deps: Record<string, string> = {}) {
  const root = join(out, name)
  rmSync(root, { recursive: true, force: true })
  const base = { 'package.json': JSON.stringify({ name, private: true, type: 'module', dependencies: { '@qatjs/core': '*', ...deps } }), 'index.html': '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>' }
  for (const [f, c] of Object.entries({ ...base, ...files })) {
    mkdirSync(join(root, f, '..'), { recursive: true })
    writeFileSync(join(root, f), c)
  }
  return root
}
/** the fixture library in an app's node_modules (with or without its qat.shake.json) */
function withTinyDate(root: string, { manifest = true, edit }: { manifest?: boolean; edit?: (m: any) => any } = {}) {
  const dir = join(root, 'node_modules/tiny-date')
  cpSync(join(example, 'vendor/tiny-date'), dir, { recursive: true })
  if (!manifest) rmSync(join(dir, 'qat.shake.json'))
  else if (edit) writeFileSync(join(dir, 'qat.shake.json'), JSON.stringify(edit(JSON.parse(readFileSync(join(dir, 'qat.shake.json'), 'utf8')))))
  return root
}
/** every file of a directory, as text */
function files(dir: string, acc: Record<string, string> = {}): Record<string, string> {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) files(p, acc)
    else acc[p.slice(dir.length + 1)] = readFileSync(p, 'utf8')
  }
  return acc
}
const allJS = (root: string) => Object.entries(files(join(root, 'dist/assets'))).filter(([f]) => f.endsWith('.js')).map(([, t]) => t).join('\n')
const dateApp = (name: string, body: string, opts?: Parameters<typeof withTinyDate>[1]) =>
  withTinyDate(app(name, { 'src/main.js': `import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n`, 'src/app.qx': body }, { 'tiny-date': '1.0.0' }), opts)

describe('semantic shaking (qat.shake.json)', () => {
  it('only numeric patterns: every name table is dropped; shake.json says why', async () => {
    const root = dateApp('shake-numeric', `import { format } from 'tiny-date'\nexport default function App() {\n  return <p>{format(new Date(2026, 9, 21), 'yyyy-MM-dd')} {format(0, 'dd.MM')}</p>\n}\n`)
    const r = await compress({ root, log: quiet })
    const js = allJS(root)
    expect(js).not.toMatch(/January|Yanvar|März|Sunday/)
    expect(js).not.toMatch(/__TINY_DATE_/)
    const lib = r.shake!.libraries[0]
    expect(lib.name).toBe('tiny-date')
    expect(Object.fromEntries(Object.entries(lib.flags).map(([f, x]) => [f, x.kept]))).toEqual({ __TINY_DATE_NAMES__: false, __TINY_DATE_AZ__: false, __TINY_DATE_DE__: false })
    expect(lib.calls.map((c: any) => [c.export, c.args[1].value, c.at.file, c.at.line])).toEqual([
      ['format', 'yyyy-MM-dd', 'src/app.qx', 3],
      ['format', 'dd.MM', 'src/app.qx', 3],
    ])
    const report = JSON.parse(readFileSync(join(root, 'dist/shake.json'), 'utf8'))
    expect(report).toMatchObject({ $schema: 'https://qat.dev/schema/shake-report/v1.json', version: 1 })
  }, 30_000)

  it('a name pattern with a constant locale: that locale and the default stay, the others go', async () => {
    const root = dateApp('shake-az', `import { format } from 'tiny-date'\nexport default function App() {\n  return <p>{format(0, 'd MMMM yyyy', 'az')}</p>\n}\n`)
    const r = await compress({ root, log: quiet })
    const js = allJS(root)
    expect(js).toMatch(/Yanvar/)
    expect(js).toMatch(/January/)
    expect(js).not.toMatch(/März/)
    expect(r.shake!.libraries[0].flags.__TINY_DATE_AZ__.why[0]).toMatchObject({ syntax: '`format` with "az"', at: { file: 'src/app.qx', line: 3 } })
  }, 30_000)

  it('what the reader cannot follow keeps everything it could reach: a pattern that is not a constant, a value use', async () => {
    const dynamic = dateApp('shake-dynamic', `import { format } from 'tiny-date'\nexport default function App(p) {\n  return <p>{format(0, p.pattern, 'de')}</p>\n}\n`)
    const r = await compress({ root: dynamic, log: quiet })
    expect(allJS(dynamic)).toMatch(/März/)
    expect(r.shake!.libraries[0].flags.__TINY_DATE_NAMES__.why[0].syntax).toBe('`format` with argument 1 not a constant')
    expect(r.shake!.libraries[0].flags.__TINY_DATE_AZ__.kept).toBe(false) // (the locale is a constant)
    const value = dateApp('shake-value', `import { format } from 'tiny-date'\nexport default function App() {\n  return <p>{[0, 1].map(format).join()}</p>\n}\n`)
    const v = await compress({ root: value, log: quiet })
    expect(Object.values(v.shake!.libraries[0].flags).every((x) => x.kept)).toBe(true)
    expect(allJS(value)).toMatch(/Yanvar/)
    expect(allJS(value)).toMatch(/März/)
  }, 30_000)

  it('no qat.shake.json: nothing is guessed (the flags stay as the library wrote them, every table ships)', async () => {
    const root = dateApp('shake-none', `import { format } from 'tiny-date'\nexport default function App() {\n  return <p>{format(0, 'yyyy')}</p>\n}\n`, { manifest: false })
    const r = await compress({ root, log: quiet })
    expect(r.shake).toBeUndefined()
    expect(existsSync(join(root, 'dist/shake.json'))).toBe(false)
    const js = allJS(root)
    expect(js).toMatch(/__TINY_DATE_NAMES__/)
    expect(js).toMatch(/Yanvar/)
    expect(js).toMatch(/März/)
  }, 30_000)

  it('--full-core (no trimming probe) still shakes: the facts get a pass of their own', async () => {
    const root = dateApp('shake-full-core', `import { format } from 'tiny-date'\nexport default function App() {\n  return <p>{format(0, 'yyyy')}</p>\n}\n`)
    await compress({ root, log: quiet, fullCore: true })
    expect(allJS(root)).not.toMatch(/January|Yanvar|März/)
  }, 30_000)

  it('an invalid manifest is an error naming the file, never a guess', () => {
    const root = dateApp('shake-invalid', '', { edit: (m) => ({ ...m, calls: { format: [{ arg: 1, match: 'MMM', keep: ['__NOPE__'] }] } }) })
    expect(() => readManifest(join(root, 'node_modules/tiny-date/qat.shake.json'))).toThrow(/qat\.shake\.json: calls\.format: __NOPE__ is not in flags/)
    writeFileSync(join(root, 'node_modules/tiny-date/qat.shake.json'), JSON.stringify({ version: 2, flags: {} }))
    expect(() => readManifest(join(root, 'node_modules/tiny-date/qat.shake.json'))).toThrow(/`version` must be 1/)
  })
})

describe('audience builds (page(p, { audience }), --audience)', () => {
  const dist = join(out, 'bundle-cases-dist')
  const build = async (audience?: string) => compress({ root: example, out: dist, audience, log: quiet })

  it('dist/officer/: every route, component, store and runtime unit only /admin reaches is absent (a grep over every file)', async () => {
    const r = await build('officer')
    expect(r.outDir).toBe(join(dist, 'officer'))
    const all = files(join(dist, 'officer'))
    const text = Object.values(all).join('\n')
    // the admin page, its component, its store, its CSS, its path and `to` helper, its keys, the audience's name
    for (const trace of ['Administration', 'ADMIN_ONLY_MARKER', 'ADMIN_USERS_STORE', 'user-table', 'admin-only-panel', '/admin', 'admin.title', 'admin.users', "'admin'", '"admin"']) expect(text, trace).not.toContain(trace)
    expect(Object.keys(all).filter((f) => /admin/.test(f))).toEqual([])
    // the runtime units only the admin page used: transition: (and the keyed {for}, the deep store)
    expect(r.core!.removed).toEqual(expect.arrayContaining(['transition', 'list.key', 'deep']))
    // what the officer has is there
    expect(text).toContain('REPORTS_ONLY_MARKER')
    expect(JSON.parse(all['audience.json'])).toEqual({ $schema: 'https://qat.dev/schema/audience/v1.json', version: 1, audience: 'officer', tables: [{ table: 'src/routes.js', routes: ['/', '/about', '/reports', '*'], removed: 1 }] })
  }, 30_000)

  it('dist/admin/ has everything; each audience has its own SRI, CSP and audit', async () => {
    const r = await build('admin')
    const text = Object.values(files(join(dist, 'admin'))).join('\n')
    for (const trace of ['ADMIN_ONLY_MARKER', 'ADMIN_USERS_STORE', 'admin-only-panel', 'REPORTS_ONLY_MARKER']) expect(text).toContain(trace)
    expect(r.core!.units).toContain('transition')
    for (const a of ['officer', 'admin']) {
      const html = readFileSync(join(dist, a, 'index.html'), 'utf8')
      const map = JSON.parse(/<script type="importmap"[^>]*>(.*?)<\/script>/.exec(html)![1]).integrity
      // the import map's integrity covers exactly this build's lazy chunks
      const chunks = readdirSync(join(dist, a, 'assets')).filter((f) => f.endsWith('.js')).map((f) => '/assets/' + f)
      for (const url of Object.keys(map)) expect(chunks).toContain(url)
      expect(html).toMatch(/<script type="module" src="\/assets\/main-[\w-]+\.js" integrity="sha384-/)
      const csp = JSON.parse(readFileSync(join(dist, a, 'csp.json'), 'utf8'))
      expect(csp.policy).toMatch(/script-src 'self' 'sha256-/)
      const audit = JSON.parse(readFileSync(join(dist, a, 'audit.json'), 'utf8'))
      expect(audit.packages.map((p: any) => p.name)).toEqual(expect.arrayContaining(['@qatjs/core', '@qatjs/router', 'tiny-date']))
      expect(audit.packages.some((p: any) => p.name === '@qatjs/store')).toBe(a === 'admin') // (only the admin page uses a store)
    }
    const officerMap = /<script type="importmap"[^>]*>(.*?)<\/script>/.exec(readFileSync(join(dist, 'officer', 'index.html'), 'utf8'))![1]
    expect(officerMap).not.toMatch(/admin/)
  }, 30_000)

  it('--audience must be one the route tables name', async () => {
    await expect(build('guest')).rejects.toThrow("qatjs compress --audience guest: no route names it. The route tables name 'admin', 'officer'")
  })

  const linkApp = (shell: string) =>
    app('audience-link', {
      'src/main.js': `import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n`,
      'src/routes.js': `import { layout, page, router } from '@qatjs/router'\nexport default router({\n  '/': layout('./shell.qx', {\n    '/': page('./home.qx'),\n    '/admin': page('./admin.qx', { audience: ['admin'] }),\n    '/desk': page('./desk.qx', { audience: ['officer', 'admin'] }),\n  }),\n})\n`,
      'src/shell.qx': shell,
      'src/home.qx': `export default function Home() { return <h1>Home</h1> }\n`,
      'src/admin.qx': `export default function Admin() { return <h1>Admin</h1> }\n`,
      'src/desk.qx': `export default function Desk() { return <h1>Desk</h1> }\n`,
    })

  it('a link from the included set into an excluded route fails the build: QX-AUDIENCE-LINK, at the link', async () => {
    const root = linkApp(`export default function Shell() {\n  return <main><a href="/desk">desk</a>\n    <a href="/admin">admin</a><qat-outlet /></main>\n}\n`)
    await expect(compress({ root, audience: 'officer', log: quiet })).rejects.toThrow(/src\/shell\.qx:3:13 QX-AUDIENCE-LINK `\/admin` leads to `\/admin`, which only the 'admin' audience has, from code in the 'officer' build/)
    // the admin build has the route: fine; and the build without --audience has every route
    await compress({ root, audience: 'admin', log: quiet })
    await compress({ root, log: quiet })
  }, 30_000)

  it('the CLI: one build per --audience; `qatjs check` reports the same link', () => {
    const root = linkApp(`export default function Shell() {\n  return <main><a href="/desk">desk</a><qat-outlet /></main>\n}\n`)
    execFileSync(process.execPath, [bin, 'compress', root, '--audience', 'officer', '--audience', 'admin'], { encoding: 'utf8' })
    expect(existsSync(join(root, 'dist/officer/index.html')) && existsSync(join(root, 'dist/admin/index.html'))).toBe(true)
    expect(readdirSync(join(root, 'dist/officer/assets')).some((f) => f.startsWith('admin-'))).toBe(false)
    expect(readdirSync(join(root, 'dist/admin/assets')).some((f) => f.startsWith('admin-'))).toBe(true)
    writeFileSync(join(root, 'src/home.qx'), `export default function Home() {\n  return <a href="/admin">admin</a>\n}\n`)
    let code = 0
    let text = ''
    try {
      text = execFileSync(process.execPath, [bin, 'check', root, '--json', '--no-types'], { encoding: 'utf8' })
    } catch (e: any) {
      code = e.status
      text = e.stdout
    }
    expect(code).toBe(1)
    const ds = JSON.parse(text).diagnostics.filter((d: any) => d.code === 'QX-AUDIENCE-LINK')
    expect(ds).toEqual([expect.objectContaining({ file: 'src/home.qx', line: 2, col: 18, severity: 'error' })])
    expect(ds[0].message).toContain("from code in the 'officer' build")
  }, 60_000)
})

describe('locale-split chunks (locales/*.json, t())', () => {
  it('each chunk gets its own keys per locale, registered first in the chunk; i18n.json maps routes to files', async () => {
    const dist = join(out, 'bundle-cases-dist-full')
    const r = await compress({ root: example, out: dist, log: quiet })
    const i18n = r.i18n!
    expect(i18n.locales).toEqual(['az', 'en'])
    const byName = (n: string) => Object.entries(i18n.chunks).find(([f]) => f.includes('/' + n + '-'))!
    const read = (f: string) => JSON.parse(readFileSync(join(dist, f), 'utf8'))
    const keysOf = (n: string, l = 'en') => Object.keys(read(byName(n)[1].files[l]).messages).sort()
    expect(keysOf('home')).toEqual(['home.title', 'home.today'].sort())
    expect(keysOf('about', 'az')).toEqual(['about.body', 'about.title'])
    expect(keysOf('shell')).toEqual(['nav.about', 'nav.home', 'nav.language', 'nav.reports'])
    // (the admin chunk's keys include its component's; nobody asks for unused.key)
    expect(keysOf('admin')).toEqual(['admin.title', 'admin.users', 'nav.reports'])
    expect(JSON.stringify(Object.values(files(join(dist, 'assets/i18n'))))).not.toContain('unused.key')
    expect(read(byName('home')[1].files.az)).toEqual({ $schema: 'https://qat.dev/schema/messages/v1.json', version: 1, locale: 'az', messages: { 'home.title': 'Xoş gəlmisiniz', 'home.today': 'Bu gün' } })
    // the chunk registers its files (with their SRI) before anything else runs in it
    const home = readFileSync(join(dist, byName('home')[0]), 'utf8')
    expect(home).toMatch(/^await\(globalThis\.__qat_i18n\|\|=\[\]\)\.push\(\[import\.meta\.url,\{az:\[`\.\/i18n\/home\.az-[\w-]+\.json`,`sha384-[^`]+`\],en:/)
    // per route, per locale: what a server preloads for the negotiated locale
    expect(i18n.routes['/about'].az.map((f) => f.replace(/-[\w-]+\.json$/, ''))).toEqual(['assets/i18n/shell.az', 'assets/i18n/about.az'])
    expect(i18n.missing).toEqual({})
    expect(JSON.parse(readFileSync(join(dist, 'i18n.json'), 'utf8'))).toMatchObject({ $schema: 'https://qat.dev/schema/i18n/v1.json', version: 1 })
  }, 30_000)

  const i18nApp = (name: string, body: string, dict: Record<string, any> = { en: { a: { one: '1', two: '2' }, b: 'B' }, az: { a: { one: 'bir' } } }) =>
    app(name, {
      'src/main.js': `import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n`,
      'src/i18n.js': `export const t = (k) => k\n`,
      'src/app.qx': body,
      ...Object.fromEntries(Object.entries(dict).map(([l, d]) => [`locales/${l}.json`, JSON.stringify(d)])),
    })

  it('nested dictionaries are dotted keys; a template key takes its prefix; a key a locale lacks is listed', async () => {
    const root = i18nApp('i18n-prefix', `import { t } from './i18n.js'\nexport default function App(p) {\n  return <p>{t(\`a.\${p.k}\`)}</p>\n}\n`)
    const r = await compress({ root, log: quiet })
    const [, entry] = Object.entries(r.i18n!.chunks)[0]
    expect(Object.keys(JSON.parse(readFileSync(join(root, 'dist', entry.files.en), 'utf8')).messages)).toEqual(['a.one', 'a.two'])
    expect(r.i18n!.missing).toEqual({ az: ['a.two'] })
  }, 30_000)

  it('a key that is not a literal: that chunk gets the whole dictionary, and says why', async () => {
    const root = i18nApp('i18n-whole', `import { t } from './i18n.js'\nexport default function App(p) {\n  return <p>{t(p.key)}</p>\n}\n`)
    const r = await compress({ root, log: quiet })
    const [, entry] = Object.entries(r.i18n!.chunks)[0]
    expect(entry.whole).toBe('t() with a key that is not a literal in src/app.qx')
    expect(Object.keys(JSON.parse(readFileSync(join(root, 'dist', entry.files.en), 'utf8')).messages)).toEqual(['a.one', 'a.two', 'b'])
  }, 30_000)

  it('no locales/ folder: no message files, no registration, no i18n.json', async () => {
    const root = i18nApp('i18n-none', `import { t } from './i18n.js'\nexport default function App() {\n  return <p>{t('a.one')}</p>\n}\n`, {})
    const r = await compress({ root, log: quiet })
    expect(r.i18n).toBeUndefined()
    expect(existsSync(join(root, 'dist/i18n.json'))).toBe(false)
    expect(allJS(root)).not.toContain('__qat_i18n')
  }, 30_000)

  it('Accept-Language → the best locale the app has (quality, then order; a region falls back to its language)', () => {
    expect(negotiate('az-AZ,az;q=0.9,en;q=0.8', ['az', 'en'])).toBe('az')
    expect(negotiate('de-DE,en;q=0.5', ['az', 'en'])).toBe('en')
    expect(negotiate('en-GB', ['az', 'en-US'])).toBe('en-US')
    expect(negotiate('fr;q=0.1, az;q=0.7', ['az', 'en', 'fr'])).toBe('az')
    expect(negotiate('*', ['az', 'en'], 'en')).toBe('en')
    expect(negotiate(undefined, ['az', 'en'])).toBe('az')
    expect(negotiate('ja', ['az', 'en'], 'en')).toBe('en')
  })
})
