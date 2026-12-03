// @vitest-environment happy-dom
// @qatjs/tanstack-query (Phase 11a A3, D295): a load whose cache is TanStack Query's QueryClient —
// load's shape, the data shared with code that reads the client directly, a key that changes
// refetching, reload, an optimistic mutate rolled back, invalidation by prefix, abort on dispose,
// and pending() counting it.
import { QueryClient } from '@tanstack/query-core'
import { pending } from '@qatjs/load'
import { effect, root, signal } from '@qatjs/core'
import { describe, expect, it } from 'vitest'
import { invalidate, query, queryClient, toKey } from '../src/index'

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0))
}
const fresh = () => queryClient(new QueryClient())

describe('@qatjs/tanstack-query', () => {
  it('load’s shape: loading, then data — kept in the QueryClient, where other code reads it', async () => {
    const client = fresh()
    let q: any
    root(() => (q = query(async () => [1, 2, 3], { key: ['products', { page: 1 }] })))
    expect([q.loading(), q.data()]).toEqual([true, undefined])
    await flush()
    expect([q.loading(), q.data(), q.error()]).toEqual([false, [1, 2, 3], undefined])
    expect(client.getQueryData(['products', { page: 1 }])).toEqual([1, 2, 3])
    // (written by other code: the query shows it)
    client.setQueryData(['products', { page: 1 }], [9])
    await flush()
    expect(q.data()).toEqual([9])
  })
  it('two queries of one key share one request; a key that changes fetches the new one; signals in a key are values', async () => {
    fresh()
    const page = signal(1)
    let calls = 0
    const fn = async () => (++calls, page() * 10)
    let a: any, b: any
    root(() => {
      a = query(fn, { key: () => ['p', page()] })
      b = query(fn, { key: ['p', page] })
    })
    await flush()
    expect([a.data(), b.data(), calls]).toEqual([10, 10, 1])
    page.set(2)
    await flush()
    expect([a.data(), b.data(), calls]).toEqual([20, 20, 2])
    expect(toKey(['p', { b: 1, a: page }])).toEqual(['p', { a: 2, b: 1 }])
  })
  it('reload: loading for the whole of it, the data kept; { clear } clears it', async () => {
    fresh()
    let n = 0
    let q: any
    root(() => (q = query(async () => ++n, { key: 'n' })))
    await flush()
    q.reload()
    await Promise.resolve()
    expect([q.loading(), q.data()]).toEqual([true, 1])
    await flush()
    expect([q.loading(), q.data()]).toEqual([false, 2])
    q.reload({ clear: true })
    expect(q.data()).toBe(undefined)
    await flush()
    expect(q.data()).toBe(3)
  })
  it('mutate: shown at once; a rejected commit rolls back and sets error; a resolved value becomes the data', async () => {
    const client = fresh()
    let q: any
    root(() => (q = query(async () => ({ status: 'open' }), { key: ['order', 1] })))
    await flush()
    const p = q.mutate(() => ({ status: 'paid' }), () => Promise.reject(new Error('declined')))
    expect(q.data()).toEqual({ status: 'paid' })
    await expect(p).rejects.toThrow('declined')
    await flush()
    expect([q.data(), q.error()?.message]).toEqual([{ status: 'open' }, 'declined'])
    await q.mutate(() => ({ status: 'paid' }), Promise.resolve({ status: 'paid', at: 7 }))
    await flush()
    expect(client.getQueryData(['order', 1])).toEqual({ status: 'paid', at: 7 })
  })
  it('mutate: a commit rejected after the key changed rolls its own key back, and the new key has no error (D367)', async () => {
    const client = fresh()
    const id = signal(1)
    let q: any
    root(() => (q = query(async () => ({ id: id(), status: 'open' }), { key: () => ['order', id()] })))
    await flush()
    let no!: (e: Error) => void
    const p = q.mutate(() => ({ id: 1, status: 'paid' }), () => new Promise((_, n) => (no = n)))
    id.set(2)
    await flush()
    no(new Error('declined'))
    await expect(p).rejects.toThrow('declined')
    await flush()
    expect([q.error(), q.data()]).toEqual([undefined, { id: 2, status: 'open' }])
    expect(client.getQueryData(['order', 1])).toEqual({ id: 1, status: 'open' })
  })
  it('invalidate refetches by prefix; dispose aborts the request; without a key the query is the component’s own', async () => {
    const client = fresh()
    let n = 0
    let q: any
    root(() => (q = query(async () => ++n, { key: ['orders', 'open'] })))
    await flush()
    await invalidate(['orders'])
    await flush()
    expect(q.data()).toBe(2)
    let aborted = false
    const slow = ({ signal }: any) => new Promise((_, no) => signal.addEventListener('abort', () => ((aborted = true), no(new Error('x')))))
    const dispose = root((d) => (query(slow, { key: 'slow' }), d))
    await flush()
    dispose()
    await flush()
    expect(aborted).toBe(true)
    const before = client.getQueryCache().getAll().length
    const off = root((d) => (query(async () => 1), d))
    await flush()
    expect(client.getQueryCache().getAll().length).toBe(before + 1)
    off()
    await flush()
    expect(client.getQueryCache().getAll().length).toBe(before)
  })
  it('pending() counts a query as a load; without a client, a message that says what to do', async () => {
    fresh()
    const seen: boolean[] = []
    root(() => {
      const busy = pending()
      effect(() => seen.push(busy()))
      query(async () => 1, { key: 'p' })
    })
    await flush()
    expect(seen).toEqual([false, true, false])
    queryClient(undefined as any)
    expect(() => root(() => query(async () => 1))).toThrow(/queryClient\(new QueryClient\(\)\)/)
  })
})
