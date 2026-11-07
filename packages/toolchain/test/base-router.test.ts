// @vitest-environment happy-dom
// `qatjs compress --base` and the router (7b §9): the route table compiled with a base (compileRoutes'
// `base`, as compress compiles it) runs on the unchanged router under /shop/: it matches there, its
// `to` links and redirects carry the prefix, a guard's default redirect is the base, and a URL
// outside the base is the 404 route. The router itself has no base code (its budget is unchanged).
import { compileRoutes } from '@qatjs/compiler'
import * as Router from '@qatjs/router'
import { inject, insert, render, template } from '@qatjs/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routeBase } from '../src/base.js'

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms))
const settle = async () => {
  for (let i = 0; i < 6; i++) await wait(5)
}
const el = (html: string) => {
  const node = template(html)() as Element
  for (const o of [node, ...node.querySelectorAll('qat-outlet')]) if (o.localName === 'qat-outlet') insert(o, inject(Symbol.for('qat.outlet')) as any)
  return node
}

const source = `import { guard, layout, page, redirect, router } from '@qatjs/router'
export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx'),
    '/products': page('./pages/products/list.qx'),
    '/products/:id': page('./pages/products/detail.qx'),
    '/sale': page('./pages/sale.qx', { load: () => { throw redirect('/products') } }),
    '/admin': guard(() => false, page('./pages/admin.qx')),
    '/checkout': guard(() => false, page('./pages/checkout.qx'), { redirect: '/products' }),
  }),
  '*': page('./pages/404.qx'),
})
`
/** a page module per specifier: the shell renders its links and an outlet, each page its name */
const pages: Record<string, () => unknown> = {}
/**
 * The compiled module, evaluated with the real router: its imports become the router's exports and
 * each `import('./pages/x.qx')` that page's component.
 */
function load(base: string) {
  const { code } = compileRoutes(source, { filename: 'routes.js', base: routeBase(base) })
  // (a relative base reads `import.meta.url`: here, the routes chunk at /app/assets/routes-x.js)
  const body = code
    .replace(/import \{[^}]*\} from '@qatjs\/router'\n/, '')
    .replace(/import\.meta\.url/g, JSON.stringify(location.origin + '/app/assets/routes-x.js'))
    .replace(/import\(('[^']+')\)/g, '__page($1)')
    .replace('export default router(', 'const __routes = router(')
    .replace('export const to', 'const to')
  const f = new Function('Router', '__page', `const { guard, layout, page, redirect, router } = Router\n${body}\nreturn { routes: __routes, to }`)
  return f(Router, (spec: string) => (pages[spec] ??= () => () => (spec.includes('shell') ? el(`<div><nav><a href="${to().home()}">home</a> <a href="${to().products.list()}">products</a> <a href="${to().products.detail({ id: 7 })}">seven</a></nav><qat-outlet></qat-outlet></div>`) : el(`<p>${spec.replace(/^.*\/|\.qx$/g, '')}</p>`)))())
}
let current: { routes: any; to: any }
const to = () => current.to
let dispose: (() => void) | undefined
const app = () => document.getElementById('app')!.querySelector('p')?.textContent
const start = (base: string, url: string) => {
  history.replaceState(null, '', url)
  current = load(base)
  dispose = render(current.routes, document.getElementById('app')!)
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>'
})
afterEach(() => dispose?.())

describe('the router under a base (compile-time prefix)', () => {
  it('matches below the base; to.* links carry it, and following them stays below it', async () => {
    start('/shop/', '/shop/')
    await settle()
    expect(app()).toBe('home')
    expect([to().home(), to().products.list(), to().products.detail({ id: 7 })]).toEqual(['/shop/', '/shop/products', '/shop/products/7'])
    ;(document.querySelector('a[href="/shop/products/7"]') as HTMLElement).click()
    await settle()
    expect([app(), location.pathname]).toEqual(['detail', '/shop/products/7'])
    ;(document.querySelector('a[href="/shop/products"]') as HTMLElement).click()
    await settle()
    expect([app(), location.pathname]).toEqual(['list', '/shop/products'])
  })
  it('the base without its slash is the home page; a path outside the base is the 404 route', async () => {
    start('/shop/', '/shop')
    await settle()
    expect(app()).toBe('home')
    dispose?.()
    start('/shop/', '/products')
    await settle()
    expect(app()).toBe('404')
  })
  it("redirect('/…') in the table and a guard's redirect (default: the base) go below the base", async () => {
    start('/shop/', '/shop/sale')
    await settle()
    expect([app(), location.pathname]).toEqual(['list', '/shop/products'])
    Router.navigate('/shop/admin')
    await settle()
    expect([app(), location.pathname]).toEqual(['home', '/shop/'])
    Router.navigate('/shop/checkout')
    await settle()
    expect([app(), location.pathname]).toEqual(['list', '/shop/products'])
  })
  it('a relative base (./) takes the prefix from the routes chunk’s URL in the browser', async () => {
    start('./', '/app/products/7')
    await settle()
    expect(app()).toBe('detail')
    expect(to().products.list()).toBe('/app/products')
  })
  it('without a base the table compiles as before', () => {
    expect(compileRoutes(source, { filename: 'routes.js', base: routeBase('/') }).code).toBe(compileRoutes(source, { filename: 'routes.js' }).code)
  })
})
