// Typed routes (main spec §7): split points, the `to` helpers, routes.d.ts.
import { describe, expect, it } from 'vitest'
import { compileRoutes } from '../src/index'

const src = `import { router, page, layout, guard } from '@qat/router'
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
    expect(r.dts).toContain('href: RoutePath | `${RoutePath}?${string}` | `${RoutePath}#${string}`')
  })
  it('a federation remote mounted with remote() is a valid link prefix (its pages are typed in the remote)', () => {
    const m = compileRoutes(`import { router, page } from '@qat/router'\nimport { remote } from '@qat/federate'\nexport default router({ '/': page('./pages/home.qx'), '/pay/**': remote('payments', './routes') })\n`)
    expect(m.dts).toContain("type RoutePath = `/` | `/pay` | `/pay/${string}`")
    expect(m.routes.map((x) => x.path)).toEqual(['/'])
  })
  it('resume: a remote() mount hands resume its route wrapper; a remote’s own table numbers its routes with its name', () => {
    const shell = compileRoutes(`import { router, page } from '@qat/router'\nimport { remote } from '@qat/federate'\nexport default router({ '/': page('./pages/home.qx'), '/pay/**': remote('payments', './routes', { ssr: 'import' }), '/a/**': remote('account') })\n`, { resume: true })
    expect(shell.code).toContain("remote('payments', './routes', { ssr: 'import' }, __qat_route)")
    expect(shell.code).toContain("remote('account', undefined, undefined, __qat_route)")
    expect(shell.code).toContain('__qat_route(0, () => import(')
    const remote = compileRoutes(`import { page } from '@qat/router'\nexport default { '/': page('./pages/checkout.qx'), '/:id': page('./pages/receipt.qx', { load: ({ params }) => params.id }) }\n`, { resume: true, prefix: 'payments' })
    expect(remote.code).toContain(`__qat_route("payments:0", () => import('./pages/checkout.qx'))`)
    expect(remote.code).toContain(`__qat_load("payments:1", ({ params }) => params.id)`)
    // (without resume, nothing changes)
    expect(compileRoutes(`import { remote } from '@qat/federate'\nexport default router({ '/pay/**': remote('payments', './routes') })`).code).toContain("remote('payments', './routes') })")
  })
})
