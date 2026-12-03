// @vitest-environment happy-dom
// @qatjs/load's three entries (Phase 11a A3, D295): /retry (count, backoff, jitter, when, abort, writes
// only when idempotent), /optimistic (a draft shown at once, its exact writes undone on a rejection,
// a conflict undone and the server's values taken), /pages (the first page a load, the next and the
// previous appended into one deep store, a new key starting again). @qatjs/load itself is not
// touched by them.
import { effect, root, signal } from '@qatjs/core'
import { deep } from '@qatjs/core/deep'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { optimistic } from '../src/optimistic'
import { pages } from '../src/pages'
import { retry } from '../src/retry'

const tick = () => new Promise((r) => setTimeout(r, 0))
const flush = async () => {
  for (let i = 0; i < 5; i++) await tick()
}
afterEach(() => vi.useRealTimers())

describe('@qatjs/load/retry', () => {
  it('retries `count` times, waiting delay × 2ⁿ jittered (half to all of it); the attempt that succeeds wins', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(1)
    let n = 0
    const p = retry(async () => (++n < 3 ? Promise.reject(new Error('busy')) : 'ok'), { count: 3, delay: 100 })({})
    await vi.advanceTimersByTimeAsync(99)
    expect(n).toBe(1)
    await vi.advanceTimersByTimeAsync(1) // (100 × 2⁰ × (0.5 + 1/2))
    expect(n).toBe(2)
    await vi.advanceTimersByTimeAsync(200)
    await expect(p).resolves.toBe('ok')
    vi.spyOn(Math, 'random').mockReturnValue(0)
    let m = 0
    const q = retry(async () => (++m < 2 ? Promise.reject(new Error('x')) : m), { backoff: 40 })({})
    await vi.advanceTimersByTimeAsync(20) // (fixed 40, jittered to half)
    await expect(q).resolves.toBe(2)
    vi.restoreAllMocks()
  })
  it('gives up after `count`, on `when` false, and when the load’s signal aborts — a wait included', async () => {
    vi.useFakeTimers()
    const fail = vi.fn(async () => Promise.reject(new Error('down')))
    const a = retry(fail, { count: 2, delay: 1 })({}).catch((e) => e.message)
    await vi.advanceTimersByTimeAsync(10)
    expect([await a, fail.mock.calls.length]).toEqual(['down', 3])
    const four = vi.fn(async () => Promise.reject(Object.assign(new Error('404'), { status: 404 })))
    await expect(retry(four, { when: (e: any) => e.status >= 500 })({})).rejects.toThrow('404')
    expect(four.mock.calls.length).toBe(1)
    const c = new AbortController()
    const slow = vi.fn(async () => Promise.reject(new Error('busy')))
    const r = retry(slow, { delay: 10_000 })({ signal: c.signal }).catch((e) => e)
    await vi.advanceTimersByTimeAsync(5)
    c.abort(new DOMException('gone', 'AbortError'))
    expect(((await r) as Error).name).toBe('AbortError')
    expect(slow.mock.calls.length).toBe(1)
  })
  it('a write is retried only when idempotent: `idempotent: true`, or a `qatjs api` operation marked so', async () => {
    vi.useFakeTimers()
    const post = vi.fn(async () => Promise.reject(new Error('x')))
    await expect(retry(post, { write: true, delay: 1 })({})).rejects.toThrow()
    expect(post.mock.calls.length).toBe(1)
    const put = vi.fn(async () => Promise.reject(new Error('x')))
    const p = retry(put, { write: true, idempotent: true, count: 1, delay: 1 })({}).catch(() => {})
    await vi.advanceTimersByTimeAsync(5)
    await p
    expect(put.mock.calls.length).toBe(2)
    const marked = Object.assign(vi.fn(async () => Promise.reject(new Error('x'))), { idempotent: true })
    const m = retry(marked, { write: true, count: 1, delay: 1 })({}).catch(() => {})
    await vi.advanceTimersByTimeAsync(5)
    await m
    expect(marked.mock.calls.length).toBe(2)
  })
})

describe('@qatjs/load/optimistic', () => {
  it('the draft shows at once; a rejection undoes exactly its writes — a write made meanwhile stays', async () => {
    const order = deep({ id: 1, status: 'open', lines: [{ qty: 1 }], note: 'a' })
    const seen: string[] = []
    root(() => effect(() => seen.push(order.status + order.lines.length)))
    let no!: (e: Error) => void
    const p = optimistic(order, (o) => ((o.status = 'paid'), o.lines.push({ qty: 2 }), (o.lines[0].qty = 5)), () => new Promise((_, n) => (no = n)))
    expect([order.status, order.lines.length, order.lines[0].qty]).toEqual(['paid', 2, 5])
    order.note = 'b' // (another change, not the draft's)
    no(new Error('declined'))
    await expect(p).rejects.toThrow('declined')
    expect([order.status, order.lines.length, order.lines[0].qty, order.note]).toEqual(['open', 1, 1, 'b'])
    expect(seen).toEqual(['open1', 'paid2', 'open1'])
  })
  it('success: the server’s values taken; a response contradicting the draft is a conflict — undone, the server wins', async () => {
    const a = deep({ id: 1, status: 'open', at: 0 })
    await optimistic(a, (o) => (o.status = 'paid'), () => Promise.resolve({ status: 'paid', at: 7 }))
    expect([a.status, a.at]).toEqual(['paid', 7])
    const b = deep({ id: 2, status: 'open', qty: 1 })
    await optimistic(b, (o) => ((o.status = 'paid'), (o.qty = 9)), () => Promise.resolve({ status: 'held' }))
    // (status contradicted: the draft undone — qty back — and the server's status in)
    expect([b.status, b.qty]).toEqual(['held', 1])
  })
})

describe('@qatjs/load/pages', () => {
  const api = (n = 3) => async (cursor: number | undefined) => {
    const at = cursor ?? 1
    return { items: [at * 10 + 1, at * 10 + 2], next: at < n ? at + 1 : null, prev: at > 1 ? at - 1 : null }
  }
  it('the first page is a load; next() appends into the same deep store (element changes) until there is none', async () => {
    let p: any
    root(() => (p = pages(['list'], api())))
    await flush()
    const items = p.items
    expect([[...items], p.hasNext(), p.loading()]).toEqual([[11, 12], true, false])
    const writes: number[] = []
    root(() => effect(() => writes.push(items.length)))
    await p.next()
    await p.next()
    expect([[...p.items], p.items === items, p.hasNext()]).toEqual([[11, 12, 21, 22, 31, 32], true, false])
    await p.next() // (none after the last: nothing)
    expect(p.items.length).toBe(6)
    expect(writes).toEqual([2, 4, 6])
  })
  it('a follower that asks whenever it can (a virtual window near the end) gets each page once', async () => {
    const asked: unknown[] = []
    const fetch = async (c: number | undefined) => (asked.push(c), api(3)(c))
    let p: any
    root(() => {
      p = pages(['follow'], fetch)
      effect(() => p.hasNext() && p.next())
    })
    await flush()
    await flush()
    expect([[...p.items], asked]).toEqual([[11, 12, 21, 22, 31, 32], [undefined, 2, 3]])
  })
  it('prev() prepends the page before the first; a new key starts the list again; a page that fails rejects its next()', async () => {
    const key = signal('a')
    let p: any
    let fail = false
    const fetch = async (c: number | undefined) => {
      if (fail) throw new Error('offline')
      return api(5)(c)
    }
    root(() => (p = pages(() => ['list', key()], fetch, 3)))
    await flush()
    expect([...p.items]).toEqual([31, 32])
    await p.prev()
    expect([...p.items]).toEqual([21, 22, 31, 32])
    fail = true
    await expect(p.next()).rejects.toThrow('offline')
    expect(p.loading()).toBe(false)
    fail = false
    key.set('b')
    await flush()
    expect([...p.items]).toEqual([31, 32])
  })
  it('a page in flight when the key changes belongs to the old list: dropped, its cursor too (14 D, docs audit)', async () => {
    const key = signal('a')
    const late: ((v: unknown) => void)[] = []
    const fetch = (c: number | undefined) => (c == null ? Promise.resolve({ items: [key() + '-0'], next: 1 }) : new Promise<any>((r) => late.push(r)))
    let p: any
    root(() => (p = pages(() => ['race', key()], fetch)))
    await flush()
    const next = p.next() // (a's page 2, still on its way)
    key.set('b')
    await flush()
    expect([...p.items]).toEqual(['b-0'])
    late[0]({ items: ['a-1'], next: null })
    await next
    expect([[...p.items], p.hasNext(), p.loading()]).toEqual([['b-0'], true, false])
    // (b's own page 2 is asked as usual once a's is gone)
    const again = p.next()
    late[1]({ items: ['b-1'], next: null })
    await again
    expect([[...p.items], p.hasNext()]).toEqual([['b-0', 'b-1'], false])
  })
  it('a new key whose first page is still on its way: the list before it gives no page, and takes none (D368)', async () => {
    const key = signal('a')
    const asked: [string, unknown][] = []
    const late: ((v: unknown) => void)[] = []
    const fetch = (c: string | undefined) => (asked.push([key(), c]), c == null && key() == 'a' ? Promise.resolve({ items: ['a-0'], next: 'a-cursor' }) : new Promise<any>((r) => late.push(r)))
    let p: any
    root(() => (p = pages(() => ['slow', key()], fetch)))
    await flush()
    const next = p.next() // (a's page 2, on its way)
    key.set('b') // (b's first page, on its way too)
    await flush()
    // (a's page 2 comes first: it was put on the list, shown until b's first page came)
    late[0]({ items: ['a-1'], next: null })
    await next
    expect([...p.items]).toEqual(['a-0'])
    // (and a page asked now was asked of b with a's cursor)
    await p.next()
    expect([p.hasNext(), asked]).toEqual([false, [['a', undefined], ['a', 'a-cursor'], ['b', undefined]]])
    late[1]({ items: ['b-0'], next: 'b-cursor' })
    await flush()
    expect([[...p.items], p.hasNext()]).toEqual([['b-0'], true])
  })
  it('a reload that fails leaves the list it shows its cursor: the page after is asked as before (D369)', async () => {
    let fail = false
    const fetch = async (c: number | undefined) => {
      if (c == null && fail) throw new Error('offline')
      return c == null ? { items: ['first'], next: 1 } : { items: ['second'], next: null }
    }
    let p: any
    root(() => (p = pages(['refused'], fetch)))
    await flush()
    fail = true
    p.reload()
    await flush()
    expect([String(p.error()), [...p.items], p.hasNext()]).toEqual(['Error: offline', ['first'], true])
    await p.next()
    expect([...p.items]).toEqual(['first', 'second'])
  })
  it('back to a key whose first page is kept: its list from the first page again, its cursor with it (D369)', async () => {
    const key = signal('a')
    const fetch = async (c: number | undefined) => (c == null ? { items: [key() + '-0'], next: 1 } : { items: [key() + '-1'], next: null })
    let p: any
    root(() => (p = pages(() => ['back', key()], fetch)))
    await flush()
    await p.next()
    expect([...p.items]).toEqual(['a-0', 'a-1'])
    key.set('b')
    await flush()
    key.set('a')
    await flush()
    expect([[...p.items], p.hasNext()]).toEqual([['a-0'], true])
  })

  it('optimistic: a draft that throws half way, and a commit that throws as it is called, are undone', async () => {
    const o = deep({ a: 1, b: 1 })
    await expect(
      optimistic(
        o,
        (d) => {
          d.a = 2
          throw new Error('draft')
        },
        async () => {},
      ),
    ).rejects.toThrow('draft')
    expect(o.a).toBe(1)
    await expect(
      optimistic(o, (d) => void (d.b = 2), () => {
        throw new Error('sync')
      }),
    ).rejects.toThrow('sync')
    expect(o.b).toBe(1)
  })
  it('optimistic: a Date in the target is a Date in the draft (its methods threw on the proxy)', async () => {
    const o = deep({ at: new Date(0) })
    let year = 0
    await optimistic(o, (d) => void (year = d.at.getFullYear()), async () => {})
    expect(year).toBe(1970)
  })
  it('optimistic: a rejection does not undo a later draft’s write to the same field', async () => {
    const o = deep({ n: 0, list: [1] })
    let fail!: (e: Error) => void
    const first = optimistic(o, (d) => void ((d.n = 1), d.list.push(2)), () => new Promise((_, no) => (fail = no))).catch(() => {})
    await optimistic(o, (d) => void (d.n = 2), async () => {})
    fail(new Error('no'))
    await first
    expect([o.n, [...o.list]]).toEqual([2, [1]])
  })
  it('optimistic: a rejection takes its own rows out of an array, not the rows a later draft appended (D364)', async () => {
    for (const make of [(v: any) => v, deep]) {
      const o: any = make({ list: [{ id: 1 }, { id: 2 }], n: [1, 2] })
      const fails: ((e: Error) => void)[] = []
      const pending = () => new Promise<never>((_, no) => fails.push(no))
      const ids = () => [o.list.map((x: any) => x.id), [...o.n]]
      const a = optimistic(o, (d: any) => void (d.list.push({ id: 3 }), d.n.push(3)), pending).catch(() => {})
      await optimistic(o, (d: any) => void (d.list.push({ id: 4 }), d.n.push(4)), async () => {})
      const c = optimistic(o, (d: any) => void d.list.push({ id: 5 }), pending).catch(() => {})
      expect(ids()).toEqual([[1, 2, 3, 4, 5], [1, 2, 3, 4]])
      fails[0](new Error('no'))
      await a
      // (the second draft's rows stay — its commit was answered; they were cut with the length)
      expect(ids()).toEqual([[1, 2, 4, 5], [1, 2, 4]])
      // (a row that moved down since is still its draft's to take out)
      fails[1](new Error('no'))
      await c
      expect(ids()).toEqual([[1, 2, 4], [1, 2, 4]])
      expect(o.list.length).toBe(3)
    }
  })
  it('optimistic: a rejection undoes an unshift, a pop and a write past the end as before', async () => {
    const o: any = deep({ list: [1, 2] })
    const no = () => Promise.reject(new Error('no'))
    await optimistic(o, (d: any) => void d.list.unshift(0), no).catch(() => {})
    expect([...o.list]).toEqual([1, 2])
    await optimistic(o, (d: any) => void d.list.pop(), no).catch(() => {})
    expect([...o.list]).toEqual([1, 2])
    await optimistic(o, (d: any) => void (d.list[5] = 9), no).catch(() => {})
    expect([[...o.list], o.list.length]).toEqual([[1, 2], 2])
  })
  it('pages: an empty cursor is no cursor — next: "" asked for the first page again, for ever', async () => {
    const fetch = vi.fn(async () => ({ items: [1], next: '' }))
    let p: any
    const dispose = root((d) => ((p = pages('empty-cursor', fetch)), d))
    await flush()
    expect(p.hasNext()).toBe(false)
    await p.next()
    expect(fetch).toHaveBeenCalledTimes(1)
    dispose()
  })
})
