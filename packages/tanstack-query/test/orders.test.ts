// @vitest-environment happy-dom
// @qatjs/tanstack-query under every order of the same events (D370): explore() drives a component
// whose buttons change the key, reload and mutate; its requests and its commits are answered ok or
// failed in any order, an aborted one late; it is unmounted at any point. After each step: the data
// and the error shown are the current key's, it is loading only while a request of that key is
// out, and a request that ends after the unmount shows nothing. (TanStack's notifications are made
// a microtask here, not a timer: the orders are of the app's events, not of its scheduler.)
import { QueryClient, notifyManager } from '@tanstack/query-core'
import { effect, onCleanup, signal, untrack } from '@qatjs/core'
import { invariant } from '@qatjs/core/invariant'
import { describe, expect, it, vi } from 'vitest'
import { explore, label } from '../../test/src/explore.js'
import { query } from '../src/index'

// (a search of every order is counted, not timed: the time is the machine's, and a run beside
// many others took longer than a test is given)
vi.setConfig({ testTimeout: 60_000 })

notifyManager.setScheduler(queueMicrotask)

// (each is a call the explorer answers; an AbortSignal among its arguments is followed)
const api = {
  get: async (key: string, signal?: AbortSignal): Promise<{ key: string; edited?: boolean }> => (void signal, { key }),
  save: async (key: string): Promise<void> => void key,
}
const answers = { 'api.get': (args: unknown[]) => ({ key: args[0] }), 'api.save': () => undefined }
/** a failure that says whose it is */
const of = (key: string) => (e: unknown) => Promise.reject(Object.assign(new Error('failed'), { key, cause: e }))
const button = (name: string, on: () => unknown) => {
  const b = document.createElement('button')
  b.className = name
  b.textContent = name
  b.addEventListener('click', () => void on())
  return b
}

function Item() {
  const client = new QueryClient()
  const key = signal('a')
  // (the requests out, by key: one that was aborted, or answered, is not)
  const out = signal<Record<string, number>>({})
  const count = (k: string, d: number) => out.set({ ...untrack(out), [k]: (untrack(out)[k] ?? 0) + d })
  const q = query(
    ({ signal }) => {
      const k = untrack(key)
      let done = false
      const end = () => done || ((done = true), count(k, -1))
      count(k, 1)
      signal.addEventListener('abort', end)
      return api.get(k, signal).then((v) => (end(), v), (e) => (end(), of(k)(e)))
    },
    { key: () => ['item', key()], client },
  )
  let gone: string | null = null
  const shown = () => JSON.stringify([q.data(), (q.error() as any)?.key, q.loading()])
  // (the data and the error: a reload that the unmount cancels ends, and is no longer loading — after it)
  const kept = () => JSON.stringify([q.data(), (q.error() as any)?.key])
  onCleanup(() => (gone = untrack(kept)))
  invariant(() => q.data() == null || q.data()!.key === key(), 'the data shown is the current key’s', 'query Item')
  invariant(() => q.error() === undefined || (q.error() as any).key === key(), 'the error shown is the current key’s', 'query Item')
  invariant(() => gone !== null || !q.loading() || out()[key()] > 0, 'loading only while a request of the current key is out', 'query Item')
  invariant(() => gone === null || gone === kept(), 'after the unmount no request writes', 'query Item')
  const el = document.createElement('div')
  const pre = document.createElement('pre')
  effect(() => void (pre.textContent = `${key()} ${shown()} ${JSON.stringify(out())}`))
  el.append(
    button('a', () => key.set('a')),
    button('b', () => key.set('b')),
    button('reload', () => q.reload()),
    button('mutate', () => {
      const k = untrack(key)
      // (a commit that ends after the unmount still puts back what it showed: the client's data is not the component's)
      q.mutate((d) => ({ ...d!, key: k, edited: true }), () => api.save(k).catch(of(k)))?.catch(() => {}).finally(() => gone !== null && (gone = untrack(kept)))
    }),
    pre,
  )
  return el
}

describe('query: every order of a key, a reload, a mutate, the answers and the unmount', () => {
  it('the data and the error shown are the current key’s; loading only while its request is out; no request writes after the unmount', async () => {
    const r = await explore(Item, { mock: { api }, answers, depth: 5, walks: 300 })
    if (process.env.QAT_ORDERS) console.log(`explore (query): ${r.stats.sequences} sequences, ${r.stats.states} states, ${r.stats.walks} walks${r.stats.capped ? `, capped: ${r.stats.capped}` : ''}`)
    expect(r.findings.map((f) => `${f.message}: ${f.sequence.map(label).join(' → ')}`)).toEqual([])
    expect(r.rules).toHaveLength(4)
  }, 30_000)
})
