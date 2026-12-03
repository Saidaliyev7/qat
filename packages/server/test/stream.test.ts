// Streaming without boundary components (DESIGN.md §4), and the per-signal cache (§3).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TEMPLATE, build } from './harness'

afterEach(() => {
  vi.restoreAllMocks()
  delete (globalThis as any).__calls
})

/** the response's chunks as they arrive, with the time each came (ms after the request) */
async function chunks(res: Response) {
  const out: { t: number; text: string }[] = []
  const t0 = Date.now()
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    out.push({ t: Date.now() - t0, text: dec.decode(value) })
  }
  return out
}

async function handlerFor(entry: string, o: Record<string, unknown> = {}) {
  vi.resetModules()
  const server = await import('@qatjs/server')
  const app = (await import(/* @vite-ignore */ entry)).default
  return { server, handler: server.createHandler({ app, template: TEMPLATE, mode: 'server', ...o } as any) }
}

const STREAMED = `
const later = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms))
export default function Page() {
  let slow = load(() => later(90, 'slow data'))
  let fast = load(() => later(50, 'fast data'))
  let seo = load(() => later(30, 'critical data'), { stream: 'critical' })
  return (
    <main>
      <h1>{seo.data}</h1>
      <p class="slow">{if (slow.loading)}…slow{else}{slow.data}{/if}</p>
      <p class="fast">{if (fast.loading)}…fast{else}{fast.data}{/if}</p>
    </main>
  )
}`

describe('streaming', () => {
  it("the page at once with each pending load's skeleton; data chunks in completion order; critical blocks", async () => {
    const f = build({ 'page.qx': STREAMED })
    const { handler } = await handlerFor(f.server)
    const t0 = Date.now()
    const res = await handler(new Request('http://localhost/'))
    const got = await chunks(res)
    // the first chunk: the whole document, once the critical load is in (≈30 ms), before the others
    const first = got[0].text
    expect(first).toContain('<h1><!--,-->critical data</h1>')
    expect(first).toContain('…slow')
    expect(first).toContain('…fast')
    expect(first).toContain('<script type="qat/state" id="qat-state">')
    expect(first).not.toContain('qat/data')
    // the critical load is in the state: settled; the others are pending (their markers)
    const state = JSON.parse(/<script type="qat\/state" id="qat-state">(.*?)<\/script>/.exec(first)![1])
    expect(state.l[2]).toEqual(['critical data'])
    expect(state.p).toEqual([0, 1])
    // then each load as it settles: fast (id 1) before slow (id 0), then the closing tags
    const rest = got.slice(1).map((c) => c.text).join('')
    const order = [...rest.matchAll(/<script type="qat\/data" for="(\d+)" id="qat-d\d+">(.*?)<\/script>/g)].map((m) => [m[1], JSON.parse(m[2])])
    expect(order).toEqual([['1', ['fast data']], ['0', ['slow data']]])
    expect(rest.endsWith('</body></html>')).toBe(true)
    expect(Date.now() - t0).toBeGreaterThanOrEqual(85)
    expect(got.length).toBeGreaterThanOrEqual(3)
  })

  it('without stream: critical nothing blocks the first chunk', async () => {
    const f = build({ 'page.qx': STREAMED.replace(", { stream: 'critical' }", '') })
    const { handler } = await handlerFor(f.server)
    const res = await handler(new Request('http://localhost/'))
    const got = await chunks(res)
    expect(got[0].t).toBeLessThan(25)
    const ids = [...got.slice(1).map((c) => c.text).join('').matchAll(/id="qat-d(\d+)"/g)].map((m) => m[1])
    expect(ids).toEqual(['2', '1', '0']) // the third load 30 ms, fast 50 ms, slow 90 ms
  })

  it('a load that settles after the pass, before the page is written: its value is in the markup, so it is a seed', async () => {
    // (the server DOM stays reactive until it is serialized: texts and blocks show the value; a
    // streamed chunk instead would start the browser on loading, against the markup it claims)
    const f = build({
      'page.qx': `export default function Page() {
  let a = load(async () => 'now')
  let b = load(async () => ['x', 'y'])
  return <main><p class="a">{a.data}</p>{if (b.loading)}<p class="wait">…</p>{else}<ul>{for (const v of b.data)}<li key={v}>{v}</li>{/for}</ul>{/if}</main>
}`,
    })
    const { handler } = await handlerFor(f.server)
    const html = await (await handler(new Request('http://localhost/'))).text()
    expect(html).toContain('<p class="a"><!--,-->now</p>')
    expect(html).not.toContain('class="wait"')
    const state = JSON.parse(/<script type="qat\/state" id="qat-state">(.*?)<\/script>/.exec(html)![1])
    expect(state.l).toEqual({ 0: ['now'], 1: [['x', 'y']] })
    expect(state.p).toEqual([])
    expect(html).not.toContain('qat/data')
  })
})

const CACHED = `
const calls = () => (globalThis.__calls ??= { static: 0, fresh: 0, user: 0 })
export default function Page() {
  let a = load(() => Promise.resolve('static #' + ++calls().static), { cache: 'static', stream: 'critical' })
  let b = load(() => Promise.resolve('5m #' + ++calls().fresh), { cache: '5m', stream: 'critical' })
  let c = load(() => Promise.resolve('user #' + ++calls().user), { cache: 'user', stream: 'critical' })
  return <main><p class="a">{a.data}</p><p class="b">{b.data}</p><p class="c">{c.loading ? 'skeleton' : c.data}</p></main>
}`
const text = (html: string, cls: string) => new RegExp(`<p class="${cls}">(?:<!--,-->)?([^<]*)`).exec(html)![1]

describe('the per-signal cache', () => {
  it("static once, '5m' stale-while-revalidate, 'user' never — under a mocked clock", async () => {
    const f = build({ 'page.qx': CACHED })
    const { handler, server } = await handlerFor(f.server)
    server.serverCache.clear()
    let now = Date.parse('2026-10-20T10:00:00Z')
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const get = async () => {
      const html = await (await handler(new Request('http://localhost/'))).text()
      return { a: text(html, 'a'), b: text(html, 'b'), c: text(html, 'c') }
    }
    expect(await get()).toEqual({ a: 'static #1', b: '5m #1', c: 'user #1' })
    now += 60_000 // 1 min: all fresh
    expect(await get()).toEqual({ a: 'static #1', b: '5m #1', c: 'user #2' })
    now += 5 * 60_000 // 6 min: '5m' is stale — served, and revalidated in the background
    expect(await get()).toEqual({ a: 'static #1', b: '5m #1', c: 'user #3' })
    await new Promise((r) => setTimeout(r, 5))
    expect(await get()).toEqual({ a: 'static #1', b: '5m #2', c: 'user #4' })
    now += 365 * 864e5 // a year later: 'static' still the build's value
    const late = await get()
    expect(late.a).toBe('static #1')
    expect((globalThis as any).__calls).toEqual({ static: 1, fresh: 3, user: 5 })
  })

  it("a static route has no user: 'user' loads render their skeleton, the browser loads them", async () => {
    const f = build({ 'page.qx': CACHED })
    const { handler, server } = await handlerFor(f.server, { mode: 'static' })
    server.serverCache.clear()
    const html = await (await handler(new Request('http://localhost/'))).text()
    expect(text(html, 'c')).toBe('skeleton')
    expect((globalThis as any).__calls.user).toBe(0)
    const state = JSON.parse(/<script type="qat\/state" id="qat-state">(.*?)<\/script>/.exec(html)![1])
    expect(state.l[2]).toBeUndefined()
    expect(state.p).not.toContain(2)
  })
})

describe('what a shared value is kept under, and a load across the passes of one request (D365)', () => {
  const later = `const later = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms))\n`
  const body = async (handler: any, url: string) => (((globalThis as any).__q = new URL(url).searchParams.get('q')), (await handler(new Request(url))).text())
  const p = (html: string, cls: string) => new RegExp(`<p class="${cls}">(?:<!--,-->)?([^<]*)`).exec(html)?.[1]

  it('the query and the host are part of it; a `static` value is the path’s', async () => {
    const f = build({
      // (what the page was asked for, as a route's `query('q')` gives it)
      'page.qx': `export default function Page() {
  let found = load(() => Promise.resolve('results for ' + globalThis.__q), { cache: '5m', stream: 'critical' })
  let fixed = load(() => Promise.resolve('fixed #' + (globalThis.__calls = (globalThis.__calls ?? 0) + 1)), { cache: 'static', stream: 'critical' })
  return <main><p class="f">{found.data}</p><p class="s">{fixed.data}</p></main>
}`,
    })
    const { handler, server } = await handlerFor(f.server)
    server.serverCache.clear()
    expect(p(await body(handler, 'http://a.test/?q=apples'), 'f')).toBe('results for apples')
    // (it was the path alone: bananas were given the apples)
    expect(p(await body(handler, 'http://a.test/?q=bananas'), 'f')).toBe('results for bananas')
    // (the same names in another order are one value; another host is another)
    const keys = () => [...server.serverCache.keys()].filter((k: string) => k.includes('?')).length
    await body(handler, 'http://a.test/?q=apples&page=2')
    const n = keys()
    await body(handler, 'http://a.test/?page=2&q=apples')
    expect(keys()).toBe(n)
    await body(handler, 'http://b.test/?page=2&q=apples')
    expect(keys()).toBe(n + 1)
    // (`static`: once, whatever the query or the host)
    expect(p(await body(handler, 'http://b.test/?x=1'), 's')).toBe('fixed #1')
    delete (globalThis as any).__calls
    delete (globalThis as any).__q
  })

  it('a child rendered for one visitor and not the next does not move the others’ values', async () => {
    const f = build({
      'page.qx': `import Stats from './stats.qx'\nimport Found from './found.qx'
export default function Page() {
  return <main>{if (globalThis.__admin)}<Stats/>{/if}<Found/></main>
}`,
      'stats.qx': `export default function Stats() { let s = load(() => Promise.resolve('ADMIN-STATS'), { cache: '5m', stream: 'critical' }); return <p class="s">{s.data}</p> }`,
      'found.qx': `export default function Found() { let f = load(() => Promise.resolve('found'), { cache: '5m', stream: 'critical' }); return <p class="f">{f.data}</p> }`,
    })
    const { handler, server } = await handlerFor(f.server)
    server.serverCache.clear()
    ;(globalThis as any).__admin = true
    expect(p(await body(handler, 'http://a.test/'), 'f')).toBe('found')
    ;(globalThis as any).__admin = false
    const html = await body(handler, 'http://a.test/')
    delete (globalThis as any).__admin
    // (it was `found:ADMIN-STATS`, in the markup and in the state)
    expect(p(html, 'f')).toBe('found')
    expect(html).not.toContain('ADMIN-STATS')
  })

  it('a load made once for each row is not shared without a key: a row is not given another’s', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const f = build({
      'page.qx': `import Price from './price.qx'
export default function Page() {
  return <ul>{for (const id of globalThis.__rows)}<Price id={id}/>{/for}</ul>
}`,
      'price.qx': `export default function Price({ id }) { let v = load(() => Promise.resolve('price of ' + id), { cache: '5m', stream: 'critical' }); return <li>{v.data}</li> }`,
    })
    const { handler, server } = await handlerFor(f.server)
    server.serverCache.clear()
    const rows = async (ids: string[]) => (((globalThis as any).__rows = ids), [...(await body(handler, 'http://a.test/')).matchAll(/<li>(?:<!--,-->)?([^<]*)/g)].map((m) => m[1]))
    expect(await rows(['a', 'b'])).toEqual(['price of a', 'price of b'])
    expect(await rows(['b', 'a'])).toEqual(['price of b', 'price of a'])
    expect(await rows(['c'])).toEqual(['price of c'])
    delete (globalThis as any).__rows
    expect(warn.mock.calls.filter((c) => /rendered more than once/.test(String(c[0]))).length).toBe(1)
  })

  it('a load another’s value reveals does not take its neighbour’s request in the second pass', async () => {
    const f = build({
      'page.qx': `import Stats from './stats.qx'\nimport Found from './found.qx'\n${later}
export default function Page() {
  let who = load(() => later(20, 'admin'), { stream: 'critical' })
  return <main>{if (who.data)}<Stats/>{/if}<Found/></main>
}`,
      'stats.qx': `${later}export default function Stats() { let s = load(() => later(40, 'STATS')); return <p class="s">{s.loading ? 'load-s' : s.data}</p> }`,
      'found.qx': `${later}export default function Found() { let f = load(() => later(5, 'FOUND'), { stream: 'critical' }); return <p class="f">{f.loading ? 'load-f' : f.data}</p> }`,
    })
    const { handler } = await handlerFor(f.server)
    const html = await body(handler, 'http://a.test/')
    // (it was `S: FOUND` and `F: load-f`: each load after the new one took the record before it)
    expect([p(html, 's'), p(html, 'f')]).toEqual(['load-s', 'FOUND'])
    // (and the value that streams in after is the new load's own, under its place in the last pass)
    expect(html).toMatch(/qat\/data[^>]*>\[1,\["STATS"\]\]|"STATS"/)
  })
})
