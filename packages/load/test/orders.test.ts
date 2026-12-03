// @vitest-environment happy-dom
// @qatjs/load under every order of the same events (D370): explore() drives a small component —
// its buttons change the key, reload, mutate, ask for a page; the calls it makes are answered ok or
// failed in any order, an aborted one late; it is unmounted at any point — and after each step the
// rules below say whose the data, the error and the list are. The components are plain functions:
// what they show is in the page, so that the search tells one state from another.
import { effect, onCleanup, provide, signal, untrack } from '@qatjs/core'
import { deep } from '@qatjs/core/deep'
import { invariant } from '@qatjs/core/invariant'
import { describe, expect, it, vi } from 'vitest'
import { explore, label, replay } from '../../test/src/explore.js'
// (pages() imports @qatjs/load by its name: the cache it reads is that copy's, not `../src`'s)
import { createCache as builtCache, LoadCache as BuiltCache } from '@qatjs/load'
import { createCache, createLoad, LoadCache } from '../src'
import { optimistic } from '../src/optimistic'
import { pages } from '../src/pages'

// (a search of every order is counted, not timed: the time is the machine's, and a run beside
// many others took longer than a test is given)
vi.setConfig({ testTimeout: 60_000 })

/** a button the explorer presses */
const button = (name: string, on: () => unknown): HTMLButtonElement => {
  const b = document.createElement('button')
  b.className = name
  b.textContent = name
  b.addEventListener('click', () => void on())
  return b
}
/** the component's page: its buttons, and its state as text */
const page = (buttons: HTMLElement[], text: () => string) => {
  const el = document.createElement('div')
  const pre = document.createElement('pre')
  effect(() => void (pre.textContent = text()))
  el.append(...buttons, pre)
  return el
}
/** the findings as a test's message says them */
const found = (r: Awaited<ReturnType<typeof explore>>) => r.findings.map((f) => `${f.message}: ${f.sequence.map(label).join(' → ')}`)
const said = (r: Awaited<ReturnType<typeof explore>>, name: string) => process.env.QAT_ORDERS && console.log(`explore (${name}): ${r.stats.sequences} sequences, ${r.stats.states} states, ${r.stats.walks} walks${r.stats.capped ? `, capped: ${r.stats.capped}` : ''}`)

const click = (target: string) => ({ kind: 'event', event: 'click', target })
const answer = (load: string, outcome: 'ok' | 'error', nth = 0) => ({ kind: 'response', load, outcome, nth })

// ---- a keyed load
// (each is a call the explorer answers; an AbortSignal among its arguments is followed)
const api = {
  get: async (key: string, signal?: AbortSignal): Promise<{ key: string }> => (void signal, { key }),
  save: async (key: string): Promise<void> => void key,
  list: async (key: string, cursor: number, signal?: AbortSignal): Promise<{ items: { key: string; n: number }[]; next: number | null }> => (void signal, { items: [{ key, n: cursor }], next: cursor < 2 ? cursor + 1 : null }),
  write: async (what: string): Promise<unknown> => void what,
}
/** a failure that says whose it is */
const of = (key: string) => (e: unknown) => Promise.reject(Object.assign(new Error('failed'), { key, cause: e }))

function Keyed(props: { retry?: number }) {
  provide(LoadCache, createCache())
  const key = signal('a')
  // (the requests out, by key: one that was aborted, or answered, is not)
  const out = signal<Record<string, number>>({})
  const count = (k: string, d: number) => out.set({ ...untrack(out), [k]: (untrack(out)[k] ?? 0) + d })
  const r = createLoad(
    ({ signal }) => {
      const k = key()
      let done = false
      const end = () => done || ((done = true), count(k, -1))
      count(k, 1)
      signal.addEventListener('abort', end)
      return api.get(k, signal).then((v) => (end(), v), (e) => (end(), of(k)(e)))
    },
    { key: () => ['item', key()], retry: props.retry },
  )
  let gone: string | null = null
  const shown = () => JSON.stringify([r.data(), (r.error() as any)?.key, r.loading()])
  onCleanup(() => (gone = untrack(shown)))
  invariant(() => r.data() == null || r.data()!.key === key(), 'the data shown is the current key’s', 'load Keyed')
  invariant(() => r.error() === undefined || (r.error() as any).key === key(), 'the error shown is the current key’s', 'load Keyed')
  if (!props.retry) invariant(() => gone !== null || !r.loading() || out()[key()] > 0, 'loading only while a request of the current key is out', 'load Keyed')
  invariant(() => gone === null || gone === shown(), 'after the unmount no request writes', 'load Keyed')
  return page(
    [
      button('a', () => key.set('a')),
      button('b', () => key.set('b')),
      button('reload', () => r.reload()),
      button('mutate', () => {
        const k = untrack(key)
        // (a commit that ends after the unmount still puts back what it showed: the cache's entry is not the component's)
        r.mutate((d) => ({ ...d!, key: k }), () => api.save(k).catch(of(k)))?.catch(() => {}).finally(() => gone !== null && (gone = untrack(shown)))
      }),
    ],
    () => `${key()} ${shown()} ${JSON.stringify(out())}`,
  )
}
const answers = { 'api.get': (args: unknown[]) => ({ key: args[0] }), 'api.save': () => undefined }

describe('createLoad: every order of a key, a reload, a mutate, the answers and the unmount', () => {
  it('the data and the error shown are the current key’s; loading only while its request is out; nothing after the unmount', async () => {
    const r = await explore(Keyed, { mock: { api }, answers, depth: 5, walks: 300 })
    said(r, 'load')
    expect(found(r)).toEqual([])
    expect(r.rules).toHaveLength(4)
  }, 30_000)
  it('with a retry: a retry that waited for another key, or for a load that is gone, writes nothing', async () => {
    const r = await explore(Keyed, { props: { retry: 1 }, mock: { api }, answers, depth: 5, walks: 300 })
    said(r, 'load, retry')
    expect(found(r)).toEqual([])
  }, 30_000)
})

// ---- a paged list
function Paged() {
  provide(BuiltCache, builtCache())
  const key = signal('a')
  const out = signal(0)
  const asked = <T>(p: Promise<T>, signal?: AbortSignal) => {
    let done = false
    const end = () => done || ((done = true), out.set(untrack(out) - 1))
    out.set(untrack(out) + 1)
    signal?.addEventListener('abort', end)
    return p.then((v) => (end(), v), (e) => (end(), Promise.reject(e)))
  }
  const p = pages(() => ['list', key()], (cursor: number | undefined, { signal }) => asked(api.list(untrack(key), cursor ?? 0, signal), signal))
  const keys = () => [...new Set(p.items.map((i) => i.key))]
  let mounted = true
  onCleanup(() => (mounted = false))
  invariant(() => keys().length < 2, 'the list is one key’s', 'load Paged')
  invariant(() => p.data() === undefined || keys().every((k) => k === key()), 'once the current key’s first page is here, the list is that key’s', 'load Paged')
  invariant(() => p.items.every((i, at) => i.n === at), 'each page is in the list once, in its place', 'load Paged')
  invariant(() => !mounted || !p.loading() || out() > 0, 'loading only while a request is out', 'load Paged')
  invariant(() => !p.hasNext() || (p.data() !== undefined && p.items.length > 0), 'a next page is offered only of a list that is shown', 'load Paged')
  return page(
    [button('a', () => key.set('a')), button('b', () => key.set('b')), button('reload', () => p.reload()), button('next', () => p.next()?.catch(() => {}))],
    () => `${key()} ${JSON.stringify([p.items.map((i) => i.key + i.n), p.hasNext(), p.loading(), !!p.error(), out()])}`,
  )
}

describe('pages: every order of a key, a reload, a next page, the answers and the unmount', () => {
  it('the list is one key’s, the current one’s once its first page is here; each page once, in its place', async () => {
    const r = await explore(Paged, { mock: { api }, answers: { 'api.list': (a: any[]) => ({ items: [{ key: a[0], n: a[1] }], next: a[1] < 2 ? a[1] + 1 : null }) }, depth: 5, walks: 300 })
    said(r, 'pages')
    expect(found(r)).toEqual([])
    expect(r.rules).toHaveLength(5)
  }, 30_000)
})
describe('pages: the order found', () => {
  it('a key that changes beside something that reads the key and the list: the list does not take the key before’s first page for the new key’s (D370)', async () => {
    // (the first page of b is here, the key goes back to a, whose page is not: the cursors were b's again, under a)
    const o = { mock: { api }, answers: { 'api.list': (a: any[]) => ({ items: [{ key: a[0], n: a[1] }], next: a[1] < 2 ? a[1] + 1 : null }) } }
    const steps = [click('button.b'), answer('api.list', 'ok', 1), click('button.a'), click('button.next'), answer('api.list', 'ok', 2)]
    // (no rule broken; and next() asked nothing — there is no third request to answer)
    expect(await replay(Paged, { steps }, o)).toEqual({ broken: [], skipped: ['response api.list#3 ok'] })
  })
})

// ---- optimistic drafts
type Order = { status: string; rows: { id: number }[] }
/** the server of the run that is on: what it was told and took, in the order it answered */
let server: Order = { status: 'new', rows: [] }
const take = (echo: boolean) => (args: unknown[]) => {
  const [what, id] = String(args[0]).split(':')
  if (what == 'add') server.rows.push({ id: +id })
  else server.status = what
  // (`echo`: the server answers with its record's field, which optimistic() then takes)
  return echo && what != 'add' ? { status: server.status } : undefined
}
/** `free`: a second draft of the status may be made while one is out (else its buttons wait, as a form's do) */
function Drafts(props: { free?: boolean }) {
  server = { status: 'new', rows: [] }
  const order = deep<Order>({ status: 'new', rows: [] })
  const out = signal(0)
  const status = signal(0)
  let n = 0
  const send = (draft: (o: Order) => void, what: string) => {
    const mine = what.startsWith('add') ? signal(0) : status
    out.set(untrack(out) + 1)
    mine.set(untrack(mine) + 1)
    optimistic(order, draft, () => api.write(what)).then(() => {}, () => {}).then(() => (out.set(untrack(out) - 1), mine.set(untrack(mine) - 1)))
  }
  const one = (b: HTMLButtonElement) => (props.free || effect(() => void (b.disabled = status() > 0)), b)
  // (the rows by id: two commits answered the other way round are in the server's list the other way round)
  const sorted = (o: Order) => JSON.stringify({ status: o.status, rows: [...o.rows].map((r) => r.id).sort() })
  invariant(() => out() > 0 || sorted(order) === sorted(server), 'with no commit out, what is shown is what the server has', 'load Drafts')
  invariant(() => new Set(order.rows.map((r) => r.id)).size === order.rows.length, 'no row is shown twice', 'load Drafts')
  return page(
    [
      one(button('pay', () => send((o) => (o.status = 'paid'), 'paid'))),
      one(button('void', () => send((o) => (o.status = 'void'), 'void'))),
      button('add', () => {
        const id = ++n
        send((o) => void o.rows.push({ id }), 'add:' + id)
      }),
    ],
    () => `${JSON.stringify(order)} ${out()}`,
  )
}

describe('optimistic: every order of drafts and their answers', () => {
  it('drafts of a field one at a time, rows added meanwhile: with no commit out, what is shown is what the server has', async () => {
    const r = await explore(Drafts, { mock: { api }, answers: { 'api.write': take(false) }, depth: 5, walks: 300 })
    said(r, 'optimistic')
    expect(found(r)).toEqual([])
    expect(r.rules).toHaveLength(2)
  }, 30_000)
  it('and when the server answers with its record', async () => {
    const r = await explore(Drafts, { mock: { api }, answers: { 'api.write': take(true) }, depth: 5, walks: 300 })
    said(r, 'optimistic, echo')
    expect(found(r)).toEqual([])
  }, 30_000)
  // (not fixed, D370: a draft knows its own writes only. Two drafts of one field that are out together are told apart by
  // the value alone — the first one's undo takes the second's equal value for its own, and the second's puts back what
  // the first showed. The fix is a list of the drafts that are out, each undo and each answer reading it: a design, not a line)
  const o = { props: { free: true }, mock: { api }, answers: { 'api.write': take(false) } }
  it.fails('two drafts of one field out together, the same value, the first refused and the second taken: the value stays (it is put back to the one before both)', async () => {
    const r = await replay(Drafts, { steps: [click('button.pay'), click('button.pay'), answer('api.write', 'error'), answer('api.write', 'ok')] }, o)
    expect(r).toEqual({ broken: [], skipped: [] })
  })
  it.fails('two drafts of one field out together, both refused in the order made: the value before both is back (the first one’s refused value is)', async () => {
    const r = await replay(Drafts, { steps: [click('button.pay'), click('button.void'), answer('api.write', 'error'), answer('api.write', 'error')] }, o)
    expect(r).toEqual({ broken: [], skipped: [] })
  })
})
