// @qatjs/server/live (Phase 12 B2, D313): a page's session (Server-Sent Events), the keys it
// subscribes to, each pushed its value now, then again only when a change makes it differ; changes
// within 50 ms pushed together; a cap per session; sessions isolated, each resolved with its own
// request's auth; a key read once; withLive answering the server render's fetch in process; a
// session gone when its page is; and the adapters — poll-and-diff, Postgres NOTIFY, SQLite.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { live, poll, postgres, sqlite, withLive } from '../src/live'

// (node:sqlite: Node 22.13 and later without a flag — on 22.12, the engines' minimum, the SQLite part
// is skipped, and the docs say an app there brings better-sqlite3: 14)
const DatabaseSync: any = await import('node:sqlite').then((m) => m.DatabaseSync, () => null)
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
/** a page's session: its events as they arrive, and how to set its keys */
async function page(hub: ReturnType<typeof live>, cookie = '') {
  const ctrl = new AbortController()
  const res = (await hub.handle(new Request('http://x/__qat/live', { headers: { accept: 'text/event-stream', cookie }, signal: ctrl.signal })))!
  expect(res.headers.get('content-type')).toBe('text/event-stream')
  const events: any[] = []
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  ;(async () => {
    for (;;) {
      const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }))
      if (done) break
      for (const m of dec.decode(value).matchAll(/^data: (.*)$/gm)) events.push(JSON.parse(m[1]))
    }
  })()
  await tick()
  const id = events[0].s as string
  const keys = async (...ks: unknown[][]) => {
    const r = (await hub.handle(new Request(`http://x/__qat/live?s=${id}`, { method: 'POST', body: JSON.stringify(ks.map((k) => JSON.stringify(k))) })))!
    expect(r.status).toBe(204)
  }
  return { events, keys, close: () => ctrl.abort(), pushes: () => events.slice(1) }
}

describe('@qatjs/server/live', () => {
  it('a session: its keys pushed their value now; a change pushes only the key that differs', async () => {
    const stock: Record<string, number> = { '5': 3, '7': 9 }
    const hub = live({ resolve: { stock: ([id]) => stock[id as string] } })
    const p = await page(hub)
    await p.keys(['stock', '5'], ['stock', '7'])
    await tick(80)
    expect(p.pushes()).toEqual([[['["stock","5"]', 3], ['["stock","7"]', 9]]])
    stock['5'] = 2
    hub.changed('stock', '5')
    hub.changed('stock', '7') // (resolved again, the same: nothing pushed for it)
    await tick(80)
    expect(p.pushes().at(-1)).toEqual([['["stock","5"]', 2]])
    // (no change at all: nothing)
    hub.changed()
    await tick(80)
    expect(p.pushes()).toHaveLength(2)
    p.close()
  })

  it('a change while a slow resolve runs is resolved after it: the newest value is pushed last (D364)', async () => {
    let db = 'v0'
    let calls = 0
    let running = 0
    let most = 0
    // (the second resolve is the slow one: it reads v1, and answers after the window is long over)
    const hub = live({
      resolve: {
        x: async () => {
          const seen = db
          most = Math.max(most, ++running)
          await tick(++calls === 2 ? 150 : 5)
          running--
          return seen
        },
      },
    })
    const events: any[] = []
    const s = hub.connect(new Request('http://x/'), (d) => events.push(JSON.parse(d)))
    s.keys(['["x"]'])
    await tick(100)
    db = 'v1'
    hub.changed('x')
    await tick(70)
    db = 'v2'
    hub.changed('x')
    await tick(400)
    expect(events.slice(1).map((e) => e[0][1])).toEqual(['v0', 'v1', 'v2'])
    expect(most).toBe(1)
    s.close()
  })
  it('changes within 50 ms are one push; a session holds at most `cap` keys', async () => {
    let n = 0
    const hub = live({ resolve: { count: () => n }, cap: 2 })
    const p = await page(hub)
    await p.keys(['count', 'a'], ['count', 'b'], ['count', 'c'])
    await tick(80)
    expect(p.pushes()).toEqual([[['["count","a"]', 0], ['["count","b"]', 0]]])
    for (let i = 0; i < 10; i++) (n = i + 1), hub.changed('count')
    await tick(80)
    expect(p.pushes()).toHaveLength(2)
    expect(p.pushes()[1]).toEqual([['["count","a"]', 10], ['["count","b"]', 10]])
    p.close()
  })

  it('sessions are isolated: each key resolved with its own request (the auth is the request’s)', async () => {
    const orders: Record<string, string[]> = { ann: ['A1'], bob: ['B1', 'B2'] }
    const hub = live({ resolve: { mine: (_, req) => orders[/user=(\w+)/.exec(req.headers.get('cookie') ?? '')?.[1] ?? ''] ?? null } })
    const ann = await page(hub, 'user=ann')
    const bob = await page(hub, 'user=bob')
    await ann.keys(['mine'])
    await bob.keys(['mine'])
    await tick(80)
    expect([ann.pushes(), bob.pushes()]).toEqual([[[['["mine"]', ['A1']]]], [[['["mine"]', ['B1', 'B2']]]]])
    orders.bob.push('B3')
    hub.changed('mine')
    await tick(80)
    expect([ann.pushes().length, bob.pushes().at(-1)]).toEqual([1, [['["mine"]', ['B1', 'B2', 'B3']]]])
    expect(hub.sessions).toBe(2)
    // (a page gone: its session with it)
    ann.close()
    await tick(10)
    expect(hub.sessions).toBe(1)
    bob.close()
  })

  it('a page gone while a push is pending: nothing written to its closed stream, nothing thrown (the shop’s version e2e found it)', async () => {
    let n = 0
    const hub = live({ resolve: { n: () => n } })
    const p = await page(hub)
    await p.keys(['n'])
    n = 1
    hub.changed('n')
    p.close()
    await tick(120)
    expect(hub.sessions).toBe(0)
  })

  it('a key read once (GET ?k=), private; unknown keys and sessions are 404', async () => {
    const hub = live({ resolve: { stock: ([id]) => (id === '5' ? 3 : 0) } })
    const r = (await hub.handle(new Request('http://x/__qat/live?k=' + encodeURIComponent('["stock","5"]'))))!
    expect([r.status, await r.json(), r.headers.get('cache-control')]).toEqual([200, 3, 'private, no-store'])
    expect((await hub.handle(new Request('http://x/__qat/live?k=' + encodeURIComponent('["nope"]'))))!.status).toBe(404)
    expect((await hub.handle(new Request('http://x/__qat/live?s=gone', { method: 'POST', body: '[]' })))!.status).toBe(404)
    expect(await hub.handle(new Request('http://x/other'))).toBeNull()
  })

  it('withLive: the endpoint beside the app; the server render’s fetch of a key answered in process, with the page’s cookie', async () => {
    const hub = live({ resolve: { who: (_, req) => req.headers.get('cookie') } })
    const handler = withLive(async () => {
      const v = await (await fetch('/__qat/live?k=' + encodeURIComponent('["who"]'))).json()
      return new Response(`<p>${v}</p>`, { headers: { 'content-type': 'text/html' } })
    }, hub)
    expect(await (await handler(new Request('http://x/page', { headers: { cookie: 'user=ann' } }))).text()).toBe('<p>user=ann</p>')
    expect((await handler(new Request('http://x/__qat/live?k=' + encodeURIComponent('["who"]'), { headers: { cookie: 'c' } }))).status).toBe(200)
  })

  it('adapters: poll and diff; Postgres NOTIFY; SQLite’s data_version, moved by another connection', async () => {
    let v = 1
    const hub = live({ resolve: { v: () => v } })
    const p = await page(hub)
    await p.keys(['v'])
    await tick(80)
    const stop = poll(hub, { every: 20 })
    v = 2
    await tick(120)
    stop()
    expect(p.pushes().at(-1)).toEqual([['["v"]', 2]])
    // (Postgres: a stand-in client)
    let notify: (m: { channel: string; payload?: string }) => void = () => {}
    const queries: string[] = []
    await postgres(hub, { query: async (t) => void queries.push(t), on: (_e, fn) => (notify = fn) })
    expect(queries).toEqual(['LISTEN qat_live'])
    v = 3
    notify({ channel: 'qat_live', payload: '["v"]' })
    await tick(80)
    expect(p.pushes().at(-1)).toEqual([['["v"]', 3]])
    // (SQLite: this server's connection watches; another writes)
    const dir = mkdtempSync(join(tmpdir(), 'qat-live-'))
    if (DatabaseSync) try {
      const file = join(dir, 'stock.db')
      const mine = new DatabaseSync(file)
      mine.exec('create table stock (id text primary key, n int); insert into stock values (\'5\', 3)')
      const db = live({ resolve: { stock: ([id]) => (mine.prepare('select n from stock where id = ?').get(id as string) as any).n } })
      const q = await page(db)
      await q.keys(['stock', '5'])
      await tick(80)
      const off = sqlite(db, mine, { every: 20 })
      const other = new DatabaseSync(file)
      other.prepare('update stock set n = 1 where id = ?').run('5')
      await tick(150)
      off()
      expect(q.pushes().at(-1)).toEqual([['["stock","5"]', 1]])
      // (a writer holding the database across several polls: each read meets `database is
      // locked`; the poll waits it out instead of throwing out of its timer — the admin's server
      // died of it in CI, 14 D — and the write, once committed, is pushed)
      const again = sqlite(db, mine, { every: 20 })
      other.exec('begin exclusive')
      other.prepare('update stock set n = 7 where id = ?').run('5')
      await tick(120)
      other.exec('commit')
      await tick(150)
      again()
      expect(q.pushes().at(-1)).toEqual([['["stock","5"]', 7]])
      other.close()
      // (nothing lost under the lock: the server's own change — hub.changed(), the database read
      // by its resolver — made while another connection holds a write lock fails to resolve
      // (`database is locked`); it is resolved again, after 100 ms doubling to 1 s, and pushed once
      // the lock is gone, before a later change and in order with it, 14 D owner's item 1)
      let bonus = 0
      const hub2 = live({ resolve: { stock: ([id]) => (mine.prepare('select n from stock where id = ?').get(id as string) as any).n + bonus } })
      const q2 = await page(hub2)
      await q2.keys(['stock', '5'])
      await tick(80)
      expect(q2.pushes().at(-1)).toEqual([['["stock","5"]', 7]])
      const holder = new DatabaseSync(file)
      holder.exec('begin exclusive')
      bonus = 1
      hub2.changed('stock', '5')
      await tick(300) // (the lock held across the first retries)
      expect(q2.pushes().at(-1)).toEqual([['["stock","5"]', 7]])
      holder.exec('commit')
      holder.close()
      const released = Date.now()
      while (JSON.stringify(q2.pushes().at(-1)) !== JSON.stringify([['["stock","5"]', 8]]) && Date.now() - released < 2000) await tick(10)
      expect(q2.pushes().at(-1)).toEqual([['["stock","5"]', 8]])
      // (its worst case after the release: the retry's cap, 1 s, and the 50 ms window)
      expect(Date.now() - released).toBeLessThan(1100)
      bonus = 2
      hub2.changed('stock', '5')
      await tick(120)
      expect(q2.pushes().slice(-2)).toEqual([[['["stock","5"]', 8]], [['["stock","5"]', 9]]])
      q2.close()
      mine.close()
      q.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    p.close()
  })
})
