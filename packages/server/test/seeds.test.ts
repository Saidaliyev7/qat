// QX-RESUME-LARGE-SEED: a server-rendered page whose seeds (its qat/state script) exceed 50 kB is
// reported once per path, with its largest parts; the page itself passes through unchanged.
import { describe, expect, it } from 'vitest'
import { SEED_MAX, seedWarning, withSeedCheck } from '../src/seeds'

const page = (state: unknown) => `<!doctype html><html><body><div id="app"></div><script type="qat/state" id="qat-state">${JSON.stringify(state)}</script></body></html>`
const big = { r: 'app', l: { 0: [{ rows: 'x'.repeat(30_000) }], 1: [[1, 2, 3]] }, p: [], d: { 4: [{ list: 'y'.repeat(40_000) }] }, dp: [], m: [] }

/** a handler that streams `html` in small chunks */
const serve = (html: string) => async () =>
  new Response(
    new ReadableStream({
      start(c) {
        const b = new TextEncoder().encode(html)
        for (let i = 0; i < b.length; i += 1000) c.enqueue(b.slice(i, i + 1000))
        c.close()
      },
    }),
    { headers: { 'content-type': 'text/html; charset=utf-8' } },
  )

describe('QX-RESUME-LARGE-SEED', () => {
  it('reports a page over 50 kB once, with its largest parts', async () => {
    const warnings: any[] = []
    const h = withSeedCheck(serve(page(big)), { onWarn: (w) => warnings.push(w) })
    const text = await (await h(new Request('http://localhost/report'))).text()
    expect(text).toBe(page(big))
    await (await h(new Request('http://localhost/report'))).text()
    expect(warnings.length).toBe(1)
    const [w] = warnings
    expect(w).toMatchObject({ code: 'QX-RESUME-LARGE-SEED', severity: 'warning', version: 1, route: '/report', max: SEED_MAX })
    expect(w.$schema).toMatch(/server-warning/)
    expect(w.size).toBeGreaterThan(70_000)
    expect(w.top.map((t: any) => t.what)).toEqual(['route data #4', 'load #0', 'load #1'])
    expect(w.message).toContain("`stream: 'deferred'`")
    expect(w.message).toContain("`cache: 'user'`")
    expect(w.message).toContain('route data #4 40 kB')
    expect(w.message).toContain('already resolved at render time is seeded, not streamed')
  })
  it('names the sync limit only when a load is among the largest parts', () => {
    const routeOnly = { r: 'app', l: {}, d: { 1: ['z'.repeat(60_000)] } }
    expect(seedWarning('/r', JSON.stringify(routeOnly))!.message).not.toContain('already resolved')
    expect(seedWarning('/l', JSON.stringify({ r: 'app', l: { 0: ['z'.repeat(60_000)] }, d: {} }))!.message).toMatch(/seeded, not streamed, even with `stream: 'deferred'`/)
  })
  it('a small page, a page without state, another content type: nothing', async () => {
    const warnings: any[] = []
    const onWarn = (w: any) => warnings.push(w)
    await (await withSeedCheck(serve(page({ l: { 0: [1] }, d: {} })), { onWarn })(new Request('http://localhost/a'))).text()
    await (await withSeedCheck(serve('<!doctype html><p>shell</p>'), { onWarn })(new Request('http://localhost/b'))).text()
    await (await withSeedCheck(async () => new Response('{}', { headers: { 'content-type': 'application/json' } }), { onWarn })(new Request('http://localhost/c'))).text()
    expect(warnings).toEqual([])
    expect(seedWarning('/x', JSON.stringify(big), 1e6)).toBeNull()
  })
})
