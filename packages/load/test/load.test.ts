// @vitest-environment happy-dom
import { branch, component, effect, provide, render, root, signal, template, untrack } from '@qatjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCache, createLoad, invalidate, keyOf, LoadCache, pending, prefetch } from '../src'

const tick = () => new Promise((r) => setTimeout(r, 0))
const flush = async () => {
  for (let i = 0; i < 5; i++) await tick()
}
afterEach(() => vi.useRealTimers())

describe('createLoad', () => {
  it('mutate: a commit that fails puts back what it showed, not a later update', async () => {
    let r: any
    const dispose = root((d) => ((r = createLoad(async () => 1)), d))
    await flush()
    let fail!: (e: Error) => void
    const first = r.mutate((v: number) => v + 10, new Promise((_, no) => (fail = no)))
    expect(r.data()).toBe(11)
    fail(new Error('no'))
    await first.catch(() => {})
    expect([r.data(), r.error().message]).toEqual([1, 'no'])
    // (a later update meanwhile: it stays)
    const second = r.mutate((v: number) => v + 10, new Promise((_, no) => (fail = no)))
    r.mutate((v: number) => v + 100)
    fail(new Error('again'))
    await second.catch(() => {})
    expect(r.data()).toBe(111)
    dispose()
  })
  it('a keyed load resumed while its value was still streaming fetches when its key changes next', async () => {
    const { resumeLoads } = await import('../src')
    const page = signal(1)
    const asked: number[] = []
    let arrive!: (v: string) => void
    // (as @qatjs/resume seeds a pending load: its value comes from the server's stream)
    resumeLoads(() => [1, () => new Promise<string>((ok) => (arrive = ok))])
    let r: any
    const dispose = root((d) => {
      r = createLoad(async () => (asked.push(untrack(page)), 'page ' + untrack(page)), { key: () => ['list', page()], cache: createCache() } as any)
      return d
    })
    resumeLoads(undefined)
    arrive('page 1 (server)')
    await flush()
    expect([r.data(), asked]).toEqual(['page 1 (server)', []])
    page.set(2)
    await flush()
    expect([r.data(), asked]).toEqual(['page 2', [2]])
    dispose()
  })
  it('a keyed entry no load uses leaves the cache after five minutes; one still used stays', async () => {
    vi.useFakeTimers()
    const cache = createCache()
    const make = (key: string) => root((d) => (provide(LoadCache, cache), createLoad(async () => key, { key }), d))
    const a = make('a')
    const b = make('b')
    await vi.advanceTimersByTimeAsync(0)
    expect([...cache.keys()]).toEqual(['"a"', '"b"'])
    a()
    // (used again before the five minutes are over: it stays)
    await vi.advanceTimersByTimeAsync(2e5)
    const again = make('a')
    await vi.advanceTimersByTimeAsync(2e5)
    expect(cache.has('"a"')).toBe(true)
    again()
    b()
    await vi.advanceTimersByTimeAsync(3e5)
    expect(cache.size).toBe(0)
  })
  it('a retry that waits does not run once its load is disposed, or once a newer request superseded it', async () => {
    vi.useFakeTimers()
    let calls = 0
    let r: any
    const dispose = root((d) => {
      r = createLoad(() => (calls++, Promise.reject(new Error('no'))), { retry: { count: 3, delay: 10 } })
      return d
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    // (superseded during the backoff: the reload's request is the only one)
    r.reload()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(10)
    expect(calls).toBe(3)
    dispose()
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls).toBe(3)
  })
  it('loading → data, and error as a value', async () => {
    let ok: any, bad: any
    const dispose = root((d) => {
      ok = createLoad(async () => 42)
      bad = createLoad(async () => {
        throw new Error('no')
      })
      return d
    })
    expect(ok.loading()).toBe(true)
    await flush()
    expect([ok.loading(), ok.data(), ok.error()]).toEqual([false, 42, undefined])
    expect([bad.loading(), bad.data(), (bad.error() as Error).message]).toEqual([false, undefined, 'no'])
    dispose()
  })
  it('refetches when what fn reads changes, aborting the superseded request', async () => {
    const id = signal(1)
    const seen: number[] = []
    const aborted: number[] = []
    let r: any
    root(() => {
      r = createLoad(({ signal: s }) => {
        const n = id()
        seen.push(n)
        s.addEventListener('abort', () => aborted.push(n))
        return new Promise((res) => setTimeout(() => res(n * 10), 5))
      })
    })
    await tick()
    id.set(2)
    await new Promise((res) => setTimeout(res, 20))
    expect(seen).toEqual([1, 2])
    expect(aborted).toEqual([1])
    expect(r.data()).toBe(20)
  })
  it('reload(): loading for its whole duration, pending() counts it, the previous data stays visible', async () => {
    let n = 0
    let finish!: () => void
    let r: any, busy: any
    const seen: [boolean, unknown][] = []
    const dispose = root((d) => {
      busy = pending()
      r = createLoad(() => (++n === 1 ? Promise.resolve('v1') : new Promise((res) => (finish = () => res('v' + n)))))
      effect(() => void seen.push([r.loading(), r.data()]))
      return d
    })
    await flush()
    expect([r.loading(), r.data(), busy()]).toEqual([false, 'v1', false])
    seen.length = 0
    r.reload()
    expect([r.loading(), r.data(), busy()]).toEqual([true, 'v1', true])
    await flush()
    expect([r.loading(), r.data(), busy()]).toEqual([true, 'v1', true]) // still in flight
    finish()
    await flush()
    expect([r.loading(), r.data(), busy()]).toEqual([false, 'v2', false])
    expect(seen).toEqual([[true, 'v1'], [false, 'v2']])
    dispose()
  })
  it('reload(): loading stays true through retries; a failure ends it with the data kept', async () => {
    vi.useFakeTimers()
    let calls = 0
    let r: any
    root(() => void (r = createLoad(async () => (++calls === 1 ? 'ok' : Promise.reject(new Error('x'))), { retry: 1 })))
    await vi.advanceTimersByTimeAsync(0)
    r.reload()
    await vi.advanceTimersByTimeAsync(0)
    expect([calls, r.loading(), r.data()]).toEqual([2, true, 'ok'])
    await vi.advanceTimersByTimeAsync(300) // the retry, which fails too
    expect([calls, r.loading(), r.data(), (r.error() as Error).message]).toEqual([3, false, 'ok', 'x'])
  })
  it('reload({ clear: true }) clears data at the start, in the same update as loading', async () => {
    let n = 0
    let finish!: () => void
    let r: any
    const seen: [boolean, unknown][] = []
    const dispose = root((d) => {
      r = createLoad(() => (++n === 1 ? Promise.resolve('v1') : new Promise((res) => (finish = () => res('v' + n)))))
      effect(() => void seen.push([r.loading(), r.data()]))
      return d
    })
    await flush()
    seen.length = 0
    r.reload({ clear: true })
    expect([r.loading(), r.data()]).toEqual([true, undefined])
    finish()
    await flush()
    expect([r.loading(), r.data()]).toEqual([false, 'v2'])
    expect(seen).toEqual([[true, undefined], [false, 'v2']]) // never [false, undefined] in between
    dispose()
  })
  it('is aborted on dispose', async () => {
    let aborted = false
    const dispose = root((d) => {
      createLoad(({ signal: s }) => new Promise(() => s.addEventListener('abort', () => (aborted = true))))
      return d
    })
    await tick()
    dispose()
    expect(aborted).toBe(true)
  })
  it('a shared key: one request, the same data everywhere, mutate seen by all', async () => {
    const cache = createCache()
    const fn = vi.fn(async () => ({ n: 1 }))
    let a: any, b: any
    root(() => {
      // a per-root cache (additions §4.2): provide(LoadCache, createCache())
      provide(LoadCache, cache)
      a = createLoad(fn, { key: ['user', { id: 1, x: 2 }] })
      b = createLoad(fn, { key: ['user', { x: 2, id: 1 }] }) // structurally equal
    })
    await flush()
    expect(fn).toHaveBeenCalledTimes(1)
    expect(b.data()).toEqual({ n: 1 })
    a.mutate((d: any) => ({ n: d.n + 1 }))
    expect(b.data()).toEqual({ n: 2 })
    expect(cache.size).toBe(1)
  })
  it('stale-while-revalidate: fresh data is reused, older data shows while it refetches', async () => {
    let n = 0
    const fn = async () => ++n
    const key = 'swr-' + Math.random()
    let a: any
    root(() => void (a = createLoad(fn, { key, stale: 1000 })))
    await flush()
    let b: any
    root(() => void (b = createLoad(fn, { key, stale: 1000 })))
    await flush()
    expect([a.data(), b.data(), n]).toEqual([1, 1, 1]) // fresh: no second request
    let c: any
    root(() => void (c = createLoad(fn, { key, stale: 0 })))
    expect([c.loading(), c.data()]).toEqual([false, 1]) // stale data at once, not loading
    await flush()
    expect([a.data(), c.data(), n]).toEqual([2, 2, 2])
  })
  it('a reactive key switches entries', async () => {
    const id = signal(1)
    let r: any
    root(() => void (r = createLoad(async () => 'u' + id(), { key: () => ['u', id()] })))
    await flush()
    expect(r.data()).toBe('u1')
    id.set(2)
    expect(r.data()).toBe(undefined) // a new entry: nothing yet
    await flush()
    expect(r.data()).toBe('u2')
  })
  it('retry with backoff', async () => {
    vi.useFakeTimers()
    let calls = 0
    let r: any
    root(() => void (r = createLoad(async () => (++calls < 3 ? Promise.reject(new Error('x')) : 'ok'), { retry: 2 })))
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(300)
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(600)
    expect([calls, r.data(), r.error()]).toEqual([3, 'ok', undefined])
  })
  it('mutate: optimistic, rolled back when the commit fails', async () => {
    let r: any
    root(() => void (r = createLoad(async () => [1])))
    await flush()
    const p = r.mutate((d: number[]) => [...d, 2], Promise.reject(new Error('server')))
    expect(r.data()).toEqual([1, 2])
    await expect(p).rejects.toThrow('server')
    expect(r.data()).toEqual([1])
    expect((r.error() as Error).message).toBe('server')
    await r.mutate((d: number[]) => [...d, 3], async () => [9])
    expect(r.data()).toEqual([9])
  })
  it('invalidate refetches live loads of the key; prefetch warms the cache', async () => {
    const key = 'k-' + Math.random()
    let n = 0
    const fn = async () => ++n
    expect(await prefetch(key, fn)).toBe(1)
    let r: any
    root(() => void (r = createLoad(fn, { key, stale: 10_000 })))
    await flush()
    expect([r.data(), n]).toEqual([1, 1]) // warm: no request
    invalidate(key)
    await flush()
    expect([r.data(), n]).toEqual([2, 2])
  })
  it('keys compare structurally', () => {
    expect(keyOf({ b: 1, a: [1, { d: 1, c: 2 }] })).toBe(keyOf({ a: [1, { c: 2, d: 1 }], b: 1 }))
    expect(keyOf(['a', 1])).not.toBe(keyOf(['a', '1']))
  })
  it('the effect does not track its own result (no refetch loop)', async () => {
    const fn = vi.fn(async () => 1)
    let r: any
    root(() => {
      r = createLoad(fn)
      effect(() => r.data())
    })
    await flush()
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('reactive keys (D161): a change re-keys the entry and refetches', () => {
  /** a loader whose requests stay open until the test settles them */
  const requests = () => {
    const calls: { arg: unknown; signal: AbortSignal; resolve: (v: unknown) => void }[] = []
    const fn = (arg: () => unknown) => ({ signal: s }: { signal: AbortSignal }) => new Promise((resolve) => calls.push({ arg: arg(), signal: s, resolve }))
    return { calls, fn }
  }
  /** the data cached under `key`, read by a fresh load that must not request (stale: Infinity) */
  const cached = (cache: any, key: unknown) => {
    const spy = vi.fn(async () => 'requested')
    let r: any
    root(() => {
      provide(LoadCache, cache)
      r = createLoad(spy, { key, stale: Infinity })
    })
    return [r.data(), spy.mock.calls.length]
  }
  for (const [kind, makeKey] of [
    ['an array key with a signal entry', (page: any) => ['page', page]],
    ['a function key', (page: any) => () => ['page', page()]],
  ] as const)
    describe(kind, () => {
      it('exactly one refetch per key change; the previous request is aborted', async () => {
        const cache = createCache()
        const page = signal(1)
        const { calls, fn } = requests()
        let r: any
        root(() => {
          provide(LoadCache, cache)
          // (the loader reads the page untracked: the refetch comes from the key alone)
          r = createLoad(fn(() => untrack(page)), { key: makeKey(page) })
        })
        expect(calls.map((c) => c.arg)).toEqual([1])
        page.set(2)
        await flush()
        expect(calls.map((c) => c.arg)).toEqual([1, 2]) // one refetch
        expect(calls.map((c) => c.signal.aborted)).toEqual([true, false]) // the superseded request is aborted
        page.set(3)
        await flush()
        expect(calls.map((c) => c.arg)).toEqual([1, 2, 3])
        expect(calls.map((c) => c.signal.aborted)).toEqual([true, true, false])
        calls[0].resolve('late') // an aborted request's answer is ignored
        calls[2].resolve('p3')
        await flush()
        expect(r.data()).toBe('p3')
      })
      it('a loader reading the same signal still refetches once, not twice', async () => {
        const page = signal(1)
        const { calls, fn } = requests()
        root(() => void createLoad(fn(page), { key: makeKey(page), dedupe: false }))
        page.set(2)
        await flush()
        expect(calls.map((c) => c.arg)).toEqual([1, 2])
      })
      it('the entry under the old key is untouched; the new key gets its own entry', async () => {
        const cache = createCache()
        const page = signal(1)
        const { calls, fn } = requests()
        let r: any
        root(() => {
          provide(LoadCache, cache)
          r = createLoad(fn(page), { key: makeKey(page) })
        })
        calls[0].resolve('p1')
        await flush()
        page.set(2)
        expect(r.data()).toBe(undefined) // the new entry: nothing yet, not the old key's data
        calls[1].resolve('p2')
        await flush()
        expect(r.data()).toBe('p2')
        expect(cache.size).toBe(2)
        expect(cached(cache, ['page', 1])).toEqual(['p1', 0]) // the old entry still holds its own data
        expect(cached(cache, ['page', 2])).toEqual(['p2', 0])
      })
      it('two loads sharing the key share one request after a change (dedupe)', async () => {
        const cache = createCache()
        const page = signal(1)
        const { calls, fn } = requests()
        let a: any, b: any
        root(() => {
          provide(LoadCache, cache)
          a = createLoad(fn(page), { key: makeKey(page) })
          b = createLoad(fn(page), { key: makeKey(page) })
        })
        expect(calls.map((c) => c.arg)).toEqual([1])
        page.set(2)
        await flush()
        expect(calls.map((c) => c.arg)).toEqual([1, 2]) // one request for both
        expect(calls[0].signal.aborted).toBe(true) // its last subscribers moved away
        calls[1].resolve('p2')
        await flush()
        expect([a.data(), b.data()]).toEqual(['p2', 'p2'])
      })
    })
  it('keyOf reads a signal anywhere in the key as its value', () => {
    expect(keyOf(['u', signal(1), { id: signal('a') }])).toBe(keyOf(['u', 1, { id: 'a' }]))
  })
  it('a signal entry is tracked from a plain array key (the plain-JS API)', async () => {
    const id = signal(1)
    const fn = vi.fn(async () => 'u' + untrack(id))
    let r: any
    root(() => void (r = createLoad(fn, { key: ['user-' + Math.random(), id] })))
    await flush()
    id.set(2)
    await flush()
    expect([fn.mock.calls.length, r.data()]).toEqual([2, 'u2'])
  })
})

describe('the request signal carries the load’s stale (qatStale, read by the --pwa worker’s fetch hook)', () => {
  it('createLoad, a shared key, prefetch; 0 by default', async () => {
    const seen: unknown[] = []
    const fn = ({ signal }: { signal: AbortSignal }) => (seen.push((signal as any).qatStale), 1)
    const dispose = root((d) => {
      createLoad(fn)
      createLoad(fn, { key: 'hours', stale: 60_000 })
      return d
    })
    await prefetch('other', fn, { stale: 500 })
    await prefetch('plain', fn)
    expect(seen).toEqual([0, 60_000, 500, 0])
    dispose()
  })
})

describe('load options (carry-over)', () => {
  it('retry: { count, delay } backs off exponentially from delay', async () => {
    vi.useFakeTimers()
    const at: number[] = []
    const t0 = Date.now()
    root(() => void createLoad(async () => (at.push(Date.now() - t0), Promise.reject(new Error('x'))), { retry: { count: 2, delay: 100 } }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(at).toEqual([0, 100, 300]) // then 100, then 200 more
  })
  it('refetch: every ms while the document is visible', async () => {
    vi.useFakeTimers()
    let n = 0
    root(() => void createLoad(async () => ++n, { refetch: 1000 }))
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2000)
    expect(n).toBe(3)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    await vi.advanceTimersByTimeAsync(3000)
    expect(n).toBe(3) // paused while hidden
    delete (document as any).hidden
  })
  it('refetchOnFocus (off by default)', async () => {
    let a = 0
    let b = 0
    root(() => {
      createLoad(async () => ++a, { refetchOnFocus: true })
      createLoad(async () => ++b)
    })
    await flush()
    dispatchEvent(new Event('focus'))
    await flush()
    expect([a, b]).toEqual([2, 1])
  })
})

describe('pending(): one spinner per page', () => {
  it('true while any load below is loading, nested scopes included; disposed loads stop counting', async () => {
    const slow = () => new Promise((r) => setTimeout(r, 30))
    const show = signal(true)
    let page: any
    let inner: any
    const Child = () => (createLoad(slow), template('<i></i>')())
    const Section = () => ((inner = pending()), createLoad(() => new Promise(() => {})), template('<b></b>')())
    const Page = () => {
      page = pending()
      createLoad(slow)
      return [component(Child, {}), branch(() => (show() ? 0 : -1), [() => component(Section, {})])]
    }
    const dispose = render(() => component(Page, {}) as any, document.body)
    await flush()
    expect([page(), inner()]).toEqual([true, true])
    await new Promise((r) => setTimeout(r, 50))
    expect([page(), inner()]).toEqual([true, true]) // the section's load never settles
    show.set(false) // the section (and its never-settling load) goes away
    expect(page()).toBe(false)
    dispose()
  })
})

describe('what nobody writes on purpose (D356)', () => {
  it('stale: Infinity keeps a released entry — a timer of more than 2³¹ ms fires at once, and the entry left the cache the moment its load did', async () => {
    for (const stale of [Infinity, 30 * 864e5]) {
      const cache = createCache()
      const fn = vi.fn(async () => 'v')
      const make = () => root((d) => (provide(LoadCache, cache), createLoad(fn, { key: 'k', stale }), d))
      const dispose = make()
      await flush()
      dispose()
      await new Promise((r) => setTimeout(r, 20))
      expect(cache.size).toBe(1)
      make()
      await flush()
      expect(fn).toHaveBeenCalledTimes(1)
    }
  })
  it('a key that holds a Set, a Map or a BigInt is its content: two sets were one key, a BigInt threw', () => {
    expect(keyOf(['a', new Set([1])])).not.toBe(keyOf(['a', new Set([2])]))
    expect(keyOf(['a', new Set([1, 2])])).toBe(keyOf(['a', new Set([1, 2])]))
    expect(keyOf(new Map([['x', 1]]))).not.toBe(keyOf(new Map([['x', 2]])))
    expect(keyOf(['id', 1n])).not.toBe(keyOf(['id', 2n]))
    // (nor is it the text of its digits: `7n` and '7n' were one key, and one's load was given the other's record, D366)
    expect(keyOf(['id', 7n])).not.toBe(keyOf(['id', '7n']))
    expect(keyOf(['id', 7n])).toBe(keyOf(['id', 7n]))
  })
  it('mutate: a commit that throws as it is called is a commit that failed — what it showed is put back', async () => {
    let r: any
    const dispose = root((d) => ((r = createLoad(async () => [1])), d))
    await flush()
    const p = r.mutate((v: number[]) => [...v, 2], () => {
      throw new Error('before the request')
    })
    expect(r.data()).toEqual([1, 2])
    await expect(p).rejects.toThrow('before the request')
    expect([r.data(), r.error().message]).toEqual([[1], 'before the request'])
    dispose()
  })
})
