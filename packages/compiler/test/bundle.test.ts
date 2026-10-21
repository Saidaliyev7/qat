// The compiler's side of Phase 7b's bundler mechanisms (additions §6.2.1): the bundle facts a
// compile hands `qat compress` (package calls with constant arguments, `t()` keys, links), and
// audience builds — the route table cut for one audience, links to routes it does not have
// (QX-AUDIENCE-LINK) and unreadable `audience` values (QX-AUDIENCE-VALUE) in `check()`.
import { describe, expect, it } from 'vitest'
import { audienceTable, check, compile, linkTargets, moduleBundleFacts, stripAudience } from '../src/index'

const facts = (src: string, file = 'a.qx') => compile(src, { filename: file }).meta.facts!
const calls = (src: string, file?: string) => facts(src, file).calls.map((c) => [c.name, c.args && c.args.map((a) => (a ? a.value : '?'))])

describe('bundle facts: package calls and their constant arguments', () => {
  it('.qx: a call of an imported function, with each argument a constant or not', () => {
    expect(
      calls(`import { format } from 'tiny-date'
export default function A(p) {
  let x = state('d')
  return <p>{format(p.at, 'yyyy-MM-dd')}{format(p.at, \`MMMM\`, 'az')}{format(p.at, x)}{format(p.at, -1, true, null)}</p>
}`),
    ).toEqual([
      ['format', ['?', 'yyyy-MM-dd']],
      ['format', ['?', 'MMMM', 'az']],
      ['format', ['?', '?']],
      ['format', ['?', -1, true, null]],
    ])
  })

  it('what the reader cannot follow: a value use, a spread, a namespace as an object, a re-export, require(), import()', () => {
    const fs = moduleBundleFacts(
      'a.js',
      `import { format } from 'tiny-date'
import * as d from 'tiny-date'
export { monthName } from 'tiny-date'
const r = require('tiny-date')
const m = import('tiny-date')
;[1].map(format)
format(...args)
d.format(x, 'yyyy')
use(d)`,
    )!.calls
    expect(fs.map((c) => [c.spec, c.name, c.args === null ? 'value' : c.args.map((a) => (a ? a.value : '?'))])).toEqual([
      ['tiny-date', '*', 'value'], // export { … } from
      ['tiny-date', '*', 'value'], // require()
      ['tiny-date', '*', 'value'], // import()
      ['tiny-date', 'format', 'value'],
      ['tiny-date', 'format', 'value'], // (spread)
      ['tiny-date', 'format', ['?', 'yyyy']],
      ['tiny-date', '*', 'value'], // use(d)
    ])
  })

  it('qat, @qat/* and relative imports are not third-party calls; type imports are nothing', () => {
    expect(calls(`import { signal } from 'qat'\nimport { store } from '@qat/store'\nimport { f } from './f.js'\nimport type { T } from 'tiny-date'\nsignal(1); store({}); f('x')`, 'a.ts')).toEqual([])
  })

  it('.tsx reads the same', () => {
    expect(calls(`import { format } from 'tiny-date'\nexport default function A() { return <p>{format(0, 'MM')}</p> }`, 'a.tsx')).toEqual([['format', [0, 'MM']]])
  })
})

describe('bundle facts: t() keys', () => {
  it('a literal key, a template key’s static prefix, any other key; only an imported t', () => {
    const m = facts(`import { t } from './i18n.js'
export default function A(p) {
  return <p title={t('a.title')}>{t(\`nav.\${p.k}\`)}{t(p.key)}{t("b.body")}</p>
}`).messages
    expect(m.map((x) => [x.key, x.prefix ?? null])).toEqual([
      ['a.title', null],
      [null, 'nav.'],
      [null, null],
      ['b.body', null],
    ])
    expect(facts(`const t = (k) => k\nexport default function A() { return <p>{t('x')}</p> }`).messages).toEqual([])
  })
})

describe('bundle facts: links', () => {
  it('href literals and templates, navigate/redirect from the router, to.…() from a route table', () => {
    const src = `import { navigate } from '@qat/router'
import { to } from '../routes.js'
export default function A(p) {
  return <nav>
    <a href="/admin/users">a</a>
    <a href={\`/users/\${p.id}\`}>b</a>
    <a href={to.admin.user({ id: 1 })}>c</a>
    <a href="https://example.com">x</a><a href="#top">y</a><a href="//cdn">z</a>
    <button on:click={() => navigate('/reports?q=1')}>d</button>
  </nav>
}`
    const l = facts(src).links
    expect(l.map((x) => x.url ?? 'to.' + x.to!.join('.'))).toEqual(['/admin/users', '/users/\u0000', 'to.admin.user', '/reports?q=1'])
    expect(src.slice(l[0].start, l[0].end)).toBe('"/admin/users"')
  })
})

const routes = `import { guard, layout, page, remote, router } from '@qat/router'
export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx'),
    '/reports': page('./pages/reports.qx', { audience: ['officer', 'admin'] }),
    '/admin': layout('./layouts/admin.qx', {
      '/users': page('./pages/admin/users.qx', { audience: ['admin'] }),
      '/users/:id': guard(() => true, page('./pages/admin/user.qx', { audience: ['admin'], keep: true })),
    }),
  }),
  '/pay/**': remote('payments', './routes'),
  '*': page('./pages/404.qx'),
})
`

describe('audience: the route table', () => {
  it('reads each page’s audience, layouts and `to` name; the audiences it names', () => {
    const t = audienceTable(routes, 'src/routes.js')!
    expect(t.audiences).toEqual(['admin', 'officer'])
    expect(t.pages.map((p) => [p.path, p.audience, p.name?.join('.') ?? null])).toEqual([
      ['/', null, 'home'],
      ['/reports', ['officer', 'admin'], 'reports'],
      ['/admin/users', ['admin'], 'admin.users'],
      ['/admin/users/:id', ['admin'], 'admin.user'],
      ['/pay/**', null, null],
      ['*', null, null],
    ])
    expect(audienceTable(`export default router({ '/': page('./a.qx') })`, 'routes.js')).toBeNull()
  })

  it('a build cuts the pages it does not have, a layout whose pages all go, and every `audience`', () => {
    const officer = stripAudience(routes, 'src/routes.js', 'officer')
    expect(officer.excluded).toEqual(['/admin/users', '/admin/users/:id'])
    expect(officer.code).not.toMatch(/admin|audience/)
    expect(officer.code).toContain("'/reports': page('./pages/reports.qx', {  })")
    const admin = stripAudience(routes, 'src/routes.js', 'admin')
    expect(admin.excluded).toEqual([])
    expect(admin.code).toContain("guard(() => true, page('./pages/admin/user.qx', {  keep: true }))")
    expect(admin.code).not.toContain('audience')
    const guest = stripAudience(routes, 'src/routes.js', 'guest')
    expect(guest.excluded).toEqual(['/reports', '/admin/users', '/admin/users/:id'])
    // (still a table: it compiles to the same split points for what is left)
    expect(guest.code).toContain("'/pay/**': remote('payments', './routes')")
  })

  it('a link’s targets: patterns, params, `/**` mounts, a query or fragment, to.…() names; never the catch-all', () => {
    const t = [audienceTable(routes, 'src/routes.js')!]
    const to = (url: string) => linkTargets({ url, start: 0, end: 0 }, t).map((p) => p.path)
    expect(to('/admin/users')).toEqual(['/admin/users'])
    expect(to('/admin/users/\u0000')).toEqual(['/admin/users/:id'])
    expect(to('/admin/users/7?tab=1#x')).toEqual(['/admin/users/:id'])
    expect(to('/pay/checkout')).toEqual(['/pay/**'])
    expect(to('/nowhere')).toEqual([])
    expect(linkTargets({ url: null, to: ['admin', 'user'], start: 0, end: 0 }, t).map((p) => p.path)).toEqual(['/admin/users/:id'])
  })
})

describe('audience: qat check', () => {
  const files = {
    'src/layouts/shell.qx': `export default function Shell() { return <main><a href="/">home</a><a href="/reports">r</a><qat-outlet /></main> }`,
    'src/layouts/admin.qx': `export default function A() { return <section><a href="/admin/users">all</a><qat-outlet /></section> }`,
    'src/pages/home.qx': `import Card from '../components/card.qx'\nexport default function H() { return <Card /> }`,
    'src/components/card.qx': `import { to } from '../routes.js'\nexport default function Card() {\n  return <a href={to.admin.users()}>admin</a>\n}`,
    'src/pages/reports.qx': `import { navigate } from '@qat/router'\nexport default function R() { return <button on:click={() => navigate('/admin/users/1')}>u</button> }`,
    'src/pages/admin/users.qx': `export default function U() { return <a href="/admin/users/2">u</a> }`,
    'src/pages/admin/user.qx': `export default function U() { return <p>u</p> }`,
    'src/pages/404.qx': `export default function N() { return <p>404</p> }`,
  }
  const modules = { 'src/routes.js': routes, 'src/main.js': `import routes from './routes.js'\n` }
  const audience = (fs: Record<string, string>, ms: Record<string, string> = modules) => check(fs, { modules: ms, entries: ['src/main.js'] }).filter((d) => d.code.startsWith('QX-AUDIENCE'))

  it('a link into a route an audience’s build does not have, in code that build ships: the builds it breaks, at the link', () => {
    const ds = audience(files)
    expect(ds.map((d) => `${d.file}:${d.line}:${d.col} ${d.code}`)).toEqual(['src/components/card.qx:3:19 QX-AUDIENCE-LINK', 'src/pages/reports.qx:2:71 QX-AUDIENCE-LINK'])
    expect(ds[0].severity).toBe('error')
    // (the home page is in both builds; only 'officer' lacks the admin routes)
    expect(ds[0].message).toBe(
      "`to.admin.users()` leads to `/admin/users`, a route only the 'admin' audience has (page(…, { audience })), and this file is part of the 'officer' build, where that route does not exist. Show the link only from code the route's audience reaches, or add the audience to the route",
    )
    expect(ds[1].message).toContain('`/admin/users/1` leads to `/admin/users/:id`')
    // links inside the admin pages and layout are only in the admin build: fine
    expect(ds.some((d) => d.file.includes('admin'))).toBe(false)
  })

  it('suppressed like a lint: qat-ignore on the line, or package.json#qat.lint', () => {
    const quiet = { ...files, 'src/components/card.qx': files['src/components/card.qx'].replace('  return', '  // qat-ignore QX-AUDIENCE-LINK\n  return') }
    expect(audience(quiet).map((d) => d.file)).toEqual(['src/pages/reports.qx'])
    expect(check(files, { modules, entries: ['src/main.js'], lint: { 'audience-link': 'off' } }).filter((d) => d.code === 'QX-AUDIENCE-LINK')).toEqual([])
  })

  it('a statically imported admin component is in every build that imports it', () => {
    const fs = { ...files, 'src/pages/home.qx': `import U from './admin/users.qx'\nexport default function H() { return <U /> }` }
    expect(audience(fs).map((d) => d.file)).toContain('src/pages/admin/users.qx')
  })

  it('QX-AUDIENCE-VALUE: not a list of string literals, an empty list, an audience on a layout', () => {
    const bad = `import { layout, page, router } from '@qat/router'
const who = ['admin']
export default router({
  '/a': page('./a.qx', { audience: who }),
  '/b': page('./b.qx', { audience: [] }),
  '/c': layout('./c.qx', { '/': page('./d.qx') }, { audience: ['x'] }),
})`
    const ds = check({}, { modules: { 'src/routes.js': bad } }).filter((d) => d.code === 'QX-AUDIENCE-VALUE')
    expect(ds.map((d) => d.line)).toEqual([4, 5, 6])
    expect(ds[2].message).toContain('an audience belongs to page()')
  })

  it('an app whose tables name no audience: nothing to check', () => {
    expect(audience(files, { 'src/routes.js': routes.replace(/, \{ audience: \[[^\]]*\] \}/g, '').replace(/audience: \['admin'\], /g, ''), 'src/main.js': modules['src/main.js'] })).toEqual([])
  })
})
