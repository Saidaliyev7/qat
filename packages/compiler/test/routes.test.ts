// Typed routes (main spec §7): split points, the `to` helpers, routes.d.ts.
import { describe, expect, it } from 'vitest'
import { compileRoutes } from '../src/index'

const src = `import { router, page, layout, guard } from '@qatjs/router'
import { isAdmin } from './auth.js'
export default router({
  '/': page('./pages/home.qx'),
  '/users': layout('./layouts/users.qx', {
    '/': page('./pages/users/list.qx', { load: () => [] }),
    '/:id': page('./pages/users/detail.qx', { keep: true, catch: './pages/error.qx' }),
  }),
  '/admin': guard(() => isAdmin(), page('./pages/admin.qx'), { redirect: '/' }),
  '/files/**': page('./pages/file-browser.tsx'),
  '*': page('./pages/404.qx'),
})
`

describe('compileRoutes', () => {
  const r = compileRoutes(src)
  it('string specifiers become split points', () => {
    expect(r.code).toContain("page(() => import('./pages/home.qx'))")
    expect(r.code).toContain("layout(() => import('./layouts/users.qx'), {")
    expect(r.code).toContain("catch: () => import('./pages/error.qx')")
    expect(r.code).toContain("guard(() => isAdmin(), page(() => import('./pages/admin.qx')), { redirect: '/' })")
  })
  it('routes are named after their page files', () => {
    expect(r.routes.map((x) => [x.path, x.name.join('.'), x.params])).toEqual([
      ['/', 'home', []],
      ['/users', 'users.list', []],
      ['/users/:id', 'users.detail', ['id']],
      ['/admin', 'admin', []],
      ['/files/**', 'fileBrowser', []],
    ])
  })
  it('each route lists the layouts it renders inside, outermost first (dev preloads them)', () => {
    expect(r.routes.map((x) => [x.path, x.layouts])).toEqual([
      ['/', []],
      ['/users', ['./layouts/users.qx']],
      ['/users/:id', ['./layouts/users.qx']],
      ['/admin', []],
      ['/files/**', []],
    ])
  })
  it('the to helpers build paths', async () => {
    const js = r.code.slice(r.code.indexOf('export const to'))
    const mod = await import('data:text/javascript,' + encodeURIComponent(js))
    expect([mod.to.home(), mod.to.users.list(), mod.to.users.detail({ id: 'a b' })]).toEqual(['/', '/users', '/users/a%20b'])
  })
  it('routes.d.ts types the helpers and the hrefs', () => {
    expect(r.dts).toContain('"detail": (p: { id: string | number }) => `/users/${string}`')
    expect(r.dts).toContain("type RoutePath = `/` | `/users` | `/users/${string}` | `/admin` | `/files/${string}`")
    // a link may add a query or a fragment (`/long#second`)
    expect(r.dts).toContain('href: RoutePath | `${RoutePath}/` | `${RoutePath}?${string}` | `${RoutePath}#${string}`') // (a route with a slash after it, D374)
  })
  it('a federation remote mounted with remote() is a valid link prefix (its pages are typed in the remote)', () => {
    const m = compileRoutes(`import { router, page } from '@qatjs/router'\nimport { remote } from '@qatjs/federate'\nexport default router({ '/': page('./pages/home.qx'), '/pay/**': remote('payments', './routes') })\n`)
    expect(m.dts).toContain("type RoutePath = `/` | `/pay` | `/pay/${string}`")
    expect(m.routes.map((x) => x.path)).toEqual(['/'])
  })
  it('resume: a remote() mount hands resume its route wrapper; a remote’s own table numbers its routes with its name', () => {
    const shell = compileRoutes(`import { router, page } from '@qatjs/router'\nimport { remote } from '@qatjs/federate'\nexport default router({ '/': page('./pages/home.qx'), '/pay/**': remote('payments', './routes', { ssr: 'import' }), '/a/**': remote('account') })\n`, { resume: true })
    expect(shell.code).toContain("remote('payments', './routes', { ssr: 'import' }, __qat_route)")
    expect(shell.code).toContain("remote('account', undefined, undefined, __qat_route)")
    expect(shell.code).toContain('__qat_route(0, () => import(')
    const remote = compileRoutes(`import { page } from '@qatjs/router'\nexport default { '/': page('./pages/checkout.qx'), '/:id': page('./pages/receipt.qx', { load: ({ params }) => params.id }) }\n`, { resume: true, prefix: 'payments' })
    expect(remote.code).toContain(`__qat_route("payments:0", () => import('./pages/checkout.qx'))`)
    // (a remote's pages do not navigate by delta: their paths are relative to the shell's mount)
    expect(remote.code).toContain(`__qat_load("payments:1", ({ params }) => params.id, 0)`)
    // (without resume, nothing changes)
    expect(compileRoutes(`import { remote } from '@qatjs/federate'\nexport default router({ '/pay/**': remote('payments', './routes') })`).code).toContain("remote('payments', './routes') })")
  })
})

describe('compileRoutes: speculative navigation (additions §6.2)', () => {
  const spec = `import { router, page } from '@qatjs/router'
export default router({
  '/': page('./pages/home.qx'),
  '/p/:id': page('./pages/product.qx', { load: ({ params }) => fetch('/api/' + params.id), speculate: true }),
}, { catch: './pages/error.qx' })
`
  it('a table with `speculate: true` is built through @qatjs/router/speculate', () => {
    const r = compileRoutes(spec)
    expect(r.code.startsWith("import { speculate as __qat_speculate } from '@qatjs/router/speculate'\n")).toBe(true)
    expect(r.code).toContain("export default __qat_speculate(router, {\n  '/': page(() => import('./pages/home.qx')),")
    expect(r.routes.map((x) => [x.path, !!x.speculate])).toEqual([
      ['/', false],
      ['/p/:id', true],
    ])
  })
  it('without one, or in a server build, the table is unchanged', () => {
    expect(compileRoutes(src).code).not.toContain('speculate')
    expect(compileRoutes(spec.replace('speculate: true', 'speculate: false')).code).not.toContain('__qat_speculate')
    expect(compileRoutes(spec, { speculate: false }).code).not.toContain('__qat_speculate')
  })
  it('composes with a resumable build', () => {
    const r = compileRoutes(spec, { resume: true })
    expect(r.code).toContain('__qat_speculate(router, {')
    expect(r.code).toContain("__qat_route(1, () => import('./pages/product.qx'))")
  })
})

describe('compileRoutes with a base (qatjs compress --base)', () => {
  it('the top-level keys, redirect literals, guard redirects and to.* get the prefix; the types and routes do not', async () => {
    const r = compileRoutes(src, { base: '/shop' })
    expect(r.code).toContain(`"/shop/": page(`)
    expect(r.code).toContain(`"/shop/users": layout(`)
    expect(r.code).toContain(`'/:id': page(`) // (a nested key follows its parent)
    expect(r.code).toContain(`'*': page(`)
    expect(r.code).toContain(`{ redirect: "/shop/" }`)
    const mod = await import('data:text/javascript,' + encodeURIComponent(r.code.slice(r.code.indexOf('export const to'))))
    expect([mod.to.home(), mod.to.users.detail({ id: 7 })]).toEqual(['/shop/', '/shop/users/7'])
    expect(r.routes.map((x) => x.path)).toEqual(compileRoutes(src).routes.map((x) => x.path))
    expect(r.dts).toBe(compileRoutes(src).dts)
  })
  it("a guard without a redirect gets the base; `throw redirect('/x')` in the module too; other strings stay", () => {
    const r = compileRoutes(
      `export default router({ '/a': guard(f, page('./pages/a.qx')), '/b': guard(f, page('./pages/b.qx'), { x: 1 }), '/c': page('./pages/c.qx', { load: () => { throw redirect('/a?x=1') } }) })\nconst other = '/a'\n`,
      { base: '/s' },
    )
    expect(r.code).toContain(`guard(f, page(() => import('./pages/a.qx')), { redirect: "/s/" })`)
    expect(r.code).toContain(`{ redirect: "/s/", x: 1 }`)
    expect(r.code).toContain(`throw redirect("/s/a?x=1")`)
    expect(r.code).toContain(`const other = '/a'`)
  })
  it('a lazy child table (`export default { … }`) is not prefixed: it is mounted below a prefixed route', () => {
    expect(compileRoutes(`export default { '/': page('./pages/x.qx') }`, { base: '/s' }).code).toContain(`'/': page(`)
  })
  it('{ code }: the prefix is an expression the browser evaluates, declared on the first line', () => {
    const r = compileRoutes(src, { base: { code: `B()` } })
    expect(r.code.split('\n')[0]).toBe(`const __qat_base = B(); import { router, page, layout, guard } from '@qatjs/router'`)
    expect(r.code.split('\n').length).toBe(compileRoutes(src).code.split('\n').length)
    expect(r.code).toContain(`[(__qat_base + "/users")]: layout(`)
    expect(r.code).toContain('"home": () => `${__qat_base}/`')
  })
})

describe('compileRoutes: dev and recording builds name each route load (@qatjs/devtools)', () => {
  const table = `import { router, page, layout } from '@qatjs/router'
export default router({
  '/': page('./pages/home.qx', { load: () => 1 }),
  '/p': layout('./layouts/p.qx', {
    '/:id': page('./pages/p.qx', { load: ({ params }) => params.id }),
  }, { load: () => 'cats' }),
})
`
  it('a page load by its pattern, a layout load as layout:<prefix>', () => {
    const r = compileRoutes(table, { filename: 'routes.js', record: 'src/routes.js' })
    expect(r.code).toContain(`{ load: __qat_rec.rl("src/routes.js", "/", () => 1) }`)
    expect(r.code).toContain(`{ load: __qat_rec.rl("src/routes.js", "/p/:id", ({ params }) => params.id) }`)
    expect(r.code).toContain(`{ load: __qat_rec.rl("src/routes.js", "layout:/p", () => 'cats') }`)
    expect(compileRoutes(table, { filename: 'routes.js', dev: true }).code).toContain(`__qat_rec.rl(import.meta.url, "/p/:id", `)
    // (a plain build: none of it)
    expect(compileRoutes(table, { filename: 'routes.js' }).code).not.toContain('__qat_rec')
    // (a Windows path names the same ids, 14 D)
    expect(compileRoutes(table, { filename: 'routes.js', record: 'src\\routes.js' }).code).toContain(`__qat_rec.rl("src/routes.js", "/", `)
  })
  it('inside the resume wrapper, in one edit at each end', () => {
    const r = compileRoutes(table, { filename: 'routes.js', record: 'src/routes.js', resume: true })
    expect(r.code).toContain(`load: __qat_load(2, __qat_rec.rl("src/routes.js", "/p/:id", ({ params }) => params.id), 0)`)
    expect(r.code).toContain(`load: __qat_load(1, __qat_rec.rl("src/routes.js", "layout:/p", () => 'cats'))`)
  })
})
