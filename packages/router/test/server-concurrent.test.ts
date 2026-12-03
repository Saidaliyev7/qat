// Requests that arrive together, before a lazy child table is loaded (a layout whose children are
// `() => import(…)`, a federation remote's routes), expand it once. Each expanded it for itself:
// the second found its route gone from the list and replaced the list's last route — the `*` one —
// with the table again, and from then on an unknown path was a 200 with nothing in it.
import { describe, expect, it } from 'vitest'
import { layout, page, resolve, router } from '../src/server'

const comp = (name: string) => () => ({ default: () => name })
const later = <T>(ms: number, v: () => T) => new Promise<T>((ok, no) => setTimeout(() => { try { ok(v()) } catch (e) { no(e) } }, ms))
const paths = (r: any) => r._r.map((x: any) => x._path)
const go = (r: any, p: string) => resolve(r, new URL(p, 'http://x'))

describe('server resolve: a lazy table and the requests that arrive before it is loaded', () => {
  it('one table, several first requests: the list is what one request leaves', async () => {
    let loads = 0
    const make = () =>
      router({
        '/': page(comp('home')),
        '/account/**': layout(comp('account-shell'), () => (loads++, later(10, () => ({ default: { '/': page(comp('account')), '/orders': page(comp('orders')) } })))),
        '/about': page(comp('about')),
        '*': page(comp('missing')),
      })
    const one = make()
    await go(one, '/account/')
    const want = paths(one)
    expect(want).toEqual(['/', '/account', '/account/orders', '/about', '*'])
    loads = 0
    const r = make()
    const got = await Promise.all([go(r, '/account/'), go(r, '/account/orders'), go(r, '/account/'), go(r, '/account/nope'), go(r, '/account/orders')])
    expect(got.map((x) => [x.status, x.levels.length])).toEqual([[200, 2], [200, 2], [200, 2], [404, 1], [200, 2]])
    expect(loads).toBe(1)
    expect(paths(r)).toEqual(want)
    // (the `*` route is still there: an unknown path is a 404, and the routes beside the table are theirs)
    const gone = await go(r, '/nope')
    expect([gone.status, gone.levels.length, gone.route.path]).toEqual([404, 1, '*'])
    expect((await go(r, '/about')).status).toBe(200)
    expect((await go(r, '/account/orders')).levels.length).toBe(2)
    expect(loads).toBe(1)
  })

  it('two tables, first requests into both at once', async () => {
    const r = router({
      '/': page(comp('home')),
      '/a/**': layout(comp('a-shell'), () => later(15, () => ({ default: { '/': page(comp('a')), '/x': page(comp('ax')) } }))),
      '/b/**': layout(comp('b-shell'), () => later(5, () => ({ default: { '/': page(comp('b')), '/y': page(comp('by')) } }))),
      '*': page(comp('missing')),
    })
    const got = await Promise.all([go(r, '/a/'), go(r, '/b/y'), go(r, '/a/x'), go(r, '/b/'), go(r, '/nope'), go(r, '/b/y')])
    expect(got.map((x) => x.status)).toEqual([200, 200, 200, 200, 404, 200])
    expect(paths(r)).toEqual(['/', '/a', '/a/x', '/b', '/b/y', '*'])
    expect((await go(r, '/nope')).status).toBe(404)
  })

  it('a table that fails to load fails each request that waited, and is asked for again', async () => {
    let loads = 0
    const r = router({
      '/': page(comp('home')),
      '/a/**': layout(comp('a-shell'), () => later(5, () => { if (!loads++) throw new Error('down'); return { default: { '/': page(comp('a')) } } })),
      '*': page(comp('missing')),
    })
    const first = await Promise.allSettled([go(r, '/a/'), go(r, '/a/')])
    expect(first.map((x) => x.status)).toEqual(['rejected', 'rejected'])
    expect(paths(r)).toEqual(['/', '/a/**', '*'])
    expect((await go(r, '/a/')).status).toBe(200)
    expect(paths(r)).toEqual(['/', '/a', '*'])
    expect(loads).toBe(2)
  })

  it('a stand-in for a remote that is down (`once`), asked for by several requests at once: put back once, and tried again', async () => {
    let loads = 0
    const r = router({
      '/': page(comp('home')),
      '/account/**': layout(comp('account-shell'), () => later(5, () => ({ default: { '/': page(comp('account')), '/orders': page(comp('orders')) } }))),
      '/pay/**': layout(comp('pay-shell'), () => (loads++, later(10, () => ({ default: { '/': page(comp('pay-fallback')) }, once: true }) as any))),
      // (a stand-in with no route of its own: it goes back where it stood, not after the `*` route)
      '/chat/**': layout(comp('chat-shell'), () => later(10, () => ({ default: {}, once: true }) as any)),
      '/about': page(comp('about')),
      '*': page(comp('missing')),
    })
    const before = ['/', '/account/**', '/pay/**', '/chat/**', '/about', '*']
    expect((await go(r, '/')).status).toBe(200)
    expect(paths(r)).toEqual(before)
    const got = await Promise.all([go(r, '/pay/'), go(r, '/pay/'), go(r, '/account/orders'), go(r, '/pay/'), go(r, '/chat/'), go(r, '/chat/'), go(r, '/nope')])
    expect(got.map((x) => x.status)).toEqual([200, 200, 200, 200, 404, 404, 404])
    expect(got[0].levels.length).toBe(2)
    expect(loads).toBe(1)
    // (the remotes are lazy again, each where it stood; the table that loaded stays expanded)
    expect(paths(r)).toEqual(['/', '/account', '/account/orders', '/pay/**', '/chat/**', '/about', '*'])
    await Promise.all([go(r, '/pay/'), go(r, '/pay/')])
    expect(loads).toBe(2)
    expect(paths(r)).toEqual(['/', '/account', '/account/orders', '/pay/**', '/chat/**', '/about', '*'])
    expect((await go(r, '/nope')).status).toBe(404)
    expect((await go(r, '/about')).status).toBe(200)
  })
})
