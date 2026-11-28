// @vitest-environment happy-dom
import { effect, inject, insert, onCleanup, onError, render, signal, template } from '@qatjs/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { guard, layout, navigate, notFound, page, params, query, redirect, router } from '../src'

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms))
/** navigations commit in a background task (transition): let them settle */
const settle = async () => {
  for (let i = 0; i < 6; i++) await wait(5)
}
// (an outlet filled as the compiler fills <qat-outlet>: with what its layout provides)
const el = (html: string) => {
  const node = template(html)() as Element
  for (const o of [node, ...node.querySelectorAll('qat-outlet')]) if (o.localName === 'qat-outlet') insert(o, inject(Symbol.for('qat.outlet')) as any)
  return node
}
/** a loader for a component rendering `html` */
const text = (html: string) => () => () => el(html)
let dispose: (() => void) | undefined
const start = (r: ReturnType<typeof router>) => (dispose = render(r, document.getElementById('app')!))
const app = () => document.getElementById('app')!.textContent
const click = (href: string) => (document.querySelector(`a[href="${href}"]`) as HTMLElement).click()

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>'
  history.replaceState(null, '', '/')
})
afterEach(() => dispose?.())

describe('router', () => {
  it('renders the matching page, follows links, and goes back on popstate', async () => {
    start(router({ '/': page(text('<p>home <a href="/about">about</a></p>')), '/about': page(text('<p>about</p>')) }))
    await settle()
    expect(app()).toBe('home about')
    click('/about')
    await settle()
    expect([app(), location.pathname]).toEqual(['about', '/about'])
    history.back()
    await wait(20)
    dispatchEvent(new PopStateEvent('popstate'))
    await settle()
    expect(app()).toBe('home about')
  })
  it('an outlet that renders later (inside a block, after the layout loaded) shows the page then', async () => {
    const ready = signal(false)
    // (as a compiled {if} renders: created during setup, in the layout's owner)
    const Shell = () => {
      const host = el('<div></div>')
      insert(host, () => (ready() ? el('<main>[<qat-outlet></qat-outlet>]</main>') : el('<p>loading</p>')))
      return host
    }
    const r = router({ '/': layout(() => Shell, { '/': page(text('<b>home</b>')) }) })
    history.replaceState(null, '', '/')
    start(r)
    await settle()
    expect(app()).toBe('loading')
    ready.set(true)
    await settle()
    expect(app()).toBe('[home]')
  })
  it('a layout renders its child into <qat-outlet> and survives navigations between children', async () => {
    let setups = 0
    const Shell = () => (setups++, el('<main>[<qat-outlet></qat-outlet>]</main>'))
    const r = router({ '/users': layout(() => Shell, { '/': page(text('<b>list</b>')), '/:id': page(() => () => { const p = params(); const b = el('<b></b>'); insert(b, () => 'user ' + p.id); return b }) }) })
    history.replaceState(null, '', '/users')
    start(r)
    await settle()
    expect(app()).toBe('[list]')
    await r.navigate('/users/7')
    await settle()
    expect(app()).toBe('[user 7]')
    expect(setups).toBe(1)
  })
  it('route loads: data as a prop, the chain in parallel, parent() for sequential', async () => {
    const t0 = Date.now()
    const log: string[] = []
    const Page = (props: { data: { user: string; org: string } }) => el(`<p>${props.data.user}@${props.data.org}</p>`)
    const r = router({
      '/o': layout(() => () => el('<div><qat-outlet></qat-outlet></div>'), {
        '/:id': page(() => Page, {
          load: async ({ params: p, parent }) => {
            log.push('page start')
            await wait(30)
            return { user: p.id, org: ((await parent()) as { org: string }).org }
          },
        }),
      }, { load: async () => (log.push('layout start'), await wait(30), { org: 'acme' }) }),
    })
    history.replaceState(null, '', '/o/ann')
    start(r)
    await wait(80)
    await settle()
    expect(app()).toBe('ann@acme')
    expect(log).toEqual(['layout start', 'page start']) // both started before either finished
    // (a bound for a hang, not a measurement: the order above is what shows the parallel start; a slow runner's timers run late)
    expect(Date.now() - t0).toBeLessThan(300)
  })
  it('navigate(): the app’s router, from anywhere (what useNavigate() migrates to)', async () => {
    start(router({ '/': page(text('<p>home</p>')), '/done': page(text('<p>done</p>')) }))
    await settle()
    await navigate('/done')
    await settle()
    expect([app(), location.pathname]).toEqual(['done', '/done'])
    await navigate('/', { replace: true })
    await settle()
    expect(app()).toBe('home')
  })
  it('lazy children: the table is loaded on the first visit under the prefix, behind the guard', async () => {
    let loads = 0
    let allowed = false
    const table = async () => (loads++, { default: { '/': page(text('<b>admin home</b>')), '/:id': page(() => () => { const p = params(); const b = el('<b></b>'); insert(b, () => 'item ' + p.id); return b }) } })
    const r = router({
      '/': page(text('<p>home</p>')),
      '/admin/**': guard(() => allowed, layout(() => () => el('<section>(<qat-outlet></qat-outlet>)</section>'), table), { redirect: '/' }),
      '*': page(text('<p>404</p>')),
    })
    start(r)
    await settle()
    await r.navigate('/admin/3')
    await settle()
    expect([app(), location.pathname, loads]).toEqual(['home', '/', 0]) // the guard runs before anything is fetched
    allowed = true
    await r.navigate('/admin/3')
    await settle()
    expect([app(), loads]).toEqual(['(item 3)', 1])
    await r.navigate('/admin')
    await settle()
    expect([app(), loads]).toEqual(['(admin home)', 1])
    await r.navigate('/admin/x/y')
    await settle()
    expect(app()).toBe('404')
  })
  it('a superseded navigation is aborted and never rendered', async () => {
    const aborted: string[] = []
    const rendered: string[] = []
    const slow = (name: string, ms: number) =>
      page(() => () => (rendered.push(name), el(`<p>${name}</p>`)), {
        load: ({ signal: s }) => new Promise((res) => (s.addEventListener('abort', () => aborted.push(name)), setTimeout(res, ms))),
      })
    const r = router({ '/': page(text('<p>home</p>')), '/a': slow('a', 40), '/b': slow('b', 5) })
    start(r)
    await settle()
    r.navigate('/a')
    await wait(5)
    r.navigate('/b')
    await wait(60)
    await settle()
    expect([app(), aborted, rendered]).toEqual(['b', ['a'], ['b']])
  })
  it('redirect() and notFound() from loads and guards', async () => {
    const r = router({
      '/': page(text('<p>home</p>')),
      '/login': page(text('<p>login</p>')),
      '/old': page(text('<p>x</p>'), { load: () => { throw redirect('/login') } }),
      '/admin': guard(() => false, page(text('<p>admin</p>')), { redirect: '/login' }),
      '/item/:id': page(text('<p>item</p>'), { load: () => { throw notFound() } }),
      '*': page(text('<p>404</p>')),
    })
    start(r)
    await settle()
    const before = history.length
    await r.navigate('/old')
    await settle()
    expect([app(), location.pathname]).toEqual(['login', '/login'])
    // a navigation that redirects pushes the target: the page it came from stays in the history
    expect(history.length).toBe(before + 1)
    await r.navigate('/admin')
    await settle()
    expect(app()).toBe('login')
    await r.navigate('/item/9')
    await settle()
    expect([app(), location.pathname]).toEqual(['404', '/item/9'])
    await r.navigate('/nope')
    await settle()
    expect(app()).toBe('404')
  })
  it('catch: the route’s own, else the nearest layout’s, with { error, retry }', async () => {
    let fail = true
    const Err = (props: { error: Error; retry: () => void }) => {
      const b = el(`<button>${props.error.message}</button>`)
      b.addEventListener('click', props.retry)
      return b
    }
    const r = router({
      '/': layout(() => () => el('<div>L:<qat-outlet></qat-outlet></div>'), {
        '/p': page(text('<p>ok</p>'), { load: async () => { if (fail) throw new Error('boom') }, catch: () => Err }),
        '/q': page(text('<p>q</p>'), { load: async () => { throw new Error('layout catches') } }),
      }, { catch: () => Err }),
    })
    start(r)
    await settle()
    await r.navigate('/p')
    await settle()
    expect(app()).toBe('L:boom')
    fail = false
    ;(document.querySelector('button') as HTMLElement).click()
    await settle()
    expect(app()).toBe('L:ok')
    await r.navigate('/q')
    await settle()
    expect(app()).toBe('layout catches')
  })
  it('pending and pending.to while a navigation runs; onNavigate can cancel', async () => {
    const r = router({ '/': page(text('<p>home</p>')), '/slow': page(text('<p>slow</p>'), { load: () => wait(20) }), '/no': page(text('<p>no</p>')) })
    start(r)
    await settle()
    const seen: [boolean, string | undefined][] = []
    effect(() => void seen.push([r.pending(), r.pending.to()?.path]))
    const p = r.navigate('/slow')
    await wait(5)
    expect(r.pending()).toBe(true)
    await p
    await settle()
    expect(r.pending()).toBe(false)
    expect(seen).toContainEqual([true, '/slow'])
    const off = r.onNavigate((_, to) => (to.path === '/no' ? false : undefined))
    await r.navigate('/no')
    await settle()
    expect(app()).toBe('slow')
    off()
  })
  it('query(): reactive, and writing it updates the URL', async () => {
    let q: import("@qatjs/core").Signal<number> | undefined
    const r = router({ '/list': page(() => () => { q = query('page', 1); const p = el('<p></p>'); insert(p, () => 'page ' + q!()); return p }) })
    history.replaceState(null, '', '/list?page=3')
    start(r)
    await settle()
    expect(app()).toBe('page 3')
    q!.set(4)
    expect([app(), location.search]).toEqual(['page 4', '?page=4'])
    q!.set(1)
    expect(location.search).toBe('')
  })
  it('keep: instances (and their state) survive; LRU eviction disposes with max', async () => {
    const disposed: string[] = []
    const Counter = () => {
      const n = signal(0)
      const id = params().id
      onCleanup(() => disposed.push(id))
      const b = el('<button></button>')
      insert(b, () => id + ':' + n())
      b.addEventListener('click', () => n.set(n() + 1))
      return b
    }
    const r = router({ '/c/:id': page(() => Counter, { keep: { max: 2 } }) })
    history.replaceState(null, '', '/c/a')
    start(r)
    await settle()
    ;(document.querySelector('button') as HTMLElement).click()
    expect(app()).toBe('a:1')
    await r.navigate('/c/b')
    await settle()
    await r.navigate('/c/a')
    await settle()
    expect(app()).toBe('a:1') // state kept
    await r.navigate('/c/c')
    await settle()
    expect(disposed).toEqual(['b']) // max 2: the least recently used goes
  })
  it('defer: renders at once with { loading }, then { value }', async () => {
    const P = (props: { data: { loading?: boolean; value?: string } }) => {
      const p = el('<p></p>')
      insert(p, () => (props.data.loading ? 'loading' : props.data.value!))
      return p
    }
    const r = router({ '/': page(text('<p>home</p>')), '/d': page(() => P, { defer: true, load: () => wait(150).then(() => 'done') }) })
    start(r)
    await settle()
    await r.navigate('/d')
    await settle()
    expect(app()).toBe('loading')
    await wait(160)
    expect(app()).toBe('done')
  })
  it('<a data-no-router> and other origins are left to the browser', async () => {
    start(router({ '/': page(text('<p><a href="/x" data-no-router>x</a><a href="https://example.com/">e</a></p>')), '/x': page(text('<p>x</p>')) }))
    await settle()
    const spy = vi.fn((e: Event) => e.preventDefault())
    addEventListener('click', spy)
    click('/x')
    removeEventListener('click', spy)
    await settle()
    expect(app()).toBe('xe')
    expect(spy.mock.calls[0][0].defaultPrevented).toBe(true) // only our spy prevented it
  })
  it('prefetch on hover: the load starts early and the navigation reuses it', async () => {
    const load = vi.fn(async () => 'v')
    const r = router({ '/': page(text('<p><a href="/p">go</a></p>')), '/p': page(() => (props: { data: string }) => el(`<p>${props.data}</p>`), { load }) })
    start(r)
    await settle()
    document.querySelector('a')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await wait(5)
    expect(load).toHaveBeenCalledTimes(1)
    click('/p')
    await settle()
    expect([app(), load.mock.calls.length]).toEqual(['v', 1])
  })
  it('a guard is asked about where the navigation goes: the pattern, the params, the url (no request in the browser)', async () => {
    const seen: unknown[] = []
    start(router({ '/': page(text('<p>home</p>')), '/orders/:id': guard((to) => (seen.push([to.path, to.params.id, to.url.search, to.request]), to.params.id != '0'), page(text('<p>order</p>')), { redirect: '/' }) }))
    await settle()
    await navigate('/orders/7?x=1')
    await settle()
    expect(app()).toBe('order')
    await navigate('/orders/0')
    await settle()
    expect(app()).toBe('home')
    expect(seen).toEqual([['/orders/:id', '7', '?x=1', undefined], ['/orders/:id', '0', '', undefined]])
  })
  it('a hover over the link to the page being shown prefetches nothing: its load is not run again', async () => {
    const load = vi.fn(async () => 'v')
    start(router({ '/': page(text('<p>home</p>')), '/p': page(() => () => el('<p><a href="/p">here</a></p>'), { load }) }))
    await settle()
    navigate('/p')
    await settle()
    expect(load).toHaveBeenCalledTimes(1)
    // (what the browser does after a view transition, the pointer still where the click was)
    document.querySelector('a')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    await wait(5)
    expect(load).toHaveBeenCalledTimes(1)
  })
})

describe('focus on route change', () => {
  const active = () => document.activeElement as HTMLElement
  it('not on the first render; after a link, on the new page’s h1 (made focusable with tabindex=-1)', async () => {
    start(router({ '/': page(text('<div><h1>Home</h1><a href="/about">about</a></div>')), '/about': page(text('<div><h1>About</h1><p>text</p></div>')) }))
    await settle()
    expect(active()).toBe(document.body)
    expect(document.querySelector('h1')!.hasAttribute('tabindex')).toBe(false)
    click('/about')
    await settle()
    expect([active().localName, active().textContent, active().getAttribute('tabindex')]).toEqual(['h1', 'About', '-1'])
  })
  it('back/forward moves it too', async () => {
    start(router({ '/': page(text('<div><h1>Home</h1><a href="/b">b</a></div>')), '/b': page(text('<div><h1>B</h1></div>')) }))
    await settle()
    click('/b')
    await settle()
    history.back()
    await wait(20)
    dispatchEvent(new PopStateEvent('popstate'))
    await settle()
    expect(active().textContent).toBe('Home')
  })
  it('the page’s h1, not the layout’s (the page comes after the layout’s header)', async () => {
    const Shell = () => el('<div><header><h1>Shop</h1><a href="/p/2">2</a></header><main><qat-outlet></qat-outlet></main></div>')
    start(router({ '/p': layout(() => Shell, { '/:id': page(() => () => { const p = params(); const h = el('<h1></h1>'); insert(h, () => 'Product ' + p.id); return h }) }) }))
    history.replaceState(null, '', '/p/1')
    await navigate('/p/1')
    await settle()
    click('/p/2')
    await settle()
    expect(active().textContent).toBe('Product 2')
  })
  it('an [autofocus] element of the new page wins over its h1, and keeps its tab order', async () => {
    start(router({ '/': page(text('<div><a href="/form">form</a></div>')), '/form': page(text('<form><h1>Sign in</h1><input name="user" autofocus></form>')) }))
    await settle()
    click('/form')
    await settle()
    expect(active().localName).toBe('input')
    expect(active().tabIndex).toBe(0)
  })
  it('a page without h1: the deepest outlet', async () => {
    const Shell = () => el('<div><nav><a href="/s/b">b</a></nav><qat-outlet></qat-outlet></div>')
    start(router({ '/s': layout(() => Shell, { '/a': page(text('<p>a</p>')), '/b': page(text('<p>b</p>')) }) }))
    history.replaceState(null, '', '/s/a')
    await navigate('/s/a')
    await settle()
    click('/s/b')
    await settle()
    expect([active().localName, active().getAttribute('tabindex'), active().textContent]).toEqual(['qat-outlet', '-1', 'b'])
  })
  it('not while the user types in a field that stays on the page (a layout’s search box)', async () => {
    const Shell = () => el('<div><input type="search" aria-label="Search"><qat-outlet></qat-outlet></div>')
    start(router({ '/r': layout(() => Shell, { '/': page(text('<h1>All</h1>')), '/:q': page(text('<h1>Results</h1>')) }) }))
    history.replaceState(null, '', '/r')
    await navigate('/r')
    await settle()
    const input = document.querySelector('input')!
    input.focus()
    await navigate('/r/tea', { replace: true })
    await settle()
    expect([app(), active()]).toEqual(['Results', input])
  })
  it('query() writes do not navigate, so focus stays', async () => {
    let q: import('@qatjs/core').Signal<number> | undefined
    start(router({ '/': page(text('<div><a href="/list">list</a></div>')), '/list': page(() => () => ((q = query('page', 1)), el('<div><h1>List</h1><button>next</button></div>'))) }))
    await settle()
    click('/list')
    await settle()
    const button = document.querySelector('button')!
    button.focus()
    q!.set(2)
    await settle()
    expect([location.search, active()]).toEqual(['?page=2', button])
  })
})

describe('router: errors, hash links, announcements (Phase 6c, D156)', () => {
  it('a rejecting guard or load goes to onError, then console.error; a guard’s navigation does not happen, a load’s shows its error in the page’s place (D346)', async () => {
    const seen: string[] = []
    onError((e: any) => seen.push(e.message))
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      start(router({ '/': page(text('<p>home</p>')), '/g': guard(() => Promise.reject(new Error('guard')), page(text('<p>g</p>'))), '/l': page(text('<p>l</p>'), { load: () => Promise.reject(new Error('load')) }) }))
      await settle()
      await navigate('/g')
      await settle()
      // (the guard's navigation did not happen: the page and the URL are where they were — the
      // title said so and nothing looked, and the e2e suite that does was not run: D351)
      expect([seen, app(), location.pathname, document.querySelector('[role=alert]')]).toEqual([['guard'], 'home', '/', null])
      await navigate('/l')
      await settle()
      expect([seen, app(), location.pathname]).toEqual([['guard', 'load'], 'load', '/l'])
      // (the message, announced: there was no catch page to show it)
      expect(document.querySelector('[role=alert]')?.textContent).toBe('load')
      expect(err).toHaveBeenCalledTimes(2)
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
      onError(() => {})
      err.mockRestore()
    }
  })
  it('the links to the page being shown say so: aria-current="page", and no longer once it is left (D351)', async () => {
    const nav = `<nav><a id="h" href="/">home</a><a id="a" href="/a?tab=1#top">a</a><a id="x" href="https://example.com/a">out</a><a id="s" href="/a" aria-current="step">step</a></nav>`
    start(router({ '/': page(text(nav + '<p>home</p>')), '/a': page(text(nav + '<p>a</p>')) }))
    await settle()
    const cur = () => ['h', 'a', 'x', 's'].map((id) => document.getElementById(id)!.getAttribute('aria-current'))
    // (the first page too; a link to another origin never; what the app wrote itself stays)
    expect(cur()).toEqual(['page', null, null, 'step'])
    await navigate('/a')
    await settle()
    // (by its path: a query and a fragment are the same page)
    expect(cur()).toEqual([null, 'page', null, 'page'])
    await navigate('/')
    await settle()
    expect(cur()).toEqual(['page', null, null, 'step'])
  })
  it('a link the app marked itself — its section\'s, on a page below it — keeps its mark: the router takes back only its own (D360)', async () => {
    // (the header of a layout: there on every page; "Team" is current on /team and on /team/ada)
    const team = Object.assign(document.createElement('a'), { href: '/team', id: 'team' })
    team.setAttribute('aria-current', 'page')
    document.body.append(team)
    try {
      start(router({ '/': page(text('<p>home</p>')), '/team': page(text('<p>team</p>')), '/team/:name': page(text('<p>one</p>')) }))
      await settle()
      await navigate('/team/ada')
      await settle()
      expect(team.getAttribute('aria-current')).toBe('page')
      // (through the page it is a link to, where the router would have marked it too)
      await navigate('/team')
      await settle()
      await navigate('/team/ada')
      await settle()
      expect(team.getAttribute('aria-current')).toBe('page')
    } finally {
      team.remove()
    }
  })
  it('a link that comes later — a list that arrives, a menu that opens — is marked when it comes (D354)', async () => {
    start(router({ '/': page(text('<p>home</p>')), '/a': page(text('<nav id="menu"></nav><p>a</p>')) }))
    await settle()
    await navigate('/a')
    await settle()
    document.getElementById('menu')!.innerHTML = '<ul><li><a id="late" href="/a#x">a</a></li><li><a id="other" href="/">home</a></li></ul>'
    await settle()
    expect(['late', 'other'].map((id) => document.getElementById(id)!.getAttribute('aria-current'))).toEqual(['page', null])
    // (and the link itself, added alone)
    const one = Object.assign(document.createElement('a'), { href: '/a', id: 'one' })
    document.getElementById('menu')!.append(one)
    await settle()
    expect(one.getAttribute('aria-current')).toBe('page')
  })
  it('a same-document #hash link is left to the browser; a hash-only popstate does not navigate', async () => {
    let renders = 0
    start(router({ '/': page(() => () => (renders++, el('<p>home <a href="#part">part</a> <a href="/#part">also</a></p>'))) }))
    await settle()
    const e = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.querySelector('a[href="#part"]')!.dispatchEvent(e)
    const f = new MouseEvent('click', { bubbles: true, cancelable: true })
    document.querySelector('a[href="/#part"]')!.dispatchEvent(f)
    expect([e.defaultPrevented, f.defaultPrevented]).toEqual([false, false])
    history.pushState(null, '', '/#part')
    dispatchEvent(new PopStateEvent('popstate'))
    await settle()
    expect(renders).toBe(1)
  })
  it('after each navigation the page title is announced in a polite live region (not on the first render)', async () => {
    start(router({ '/': page(text('<p>home</p>')), '/b': page(() => () => ((document.title = 'B page'), el('<p>b</p>'))) }))
    await settle()
    const live = document.querySelector('[aria-live="polite"]')!
    expect(live.textContent).toBe('')
    await navigate('/b')
    await settle()
    expect(live.textContent).toBe('B page')
    dispose?.()
    expect(document.querySelector('[aria-live]')).toBeNull()
    dispose = undefined
  })
  it('a page whose setup throws: its catch page is shown; with none, the error’s message in its place (not the page before, under the new URL)', async () => {
    const errors: string[] = []
    onError((e) => errors.push((e as Error).message))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const boom = () => () => {
      throw new Error('setup')
    }
    start(
      router({
        '/': layout(text('<div>L<qat-outlet></qat-outlet></div>'), {
          '/': page(text('<p>home</p>')),
          '/caught': page(boom, { catch: () => (p: any) => el(`<p>caught ${p.error.message}</p>`) }),
          '/bare': page(boom),
        }),
      }),
    )
    await settle()
    expect(app()).toBe('Lhome')
    await navigate('/caught')
    await settle()
    expect([app(), location.pathname]).toEqual(['Lcaught setup', '/caught'])
    await navigate('/bare')
    await settle()
    expect([app(), location.pathname, errors]).toEqual(['Lsetup', '/bare', ['setup']])
    await navigate('/')
    await settle()
    expect(app()).toBe('Lhome')
    log.mockRestore()
    onError(() => {})
  })
  it('query().set inside an effect does not make the effect depend on the route (no loop)', async () => {
    start(router({ '/': page(text('<p>home</p>')) }))
    await settle()
    const q = query('q', '')
    const term = signal('a')
    let runs = 0
    const stop = effect(() => {
      if (++runs > 20) throw new Error('loop')
      q.set(term())
    })
    expect([runs, location.search]).toEqual([1, '?q=a'])
    term.set('b')
    expect([runs, location.search, q()]).toEqual([2, '?q=b', 'b'])
    stop()
  })
  it('a layout that stays keeps its data when the page below fails into its catch', async () => {
    const seen: unknown[] = []
    const Layout = () => (props: any) => (effect(() => void seen.push(props.data)), el('<div>L<qat-outlet></qat-outlet></div>'))
    history.replaceState(null, '', '/u')
    start(
      router({
        '/u': layout(
          Layout,
          { '/': page(text('<p>list</p>')), '/bad': page(text('<p>bad</p>'), { load: () => Promise.reject(new Error('boom')), catch: () => () => el('<p>caught</p>') }) },
          { load: () => ({ user: 'ada' }) },
        ),
      }),
    )
    await settle()
    await navigate('/u/bad')
    await settle()
    expect(app()).toBe('Lcaught')
    expect(seen).toEqual([{ user: 'ada' }])
  })
  it('a URL with a malformed %-escape is the * route, not an error', async () => {
    const errors: unknown[] = []
    onError((e) => errors.push(e))
    start(router({ '/': page(text('<p>home</p>')), '/u/:id': page(text('<p>user</p>')), '*': page(text('<p>404</p>')) }))
    await settle()
    await navigate('/u/%E0%A4%A')
    await settle()
    expect([app(), errors]).toEqual(['404', []])
    await navigate('/u/a%20b')
    await settle()
    expect(app()).toBe('user')
    onError(() => {})
  })
  it("a path's characters are literal: '/v1.0/x' is not '/v1X0/x'", async () => {
    start(router({ '/': page(text('<p>home</p>')), '/v1.0/x': page(text('<p>v1</p>')), '/a+b/:id': page(text('<p>plus</p>')), '*': page(text('<p>404</p>')) }))
    await settle()
    await navigate('/v1X0/x')
    await settle()
    expect(app()).toBe('404')
    await navigate('/v1.0/x')
    await settle()
    expect(app()).toBe('v1')
    await navigate('/a+b/7')
    await settle()
    expect(app()).toBe('plus')
    await navigate('/aab/7')
    await settle()
    expect(app()).toBe('404')
  })
})

describe('a path as the browser gives it, and a query as someone typed it (D355)', () => {
  it('a route written with letters outside ASCII matches: the browser’s path has them percent-encoded, always', async () => {
    // (`/haqqımızda` was a route nobody could open: location.pathname is /haqq%C4%B1m%C4%B1zda)
    start(router({ '/': page(text('<p>home</p>')), '/haqqımızda': page(text('<p>haqqımızda</p>')), '/istifadəçi/:ad': page(text('<p>istifadəçi</p>')), '/a b/:x': page(text('<p>space</p>')), '*': page(text('<p>404</p>')) }))
    await settle()
    for (const [to, shown] of [['/haqq%C4%B1m%C4%B1zda', 'haqqımızda'], ['/haqqımızda', 'haqqımızda'], ['/istifad%C9%99%C3%A7i/%C5%9F%C9%99n', 'istifadəçi'], ['/a%20b/1', 'space'], ['/haqqimizda', '404']] as const) {
      await navigate(to)
      await settle()
      expect(app(), to).toBe(shown)
    }
  })
  it('query(name, 1) of a value that is no number is its fallback, not NaN; an empty one too', async () => {
    history.replaceState(null, '', '/?page=abc&size=&ok=3&float=1.5&exp=1e2')
    start(router({ '/': page(text('<p>home</p>')) }))
    await settle()
    expect([query('page', 1)(), query('size', 20)(), query('ok', 1)(), query('float', 0)(), query('exp', 0)(), query('none', 7)()]).toEqual([1, 20, 3, 1.5, 100, 7])
    expect(query('size', 'm')()).toBe('')
  })
  it('written with no value — undefined, null, NaN — the param goes, as when it is its fallback', async () => {
    history.replaceState(null, '', '/?q=old&page=4')
    start(router({ '/': page(text('<p>home</p>')) }))
    await settle()
    const q = query('q', '')
    const n = query('page', 1)
    q.set(undefined as any)
    expect([location.search, q()]).toEqual(['?page=4', ''])
    n.set(NaN)
    expect([location.search, n()]).toEqual(['', 1])
    q.set(null as any)
    expect(location.search).toBe('')
    q.set('a&b #c')
    expect([location.search, q()]).toEqual(['?q=a%26b+%23c', 'a&b #c'])
  })
})
