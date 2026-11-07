// @vitest-environment happy-dom
// Server-rendered routes, resumed: a layout chain whose loads run in parallel on the server, the
// page claimed by the router's first navigation in the browser (no refetch), redirect / notFound
// as HTTP statuses, a failed load's catch page.
import { afterEach, describe, expect, it } from 'vitest'
import { build, nodes, resume, serverRender, tick } from './harness'

afterEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as any).__calls
})

const ROUTES = `
import { layout, notFound, page, redirect, router } from '@qatjs/router'
const calls = () => (globalThis.__calls ??= [])
const later = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms))
export default router({
  '/': layout('./shell.qx', {
    '/': page('./home.qx', { load: () => (calls().push('home'), later(40, ['a', 'b']).then((v) => (calls().push('home done'), v))) }),
    '/old': page('./home.qx', { load: () => { throw redirect('/') } }),
    '/gone': page('./home.qx', { load: () => { throw notFound() } }),
    '/broken': page('./home.qx', { load: () => later(5).then(() => { throw new Error('boom') }), catch: './oops.qx' }),
  }, { load: () => (calls().push('shell'), later(40, 'Shop').then((v) => (calls().push('shell done'), v))) }),
  '*': page('./404.qx'),
})
`
const SHELL = `
export default function Shell({ data }) {
  let open = state(false)
  return <div class="shell"><h1>{data}</h1><button class="menu" on:click={() => (open = !open)}>{open ? 'close' : 'open'}</button><main><qat-outlet /></main></div>
}`
const HOME = `
export default function Home({ data }) {
  let picked = state('')
  return <ul>{for (const x of data)}<li><button on:click={() => (picked = x)}>{x}</button></li>{/for}<p class="picked">{picked}</p></ul>
}`
const OOPS = `export default function Oops({ error }) { return <p class="oops">failed: {error.message}</p> }`
const MISSING = `export default function Missing() { return <p class="missing">not found</p> }`
const FILES = { 'routes.js': ROUTES, 'shell.qx': SHELL, 'home.qx': HOME, 'oops.qx': OOPS, '404.qx': MISSING }

describe('routes on the server', () => {
  it('a layout chain: loads in parallel on the server, resumed without a refetch', async () => {
    const f = build(FILES)
    const { html, status } = await serverRender(f.server)
    expect(status).toBe(200)
    // parallel: both loads started before either finished (the order says it, not the clock: a
    // timing bound failed under the full suite's load, Phase 10 A1)
    const calls = (globalThis as any).__calls as string[]
    expect(calls.slice(0, 2).sort()).toEqual(['home', 'shell'])
    expect(calls.slice(2).sort()).toEqual(['home done', 'shell done'])
    expect(html).toContain('<h1><!--,-->Shop</h1>')
    ;(globalThis as any).__calls = []
    let before: Node[] = []
    const { root } = await resume(html, f.client, () => (before = nodes(document.getElementById('app')!)))
    await tick(20)
    expect((globalThis as any).__calls).toEqual([]) // the browser did not load again
    const after = nodes(root)
    // (an empty text cannot be written in HTML: the browser makes that one)
    expect(after.filter((n) => !before.includes(n) && !(n.nodeType === 3 && !n.textContent))).toEqual([])
    expect(root.querySelector('h1')!.textContent).toBe('Shop')
    ;(root.querySelectorAll('li button')[1] as HTMLElement).click()
    expect(root.querySelector('.picked')!.textContent).toBe('b')
    ;(root.querySelector('.menu') as HTMLElement).click()
    expect(root.querySelector('.menu')!.textContent).toBe('close')
  })

  it('throw redirect() is a 302, notFound() the * route with 404', async () => {
    const f = build(FILES)
    const r = await serverRender(f.server, 'http://localhost/old')
    expect(r.status).toBe(302)
    expect(r.res.headers.get('location')).toBe('http://localhost/')
    const g = await serverRender(f.server, 'http://localhost/gone')
    expect(g.status).toBe(404)
    expect(g.html).toContain('<p class="missing">not found</p>')
    const n = await serverRender(f.server, 'http://localhost/nope')
    expect(n.status).toBe(404)
  })

  it('a failed load renders the catch page on the server (500), and it resumes', async () => {
    const f = build(FILES)
    const { html, status } = await serverRender(f.server, 'http://localhost/broken')
    expect(status).toBe(500)
    expect(html).toContain('failed: <!--[--><!--,-->boom')
    let before: Node[] = []
    history.replaceState(null, '', '/broken')
    const { root } = await resume(html, f.client, () => (before = nodes(document.getElementById('app')!)))
    await tick(30)
    expect(root.querySelector('.oops')!.textContent).toBe('failed: boom')
    expect(nodes(root).filter((n) => !before.includes(n))).toEqual([])
    history.replaceState(null, '', '/')
  })
})
