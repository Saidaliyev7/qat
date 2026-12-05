// @qatjs/sync-server (Phase 12 B1, D312) over real WebSockets: a room's operations reach everyone in
// it (the writer too: that confirms them); a joining client gets what it has not seen; onJoin
// refuses with 4003; a room past its cap closes with 4013; a newer version closes the older clients
// with 4009; presence; the log survives a restart in a directory and in Postgres (a stand-in client);
// the inspector gives a room's size, never its content; withSync seeds a page and keeps it out of
// shared caches; the CLI's --room.
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { attach, file, memory, postgres, relay, withSync, type PgClient } from '../src/index'

const servers: ReturnType<typeof createServer>[] = []
afterEach(() => servers.splice(0).forEach((s) => s.close()))
// (the tests' relay lets everyone in unless a test says otherwise: attach() alone lets nobody in, 14 D)
const serve = async (r: ReturnType<typeof relay>, onJoin: NonNullable<Parameters<typeof attach>[2]>['onJoin'] | null = () => true) => {
  const s = attach(createServer(), r, { onJoin: onJoin ?? undefined })
  servers.push(s)
  await new Promise<void>((ok) => s.listen(0, ok))
  return `ws://localhost:${(s.address() as any).port}/__qat/sync`
}
/** a client: what it received, and how it closed */
const client = (url: string, room: string, headers: Record<string, string> = {}) => {
  const ws = new WebSocket(`${url}?room=${room}`, { headers })
  const got: any[] = []
  const closed = new Promise<number>((ok) => ws.on('close', (code) => ok(code)))
  ws.on('message', (d) => got.push(JSON.parse(String(d))))
  const open = new Promise((ok) => ws.on('open', ok))
  return { ws, got, closed, open, send: async (m: unknown[]) => (await open, ws.send(JSON.stringify(m))) }
}
const until = async (fn: () => boolean) => {
  for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 5))
  expect(fn()).toBe(true)
}

describe('@qatjs/sync-server', () => {
  // (14 D, H3: the default let anyone who could name a room write to it — now nobody joins without onJoin)
  it('attach() without onJoin lets nobody join: 4003', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const url = await serve(relay(), null)
    expect(await client(url, 'todos').closed).toBe(4003)
    expect(await client(url, 'todos').closed).toBe(4003)
    // (and the server says why, once: the client is told only "not allowed")
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringContaining('attach() was given no onJoin')])
    warn.mockRestore()
  })

  it('passes each operation to everyone in the room; a joining client gets what it has not seen', async () => {
    const url = await serve(relay())
    const a = client(url, 'todos')
    const b = client(url, 'todos')
    await a.send(['j', 1, 0, [], 'a'])
    await b.send(['j', 1, 0, [], 'b'])
    await until(() => a.got.some((m) => m[0] == 'w') && b.got.some((m) => m[0] == 'w'))
    await a.send(['o', [['1.a', 1, '0.', '', 'Milk']]])
    await until(() => b.got.some((m) => m[0] == 'o' && m[1].length))
    expect(b.got.find((m) => m[0] == 'o' && m[1].length)).toEqual(['o', [['1.a', 1, '0.', '', 'Milk']], 1])
    // (the writer's own: its confirmation)
    expect(a.got.filter((m) => m[0] == 'o' && m[1].length)).toEqual([['o', [['1.a', 1, '0.', '', 'Milk']], 1]])
    // (sent again — a reconnect — it is kept once)
    await a.send(['o', [['1.a', 1, '0.', '', 'Milk']]])
    const c = client(url, 'todos')
    await c.send(['j', 1, 0, [['2.c', 1, '0.', '1.a', 'Bread']], 'c'])
    await until(() => c.got.some((m) => m[0] == 'w'))
    // (the log, whole — it knew no epoch of the room's — its pending write in it, accepted; then
    // joined: migrated to 0, a migrating client already there, the room's epoch)
    expect(c.got[0]).toEqual(['o', [['1.a', 1, '0.', '', 'Milk'], ['2.c', 1, '0.', '1.a', 'Bread']], 2])
    expect(c.got[1]).toEqual(['w', 0, 0, a.got.find((m) => m[0] == 'w')![3], 1])
    // (its pending write, accepted and passed on)
    await until(() => b.got.some((m) => m[0] == 'o' && m[1][0]?.[0] == '2.c'))
    for (const x of [a, b, c]) x.ws.close()
  })

  it('a room whose log cannot be loaded closes its clients with 1011 and is loaded again by the next one', async () => {
    let fail = true
    const store = { ...memory(), load: async () => (fail ? Promise.reject(new Error('the database is away')) : null) }
    const url = await serve(relay({ store }))
    const a = client(url, 'doc')
    await a.send(['j', 0, 0, [], 'a'])
    expect(await a.closed).toBe(1011)
    fail = false
    const b = client(url, 'doc')
    await b.send(['j', 0, 0, [['x1', 1]], 'b'])
    await until(() => b.got.some((m) => m[0] == 'w'))
    b.ws.close()
  })
  it('a room nobody holds leaves the relay\'s memory once saved, and comes back whole from the store', async () => {
    const r = relay({ store: memory() })
    const url = await serve(r)
    const a = client(url, 'doc')
    await a.send(['j', 0, 0, [['x1', 1], ['x2', 2]], 'a'])
    await until(() => a.got.some((m) => m[0] == 'w'))
    const b = client(url, 'doc')
    await b.send(['j', 0, 0, [], 'b'])
    await until(() => b.got.some((m) => m[0] == 'w'))
    expect(r.rooms).toBe(1)
    a.ws.close()
    await a.closed
    await new Promise((ok) => setTimeout(ok, 20))
    // (b still holds it)
    expect(r.rooms).toBe(1)
    b.ws.close()
    await b.closed
    await until(() => r.rooms == 0)
    const c = client(url, 'doc')
    await c.send(['j', 0, 0, [], 'c'])
    await until(() => c.got.some((m) => m[0] == 'o'))
    expect(c.got.find((m) => m[0] == 'o')[1].map((x: any) => x[0])).toEqual(['x1', 'x2'])
    c.ws.close()
  })
  it('a room is not let go while its save is on its way: who comes next has what the relay accepted (D366)', async () => {
    const m = memory()
    let held!: () => void
    const gate = new Promise<void>((ok) => (held = ok))
    let saving = 0
    // (a store that answers late, as one over a network does)
    const r = relay({ store: { load: m.load, save: async (...a) => (saving++, await gate, m.save(...a)) } })
    const url = await serve(r)
    const a = client(url, 'doc')
    await a.send(['j', 0, 0, [['x1', 1]], 'a'])
    await until(() => saving == 1)
    a.ws.close()
    await a.closed
    await new Promise((ok) => setTimeout(ok, 30))
    // (it left memory here, and the next client was given the store's log from before the save: none)
    expect(r.rooms).toBe(1)
    const c = client(url, 'doc')
    await c.send(['j', 0, 0, [], 'c'])
    await until(() => c.got.some((x) => x[0] == 'o'))
    expect(c.got.find((x) => x[0] == 'o')[1].map((x: any) => x[0])).toEqual(['x1'])
    held()
    c.ws.close()
    await c.closed
    await until(() => r.rooms == 0)
    expect((await m.load('doc'))!.ops.map((x) => x[0])).toEqual(['x1'])
  })

  it('a version that moved with nothing written is saved when the room is let go (D366)', async () => {
    const m = memory()
    const r = relay({ store: m })
    const url = await serve(r)
    const a = client(url, 'doc')
    await a.send(['j', 1, 0, [], 'a'])
    await until(() => a.got.some((x) => x[0] == 'o'))
    a.ws.close()
    await a.closed
    await until(() => r.rooms == 0)
    expect((await m.load('doc'))?.version).toBe(1)
    // (the only connection, gone before the 50 ms the save waits: the room came back at version 1)
    const b = client(url, 'doc')
    await b.send(['j', 2, 0, [], 'b'])
    await until(() => b.got.some((x) => x[0] == 'o'))
    b.ws.close()
    await b.closed
    await until(() => r.rooms == 0)
    expect((await m.load('doc'))?.version).toBe(2)
  })

  it('a peer whose socket cannot be written to is closed; the others of the room still get the operation', async () => {
    const r = relay({ store: memory() })
    const got: Record<string, any[]> = { a: [], b: [], c: [] }
    const closed: string[] = []
    const socket = (name: string, broken = false) => ({ send: (d: string) => { if (broken && got[name].length > 1) throw new Error('EPIPE'); got[name].push(JSON.parse(d)) }, close: () => void closed.push(name) })
    const a = r.join('doc', socket('a'))
    const b = r.join('doc', socket('b', true))
    const c = r.join('doc', socket('c'))
    for (const [x, me] of [[a, 'a'], [b, 'b'], [c, 'c']] as const) await x.message(JSON.stringify(['j', 0, 0, [], me]))
    await a.message(JSON.stringify(['o', [['op1', 1]]]))
    expect(got.c.some((m) => m[0] == 'o' && m[1].some((x: any) => x[0] == 'op1'))).toBe(true)
    expect(got.a.some((m) => m[0] == 'o' && m[1].some((x: any) => x[0] == 'op1'))).toBe(true)
    expect(closed).toEqual(['b'])
  })
  it('onJoin refuses with 4003, by the request (its cookie)', async () => {
    const url = await serve(relay(), (req) => !!req.headers.cookie?.includes('session=ok'))
    expect(await client(url, 'secret').closed).toBe(4003)
    const ok = client(url, 'secret', { cookie: 'session=ok' })
    await ok.send(['j', 1, 0, [], 'x'])
    await until(() => ok.got.some((m) => m[0] == 'w'))
    ok.ws.close()
  })

  it('a room past its cap closes the writer with 4013; a newer version closes the older clients with 4009', async () => {
    const url = await serve(relay({ cap: 200 }))
    const a = client(url, 'big')
    await a.send(['j', 1, 0, [], 'a'])
    await a.send(['o', [['1.a', 1, '0.', '', 'x'.repeat(300)]]])
    expect(await a.closed).toBe(4013)
    const old = client(url, 'v')
    await old.send(['j', 1, 0, [], 'old'])
    await until(() => old.got.some((m) => m[0] == 'w'))
    const neu = client(url, 'v')
    await neu.send(['j', 2, 0, [], 'new'])
    expect(await old.closed).toBe(4009)
    await until(() => neu.got.some((m) => m[0] == 'w'))
    // (it migrates the room: the older client could not)
    expect(neu.got.find((m) => m[0] == 'w')).toEqual(['w', 0, 1, expect.any(String), 1])
    const late = client(url, 'v')
    await late.send(['j', 1, 0, [], 'late'])
    expect(await late.closed).toBe(4009)
    neu.ws.close()
  })

  it('a migration counts once: the first of a version is kept, a later one refused; the migrating client leaving hands it on (Phase 14 B)', async () => {
    const url = await serve(relay())
    const a = client(url, 'm')
    const b = client(url, 'm')
    await a.send(['j', 2, 0, [], 'a'])
    await until(() => a.got.some((m) => m[0] == 'w'))
    expect(a.got.find((m) => m[0] == 'w')!.slice(0, 3)).toEqual(['w', 0, 1])
    await b.send(['j', 2, 0, [], 'b'])
    await until(() => b.got.some((m) => m[0] == 'w'))
    expect(b.got.find((m) => m[0] == 'w')!.slice(0, 3)).toEqual(['w', 0, 0])
    // (a leaves before migrating: b is asked)
    a.ws.close()
    await until(() => b.got.some((m) => m[0] == 'm'))
    await b.send(['o', [['2.b', 4, '', 2, [['1.b', 1, '0.', '', 'seeded']]]]])
    await until(() => b.got.some((m) => m[0] == 'o' && m[1][0]?.[0] == '2.b'))
    const c = client(url, 'm')
    await c.send(['j', 2, 0, [['2.c', 4, '', 2, [['1.c', 1, '0.', '', 'seeded']]]], 'c'])
    await until(() => c.got.some((m) => m[0] == 'w'))
    expect(c.got.find((m) => m[0] == 'x')).toEqual(['x', ['2.c']])
    expect(c.got.find((m) => m[0] == 'w')!.slice(0, 3)).toEqual(['w', 2, 0])
    for (const x of [b, c]) x.ws.close()
  })

  it('a client of another epoch — the relay restarted — is sent the whole log; what it sends back is confirmed (Phase 14 B)', async () => {
    const url = await serve(relay())
    const a = client(url, 'e')
    await a.send(['j', 1, 5, [], 'a', 'an-old-epoch'])
    await until(() => a.got.some((m) => m[0] == 'w'))
    const w = a.got.find((m) => m[0] == 'w')!
    expect(w[4]).toBe(1)
    expect(w[3]).not.toBe('an-old-epoch')
    await a.send(['o', [['1.a', 1, '0.', '', 'kept by a']], 1])
    await until(() => a.got.some((m) => m[0] == 's'))
    expect(a.got.find((m) => m[0] == 's')).toEqual(['s', w[3]])
    a.ws.close()
  })

  it('presence: passed to the others, and null when its client leaves', async () => {
    const url = await serve(relay())
    const a = client(url, 'p')
    const b = client(url, 'p')
    await a.send(['j', 1, 0, [], 'ann'])
    await b.send(['j', 1, 0, [], 'bob'])
    await until(() => b.got.some((m) => m[0] == 'w'))
    await a.send(['p', { cursor: 3 }])
    await until(() => b.got.some((m) => m[0] == 'p'))
    expect(b.got.find((m) => m[0] == 'p')).toEqual(['p', 'ann', { cursor: 3 }])
    a.ws.close()
    await until(() => b.got.some((m) => m[0] == 'p' && m[2] === null))
    b.ws.close()
  })

  it('persistence: a directory, and Postgres; the log is back after a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qat-rooms-'))
    // (a Postgres stand-in: the statements the store sends, on two tables)
    const tables = { rooms: new Map<string, number>(), ops: [] as { room: string; seq: number; op: string }[] }
    const pg: PgClient = {
      async query(text, v = []) {
        if (text.startsWith('create')) return { rows: [] }
        if (text.startsWith('select version')) return { rows: tables.rooms.has(v[0] as string) ? [{ version: tables.rooms.get(v[0] as string) }] : [] }
        if (text.startsWith('select op')) return { rows: tables.ops.filter((o) => o.room == v[0]).sort((a, b) => a.seq - b.seq).map((o) => ({ op: JSON.parse(o.op) })) }
        if (text.startsWith('insert into qat_sync_rooms')) return tables.rooms.set(v[0] as string, v[1] as number), { rows: [] }
        if (text.startsWith('insert into qat_sync_ops')) return tables.ops.some((o) => o.room == v[0] && o.seq == v[1]) || tables.ops.push({ room: v[0] as string, seq: v[1] as number, op: v[2] as string }), { rows: [] }
        throw new Error(text)
      },
    }
    try {
      for (const store of [() => file(dir), () => postgres(pg)]) {
        const r1 = relay({ store: store() })
        const url = await serve(r1)
        const a = client(url, 'kept')
        await a.send(['j', 1, 0, [], 'a'])
        await a.send(['o', [['1.a', 1, '0.', '', 'one'], ['2.a', 1, '0.', '1.a', 'two']]])
        await until(() => a.got.some((m) => m[0] == 'o' && m[1].length == 2))
        a.ws.close()
        await r1.flush()
        const r2 = relay({ store: store() })
        expect(await r2.inspect('kept')).toEqual({ room: 'kept', version: 1, ops: 2, bytes: expect.any(Number), clients: 0, present: 0 })
        expect(r2.snapshot('kept')[0].map((o) => o[0])).toEqual(['1.a', '2.a'])
      }
      expect(tables.ops.map((o) => o.seq)).toEqual([0, 1])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('Postgres: an operation taken while a save waits for the database is kept at its own place (D368)', async () => {
    const rows: { seq: number; op: string }[] = []
    let hold: (() => void) | undefined
    const pg: PgClient = {
      async query(text, v = []) {
        // (the room's row takes a moment, once: the second operation comes meanwhile)
        if (text.startsWith('insert into qat_sync_rooms') && !hold) await new Promise<void>((r) => (hold = r))
        if (text.startsWith('insert into qat_sync_ops')) rows.some((o) => o.seq == v[1]) || rows.push({ seq: v[1] as number, op: v[2] as string })
        return { rows: [] }
      },
    }
    const store = postgres(pg)
    const live = { version: 1, ops: [['1.a', 1, '0.', '', 'one']] as any[] }
    const first = store.save('r', live, [live.ops[0]])
    await until(() => !!hold)
    live.ops.push(['2.a', 1, '0.', '1.a', 'two'])
    const second = store.save('r', live, [live.ops[1]])
    hold!()
    await Promise.all([first, second])
    expect(rows.sort((a, b) => a.seq - b.seq).map((o) => [o.seq, JSON.parse(o.op)[0]])).toEqual([[0, '1.a'], [1, '2.a']])
  })

  it('a save the store refused is made again: what the relay took is in the store once it answers (D369)', async () => {
    const rows: { seq: number; op: string }[] = []
    let refuse = 1
    const pg: PgClient = {
      async query(text, v = []) {
        if (text.startsWith('select version')) return { rows: [] }
        if (text.startsWith('insert into qat_sync_ops')) {
          if (refuse-- > 0) throw new Error('the connection was lost')
          rows.some((o) => o.seq == v[1]) || rows.push({ seq: v[1] as number, op: v[2] as string })
        }
        return { rows: [] }
      },
    }
    const said = console.error
    console.error = () => {}
    try {
      const r = relay({ store: postgres(pg) })
      const a = r.join('doc', { send() {}, close() {} })
      await a.message(JSON.stringify(['j', 1, 0, [], 'a']))
      await a.message(JSON.stringify(['o', [['1.a', 1, '0.', '', 'first']]]))
      // (the timer's save, refused)
      await until(() => refuse < 1)
      await new Promise((ok) => setTimeout(ok, 10))
      expect(rows).toEqual([])
      await r.flush()
      expect(rows.map((o) => [o.seq, JSON.parse(o.op)[0]])).toEqual([[0, '1.a']])
    } finally {
      console.error = said
    }
  })

  it('saves of a room go one after another, and Postgres keeps the newer version whichever ends last (D369)', async () => {
    // (the relay: a save asked for while one is on its way begins when that one has ended)
    const m = memory()
    let now = 0
    let most = 0
    let begun = 0
    let open: (() => void) | undefined
    const r = relay({ store: { load: m.load, save: async (...a) => (begun++, (most = Math.max(most, ++now)), await new Promise<void>((ok) => (open = ok)), now--, m.save(...a)) } })
    const a = r.join('doc', { send() {}, close() {} })
    await a.message(JSON.stringify(['j', 1, 0, [], 'a']))
    await a.message(JSON.stringify(['o', [['1.a', 1, '0.', '', 'one']]]))
    await until(() => begun == 1)
    await a.message(JSON.stringify(['o', [['2.a', 1, '0.', '1.a', 'two']]]))
    const done = r.flush()
    await new Promise((ok) => setTimeout(ok, 80))
    expect([most, begun]).toEqual([1, 1])
    open!()
    await until(() => begun == 2)
    open!()
    await done
    expect((await m.load('doc'))!.ops.map((x) => x[0])).toEqual(['1.a', '2.a'])
    // (the store, asked directly: the statement keeps the greater version)
    const sent: string[] = []
    await postgres({ query: async (text) => (sent.push(text), { rows: [] }) }).save('doc', { version: 2, ops: [] }, [])
    expect(sent.find((t) => t.startsWith('insert into qat_sync_rooms'))).toContain('greatest(qat_sync_rooms.version, $2)')
  })

  it('the inspector (--room) prints a room’s size and version, never its content', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qat-rooms-'))
    try {
      const r = relay({ store: file(dir) })
      const url = await serve(r)
      const a = client(url, 'board')
      await a.send(['j', 3, 0, [], 'a'])
      await a.send(['o', [['1.a', 0, '0.', 'title', 'a private plan']]])
      await until(() => a.got.some((m) => m[0] == 'o' && m[1].length))
      a.ws.close()
      await r.flush()
      const out = execFileSync(process.execPath, [join(import.meta.dirname, '../bin/qatjs-sync-server.js'), '--room', 'board', '--store', 'file:' + dir], { encoding: 'utf8' })
      expect(JSON.parse(out)).toMatchObject({ room: 'board', version: 3, ops: 1, clients: 0 })
      expect(out).not.toContain('private plan')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('withSync: a page that read a room carries its log, and is private; one that did not is unchanged', async () => {
    const r = relay({ store: memory() })
    r.join('todos', { send() {}, close() {} }).message(JSON.stringify(['j', 1, 0, [['1.a', 1, '0.', '', 'Milk']], 'a']))
    await new Promise((ok) => setTimeout(ok, 10))
    const G: any = globalThis
    const handler = withSync(async (req: Request) => {
      if (new URL(req.url).pathname == '/todos') G.__qat_sync_read('todos')
      return new Response('<html><body><main>…</main></body></html>', { headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=60' } })
    }, r)
    const res = await handler(new Request('http://x/todos'))
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.text()).toBe('<html><body><main>…</main><script type="application/json" id="qat-sync">{"todos":[[["1.a",1,"0.","","Milk"]],1]}</script></body></html>')
    const other = await handler(new Request('http://x/about'))
    expect(other.headers.get('cache-control')).toBe('public, max-age=60')
    expect(await other.text()).not.toContain('qat-sync')
    // (the server's shared() mirrors the relay)
    const seen: unknown[] = []
    expect(G.__qat_sync('todos', (ops: unknown[]) => seen.push(...ops))[1]).toBe(1)
    delete G.__qat_sync
    delete G.__qat_sync_read
  })

  it('a live hub over a WebSocket at /__qat/live (@qatjs/core/live/ws): the session, its keys, the pushes (12 B2)', async () => {
    const { live } = await import('../../server/src/live')
    let n = 1
    const hub = live({ resolve: { n: (_, req) => n + (req.headers.get('cookie') ? 100 : 0) } })
    const s = attach(createServer(), null, { live: hub })
    servers.push(s)
    await new Promise<void>((ok) => s.listen(0, ok))
    const ws = new WebSocket(`ws://localhost:${(s.address() as any).port}/__qat/live`, { headers: { cookie: 'session=1' } })
    const got: any[] = []
    ws.on('message', (d) => got.push(JSON.parse(String(d))))
    await until(() => got.length > 0)
    expect(got[0]).toEqual({ s: expect.any(String) })
    ws.send(JSON.stringify(['["n"]']))
    await until(() => got.length > 1)
    expect(got[1]).toEqual([['["n"]', 101]])
    n = 2
    hub.changed('n')
    await until(() => got.length > 2)
    expect(got[2]).toEqual([['["n"]', 102]])
    ws.close()
    await until(() => hub.sessions === 0)
  })
})
