// @vitest-environment happy-dom
import { signal } from '@qatjs/core'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { Router } from '../../router/src'
import type { VitalsOptions } from '../src'

/** PerformanceObserver stand-in: what each observer was asked to observe, and a way to feed it */
class FakeObserver {
  static all: FakeObserver[] = []
  types: PerformanceObserverInit[] = []
  constructor(public fn: (list: { getEntries: () => unknown[] }) => void) {
    FakeObserver.all.push(this)
  }
  observe(o: PerformanceObserverInit) {
    this.types.push(o)
  }
  emit(...entries: object[]) {
    this.fn({ getEntries: () => entries })
  }
}
const observer = () => FakeObserver.all.at(-1)!

let beacons: [string, unknown][]
let hidden = false
const hide = () => ((hidden = true), document.dispatchEvent(new Event('visibilitychange', { bubbles: true })), (hidden = false))

beforeEach(() => {
  FakeObserver.all = []
  beacons = []
  vi.stubGlobal('PerformanceObserver', FakeObserver)
  ;(navigator as any).sendBeacon = (url: string, body: string) => (beacons.push([url, JSON.parse(body)]), true)
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  history.replaceState(null, '', '/')
})
afterEach(() => vi.unstubAllGlobals())

// (listeners from earlier tests stay on the page: each test reads only its own endpoint's beacons)
const sent = (endpoint: string) => beacons.filter(([u]) => u === endpoint).map(([, b]) => b)

/** what one page view measures, as the browser reports it */
const pageView = () => {
  observer().emit({ entryType: 'navigation', responseStart: 120, duration: 900 })
  observer().emit({ entryType: 'largest-contentful-paint', startTime: 800, size: 5000 }, { entryType: 'largest-contentful-paint', startTime: 1400, size: 9000 })
  observer().emit({ entryType: 'layout-shift', startTime: 1000, value: 0.05, hadRecentInput: false }, { entryType: 'layout-shift', startTime: 1100, value: 0.5, hadRecentInput: true })
  observer().emit({ entryType: 'layout-shift', startTime: 3000, value: 0.02, hadRecentInput: false })
  observer().emit({ entryType: 'first-input', interactionId: 1, duration: 8 }, { entryType: 'event', interactionId: 2, duration: 96 }, { entryType: 'event', interactionId: 0, duration: 400 }, { entryType: 'event', interactionId: 3, duration: 48 })
}

describe('@qatjs/vitals', () => {
  it('nothing runs until vitals() is called', async () => {
    // (the first test: the module is evaluated here, by this import)
    const add = vi.spyOn(window, 'addEventListener')
    await import('../src')
    expect(FakeObserver.all).toEqual([])
    expect(add).not.toHaveBeenCalled()
    add.mockRestore()
  })

  it('a cross-origin endpoint throws at setup; a relative path or the page’s own origin is accepted', async () => {
    const { vitals } = await import('../src')
    for (const bad of ['https://collector.example/vitals', '//collector.example/vitals', 'http://localhost:9999/vitals', 'data:text/plain,x'])
      expect(() => vitals({ endpoint: bad }), bad).toThrow(/@qatjs\/vitals: the endpoint must be same-origin: /)
    expect(FakeObserver.all).toEqual([]) // (it threw before measuring anything)
    for (const ok of ['/vitals', 'vitals', './api/vitals', location.origin + '/vitals']) expect(() => vitals({ endpoint: ok }), ok).not.toThrow()
  })

  it('observes navigation, LCP, layout shifts, events and the first input, buffered', async () => {
    const { vitals } = await import('../src')
    vitals({ endpoint: '/v-types' })
    expect(observer().types.map((t) => t.type)).toEqual(['navigation', 'largest-contentful-paint', 'layout-shift', 'event', 'first-input'])
    for (const t of observer().types) expect(t).toMatchObject({ buffered: true, durationThreshold: 16 })
  })

  it('the payload: format version, route, TTFB, the last LCP, CLS without input-driven shifts, the slowest interaction', async () => {
    const { vitals } = await import('../src')
    vitals({ endpoint: '/v-payload' })
    pageView()
    expect(sent('/v-payload')).toEqual([])
    hide()
    expect(sent('/v-payload')).toEqual([{ $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, route: '/', TTFB: 120, LCP: 1400, CLS: 0.07, INP: 96 }])
  })

  it('identifier-free: only v, route and metric names, whatever the URL holds', async () => {
    const { vitals } = await import('../src')
    history.replaceState(null, '', '/users/12/orders/3f2b8c1e-9a4d-4e7f-b6c5-0123456789ab?session=abc&email=a@b.c#token')
    document.cookie = 'sid=secret'
    vitals({ endpoint: '/v-private' })
    pageView()
    hide()
    const [body] = sent('/v-private') as Record<string, unknown>[]
    expect(Object.keys(body).sort()).toEqual(['$schema', 'CLS', 'INP', 'LCP', 'TTFB', 'route', 'version'])
    expect(body.route).toBe('/users/:id/orders/:id')
    expect(JSON.stringify(body)).not.toMatch(/session|abc|secret|token|\/12|3f2b|localhost/)
  })

  it('without a router: numeric and UUID segments collapse to :id, other segments stay', async () => {
    const { vitals } = await import('../src')
    const route = (path: string, endpoint: string) => {
      history.replaceState(null, '', path)
      vitals({ endpoint })
      observer().emit({ responseStart: 1 })
      hide()
      return (sent(endpoint)[0] as any).route
    }
    expect(route('/products/42', '/v-p1')).toBe('/products/:id')
    expect(route('/a/0/b/00000000-0000-0000-0000-000000000000/', '/v-p2')).toBe('/a/:id/b/:id/')
    expect(route('/v2/a1/2fa/123abc/en-US', '/v-p3')).toBe('/v2/a1/2fa/123abc/en-US')
  })

  it('with a router: one visit per route pattern; the previous route is sent when the pattern changes', async () => {
    const { vitals } = await import('../src')
    const route = signal({ path: '' }) // (a router before its first render)
    vitals({ endpoint: '/v-router', router: { route } })
    observer().emit({ responseStart: 50 }, { size: 1, startTime: 700 })
    route.set({ path: '/products/:id' }) // the first render: what was measured is that route's
    expect(sent('/v-router')).toEqual([])
    observer().emit({ interactionId: 1, duration: 200 })
    route.set({ path: '/products/:id' }) // /products/1 → /products/2: the same route
    route.set({ path: '/cart' })
    expect(sent('/v-router')).toEqual([{ $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, route: '/products/:id', TTFB: 50, LCP: 700, INP: 200 }])
    observer().emit({ value: 0.01, startTime: 9000 })
    hide()
    expect(sent('/v-router')).toEqual([
      { $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, route: '/products/:id', TTFB: 50, LCP: 700, INP: 200 },
      { $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, route: '/cart', CLS: 0.01 },
    ])
  })

  it('takes the router from routes.js as its `router`', () => {
    expectTypeOf<Router>().toExtend<NonNullable<VitalsOptions['router']>>()
  })

  it('a visit that measured nothing sends nothing; after a return to the page, a new entry for the same route', async () => {
    const { vitals } = await import('../src')
    const route = signal({ path: '/a' })
    vitals({ endpoint: '/v-empty', router: { route } })
    route.set({ path: '/b' }) // /a measured nothing
    hide() // nor /b
    expect(sent('/v-empty')).toEqual([])
    observer().emit({ interactionId: 4, duration: 64 })
    hide()
    observer().emit({ interactionId: 5, duration: 32 })
    hide()
    expect(sent('/v-empty')).toEqual([
      { $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, route: '/b', INP: 64 },
      { $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, route: '/b', INP: 32 },
    ])
  })
})
