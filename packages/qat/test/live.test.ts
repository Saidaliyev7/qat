// @vitest-environment happy-dom
// @qatjs/core/live (Phase 12 B2, D313), the page's side: one session for every live load; its keys sent
// once a burst is over; a push is the data of each load with that key; the connection lost, `stale`
// — back, every live load fetched again; a key that changes moves its subscription; a disposed
// load leaves it. (The compiled form and a node written in place: the compiler's corpus.)
import { describe, expect, it } from 'vitest'
import { root, signal } from '@qatjs/core'

const G: any = globalThis
const sources: any[] = []
G.EventSource = class {
  onmessage: any
  onerror: any
  constructor(public url: string) {
    sources.push(this)
  }
}
const posts: string[][] = []
G.fetch = async (_u: string, init: any) => (posts.push(JSON.parse(init.body)), new Response(null, { status: 204 }))
const { live, stale } = await import('../src/live')
const tick = () => new Promise((r) => setTimeout(r, 5))
const fakeLoad = () => {
  const data = signal<unknown>(undefined)
  const l = { data, reloads: 0, reload: () => l.reloads++, mutate: (f: (d: unknown) => unknown) => data.set(f(data())) }
  return l
}

describe('@qatjs/core/live', () => {
  it('one session; pushes reach every load of the key; stale on loss, fetched again on return; keys move; dispose leaves', async () => {
    const id = signal('5')
    let a: any, b: any, c: any
    const stop = root((d) => {
      a = live(fakeLoad, null, { key: () => ['stock', id()] })
      b = live(fakeLoad, null, { key: ['stock', '5'] })
      c = live(fakeLoad, null, { key: ['orders'] })
      return d
    })
    expect(sources).toHaveLength(1)
    const s = sources[0]
    s.onmessage({ data: JSON.stringify({ s: 'one' }) })
    await tick()
    expect(posts.at(-1)).toEqual(['["stock","5"]', '["orders"]'])
    s.onmessage({ data: JSON.stringify([['["stock","5"]', 4]]) })
    expect([a.data(), b.data(), c.data()]).toEqual([4, 4, undefined])
    // (lost, then back with a new session: everything fetched again, keys sent again)
    s.onerror()
    expect(stale()).toBe(true)
    s.onmessage({ data: JSON.stringify({ s: 'two' }) })
    await tick()
    expect([stale(), a.reloads, b.reloads, c.reloads]).toEqual([false, 1, 1, 1])
    // (a's key moves)
    id.set('7')
    await tick()
    expect(posts.at(-1)!.sort()).toEqual(['["orders"]', '["stock","5"]', '["stock","7"]'])
    stop()
    await tick()
    expect(posts.at(-1)).toEqual([])
    expect(sources).toHaveLength(1)
  })
})
