// A federation remote that could not be loaded (`{ default, once: true }`, a stand-in for one
// request) must not re-flatten the table: a remote already expanded in place beside it would be
// flattened again under its `/**` prefix (an invalid pattern) and every later request would fail.
import { describe, expect, it } from 'vitest'
import { layout, page, query, resolve, router, serve } from '../src/server'

const comp = (name: string) => () => ({ default: () => name })

describe('server resolve: a remote that failed is retried, the rest of the table untouched', () => {
  it('a fragment remote expanded in place survives a failed remote beside it', async () => {
    let loads = 0
    const r = router({
      '/': page(comp('home')),
      // (expanded in place on its first visit, like a fragment remote)
      '/account/**': layout(comp('account-shell'), () => Promise.resolve({ default: { '/': page(comp('account')), '/orders': page(comp('orders')) } })),
      // (a remote that is down: a client-rendered stand-in, for this request only)
      '/pay/**': layout(comp('pay-shell'), () => (loads++, Promise.resolve({ default: { '/': page(comp('pay-fallback')) }, once: true } as any))),
    })
    const go = (p: string) => resolve(r, new URL(p, 'http://x'))
    expect((await go('/account/')).status).toBe(200)
    expect((await go('/pay/')).status).toBe(200)
    // (the next requests: no SyntaxError from a re-flattened `/account/**`)
    expect((await go('/account/')).status).toBe(200)
    expect((await go('/account/orders')).status).toBe(200)
    expect((await go('/')).status).toBe(200)
    expect((await go('/pay/')).status).toBe(200)
    expect(loads).toBe(2) // (the failed remote is tried again on the next request)
  })
})

describe('server: routes.route() is the request being rendered', () => {
  it('each pass reads its own route, not the first one’s', async () => {
    const r = router({ '/': page(comp('home')), '/docs/:slug': page(comp('doc')) })
    const seen: string[] = []
    for (const p of ['/', '/docs/router', '/docs/state']) {
      const res = await resolve(r, new URL(p, 'http://x'))
      serve(res, () => seen.push(r.route().url.pathname + ' ' + (r.route().params.slug ?? '')))
    }
    expect(seen).toEqual(['/ ', '/docs/router router', '/docs/state state'])
  })
})

// query() on the server reads a number's param as the browser's does (D356): `?page=abc` and
// `?page=` are the fallback. D355 made it so in the browser alone — the server's page still said
// NaN (a range slider's "NaN ₼" in examples/market, found in the Edge Runtime), and the browser,
// resuming it, another value.
describe('server query()', () => {
  it('a number’s param that is no number is the fallback, on the server as in the browser', async () => {
    const r = router({ '/list': page(comp('list')) })
    const read = async (url: string) => serve(await resolve(r, new URL(url, 'http://x')), () => [query('page', 1)(), query('size', 20)(), query('q', 'all')()])
    expect(await read('/list?page=abc&size=&q=')).toEqual([1, 20, ''])
    expect(await read('/list?page=NaN')).toEqual([1, 20, 'all'])
    expect(await read('/list?page=3&size=1e2&q=lamp')).toEqual([3, 100, 'lamp'])
  })
})
