// SPDX-License-Identifier: MIT
/**
 * `@qatjs/sync-server` (Phase 12 B1, D312): the reference relay for `@qatjs/core/sync`. A room is an
 * append-only log of operations; the relay passes each new one to everyone in the room, keeps the
 * log (memory, a directory, Postgres), and sends a joining client what it has not seen. It never
 * reads an operation's content: an operation is kept or not by its id alone, and the size cap
 * counts bytes. `qatjs dev` runs one at `/__qat/sync`.
 *
 *   import { createServer } from 'node:http'
 *   import { attach, file, relay } from '@qatjs/sync-server'
 *   const r = relay({ store: file('./rooms'), onJoin: (req, room) => req.headers.cookie?.includes('session=') ?? false })
 *   attach(createServer(app), r).listen(3000)
 *
 * The protocol (JSON arrays over a WebSocket, `?room=` in the URL): the client sends `['j', version,
 * from, pending, me]` (its version, how many of the room's operations it has, its writes not yet
 * confirmed, its id, the room's epoch it last knew), then `['o', ops]` and `['p', presence]`; the
 * relay sends `['o', ops, length]` (to everyone, the writer included: that confirms it),
 * `['w', migrated, go, epoch, whole]` (joined: the version the room is migrated to; whether this
 * client migrates it; the room's epoch — a client that knew another, after a restart, is sent the
 * whole log and sends back what it holds), `['m']` (migrate it now: the migrating client left),
 * `['x', ids]` (a migration of a version already migrated, refused), `['s', epoch]` (the whole log
 * a client sent back, `['o', log, 1]`, is here) and `['p', client, presence]`.
 * A migration is one operation (kind 4) holding its writes: the first of a version counts. It closes with 4003 (onJoin refused, or
 * none given), 4008 (a version past `version`, or none), 4009 (a newer version holds the room) or 4013 (the room is full). An
 * operation's id is opaque to the relay (a vault's is a nonce); each client drops an id whose clock is
 * no counter.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, Server } from 'node:http'
import { join } from 'node:path'
import { WebSocketServer } from 'ws'

/** an operation, as @qatjs/core/sync writes it; the relay reads its id only */
/** the missing-onJoin notice was given */
let said = false

export type Op = [string, ...unknown[]]
/** a room as a store keeps it */
export interface Saved {
  version: number
  ops: Op[]
}
/** where rooms are kept */
export interface Store {
  load(room: string): Promise<Saved | null>
  /** `added`: the operations appended since the last save (a log store appends only those) */
  save(room: string, saved: Saved, added: Op[]): Promise<void>
}
/** a connection, as `ws` gives it (and a test's stand-in) */
export interface Socket {
  send(data: string): void
  close(code?: number, reason?: string): void
}
export interface RelayOptions {
  store?: Store
  /** may this request join this room? (the request's own auth: its cookies, its headers) */
  onJoin?: (req: IncomingMessage, room: string) => boolean | Promise<boolean>
  /** a room's size cap, in bytes of operations (default 5 MB): a write past it closes with 4013 */
  cap?: number
  /**
   * the highest app version the rooms may hold (a store's `version`): a join or a migration above
   * it closes with 4008 — no client can raise a room past what this server deploys, and close the
   * room to everyone else (14 D, H3). Unset: any version a client claims.
   */
  version?: number
}

type Peer = { s: Socket; v: number; me: string; p?: unknown }
type Room = Saved & { ids: Set<string>; bytes: number; peers: Set<Peer>; mirrors: Set<(ops: Op[], at: number) => void>; ready: Promise<void>; /** the connections that hold the room (joined or not yet) */ conns: number; added: Op[]; /** the timer's save, while it is on its way */ saving?: Promise<unknown>; /** the wait before a failed save is tried again, ms */ wait?: number; timer?: ReturnType<typeof setTimeout>; epoch: string; migrated: number; migrator?: Peer }
/** a migration's version (an operation of kind 4: `[id, 4, '', version, writes]`), or 0 */
const migration = (x: Op) => (x[1] === 4 && typeof x[3] == 'number' ? x[3] : 0)

/** rooms in memory only (a restart empties them) */
export const memory = (): Store => {
  const m = new Map<string, Saved>()
  return { load: async (r) => m.get(r) ?? null, save: async (r, s) => void m.set(r, { version: s.version, ops: [...s.ops] }) }
}

/** rooms as JSON files in `dir`, one per room */
export const file = (dir: string): Store => {
  mkdirSync(dir, { recursive: true })
  const at = (r: string) => join(dir, encodeURIComponent(r) + '.json')
  return {
    load: async (r) => {
      try {
        return JSON.parse(readFileSync(at(r), 'utf8'))
      } catch {
        return null
      }
    },
    save: async (r, s) => writeFileSync(at(r), JSON.stringify({ version: s.version, ops: s.ops })),
  }
}

/** a Postgres client, as `pg`'s `Client` or `Pool` is: no driver is bundled */
export interface PgClient {
  query(text: string, values?: unknown[]): Promise<{ rows: any[] }>
}
/** rooms in Postgres: `qat_sync_rooms` (a room's version) and `qat_sync_ops` (its log, appended) */
export const postgres = (pg: PgClient): Store => {
  const ready = pg.query(
    'create table if not exists qat_sync_rooms (room text primary key, version int not null); create table if not exists qat_sync_ops (room text not null, seq int not null, op jsonb not null, primary key (room, seq))',
  )
  return {
    async load(r) {
      await ready
      const v = await pg.query('select version from qat_sync_rooms where room = $1', [r])
      if (!v.rows.length) return null
      const ops = await pg.query('select op from qat_sync_ops where room = $1 order by seq', [r])
      return { version: v.rows[0].version, ops: ops.rows.map((x) => x.op) }
    },
    async save(r, s, added) {
      // (where these go in the log, read before the first wait: the room is the live one, and an
      // operation taken during the waits moved them one place on — the next save then asked for a
      // place already taken, and was left out, D368)
      const from = s.ops.length - added.length
      const version = s.version
      await ready
      await pg.query('insert into qat_sync_rooms (room, version) values ($1, $2) on conflict (room) do update set version = greatest(qat_sync_rooms.version, $2)', [r, version])
      for (const [i, op] of added.entries()) await pg.query('insert into qat_sync_ops (room, seq, op) values ($1, $2, $3) on conflict do nothing', [r, from + i, JSON.stringify(op)])
    },
  }
}

/** a relay: rooms, their logs and their peers */
export function relay(o: RelayOptions = {}) {
  const store = o.store ?? memory()
  const cap = o.cap ?? 5e6
  const rooms = new Map<string, Room>()
  const room = (name: string): Room => {
    let r = rooms.get(name)
    if (!r) {
      // (an epoch per room loaded: a client that knew another — this relay restarted, and may have
      // lost what it had not saved — is sent the whole log and sends back all it holds)
      const made: Room = { version: 0, ops: [], ids: new Set(), bytes: 0, peers: new Set(), mirrors: new Set(), added: [], ready: Promise.resolve(), conns: 0, epoch: Math.random().toString(36).slice(2, 10), migrated: 0 }
      made.ready = store.load(name).then((s) => {
        if (s) Object.assign(made, { version: s.version, ops: s.ops, ids: new Set(s.ops.map((x) => x[0])), bytes: JSON.stringify(s.ops).length, migrated: Math.max(0, ...s.ops.map(migration)) })
        for (const m of made.mirrors) m(made.ops, made.ops.length)
      })
      rooms.set(name, (r = made))
      // (a log that could not be loaded: the room is forgotten, so the next client loads it again;
      // the ones that wait on `ready` are closed where their message is read)
      made.ready.catch(() => rooms.get(name) == made && rooms.delete(name))
    }
    return r
  }
  /**
   * Save what a room has taken since its last save. One save at a time per room, each after the one
   * before it; and what a save could not write goes back to the front of what is to be saved. (A
   * save began whenever the timer said, beside one still on its way — two that ended the other way
   * round left the older version in the store; and one that failed was logged and its operations
   * forgotten: a store that is given only what was added, Postgres, never had them, though the relay
   * had told their writer they were taken, D369.)
   */
  const write = (name: string, r: Room): Promise<unknown> => {
    const p: Promise<unknown> = (r.saving = Promise.resolve(r.saving)
      .catch(() => {})
      .then(async () => {
        const added = r.added.splice(0)
        try {
          await store.save(name, r, added)
          r.wait = undefined
        } catch (e) {
          r.added.unshift(...added)
          throw e
        }
      })
      .finally(() => r.saving == p && (r.saving = undefined)))
    return p
  }
  /** a save that failed: said, and tried again after 1 s, doubling to 30 s, until the store takes it */
  const failed = (name: string, r: Room) => (e: unknown) => {
    console.error(`qat sync: room ${name} was not saved:`, e)
    if (rooms.get(name) == r) persist(name, r, (r.wait = Math.min((r.wait ?? 500) * 2, 3e4)))
  }
  // (saved at most every 50 ms per room: a burst of writes is one save)
  const persist = (name: string, r: Room, ms = 50) =>
    (r.timer ??= setTimeout(() => {
      r.timer = undefined
      // (a room nobody holds any more — its save failed as it was let go — leaves once this one is in)
      write(name, r).then(() => release(name, r), failed(name, r))
    }, ms))
  /**
   * A room nobody holds — no connection, no mirror — leaves the relay's memory once what it has is
   * saved: a relay that runs for months served every room ever opened from memory. The next client
   * loads it again from the store (a new epoch: it is sent the whole log, as after a restart).
   */
  const release = (name: string, r: Room) => {
    const idle = () => !r.conns && !r.mirrors.size && rooms.get(name) == r
    if (!idle()) return
    r.ready
      .then(async () => {
        if (!idle()) return
        // (a save that was due — a version that moved with nothing written is one — is made now:
        // the timer was cleared, and a room that had only moved its version came back at the
        // old one, D366)
        const due = r.timer
        clearTimeout(r.timer)
        r.timer = undefined
        // (a save already on its way is waited for: the room left memory under it, and whoever
        // came next was given the store's log from before it — what the relay had accepted was
        // not in what it sent, D366)
        await (r.added.length || due ? write(name, r) : r.saving)
        // (someone came, or wrote, while it was being saved: it stays)
        if (idle() && !r.added.length && !r.timer && !r.saving) rooms.delete(name)
      })
      .catch(failed(name, r))
  }
  // (a socket that cannot be written to is its own peer's trouble: it is closed, and the others
  // of the room still get what was said — one throw in the middle of a room's turn left the
  // peers after it without the operation)
  const say = (p: Peer, m: unknown[]) => {
    try {
      p.s.send(JSON.stringify(m))
    } catch {
      try {
        p.s.close(1011, 'the socket could not be written to')
      } catch {
        // (already gone)
      }
    }
  }
  /** `quiet`: the joining client, sent its writes back with the log (an echo first would move its cursor past what it has not seen) */
  const accept = (name: string, r: Room, ops: Op[], from: Peer, quiet?: Peer) => {
    // (an id is opaque here — a vault's is a nonce: what a clock in it says is each client's to check, 14 D)
    let fresh = ops.filter((x) => Array.isArray(x) && typeof x[0] == 'string' && !r.ids.has(x[0]))
    // (a migration past the version this server deploys: refused, as a join of it is)
    if (o.version != null && fresh.some((x) => migration(x) > o.version!)) return from.s.close(4008, 'an unknown version')
    // (a migration counts once: the first of a version is kept; a later one is refused, and its
    // writer undoes it — Phase 14 B)
    const refused = fresh.filter((x) => migration(x) && migration(x) <= r.migrated).map((x) => x[0])
    if (refused.length) say(from, ['x', refused]), (fresh = fresh.filter((x) => !refused.includes(x[0])))
    for (const x of fresh) if (migration(x) > r.migrated) (r.migrated = migration(x)), (r.migrator = undefined)
    if (!fresh.length) return
    const size = JSON.stringify(fresh).length
    if (r.bytes + size > cap) return from.s.close(4013, 'the room is full')
    r.bytes += size
    for (const x of fresh) r.ids.add(x[0]), r.ops.push(x), r.added.push(x)
    persist(name, r)
    for (const p of r.peers) if (p != quiet) say(p, ['o', fresh, r.ops.length])
    for (const m of r.mirrors) m(fresh, r.ops.length)
  }
  return {
    /**
     * A connection to `name` (onJoin already passed): returns what to call with each message, and
     * on close.
     */
    join(name: string, s: Socket) {
      const r = room(name)
      r.conns++
      const peer: Peer = { s, v: 0, me: '' }
      let joined: Promise<void> | null = null
      let open = true
      return {
        message: async (data: string) => {
          let m: any[]
          try {
            m = JSON.parse(data)
          } catch {
            return
          }
          try {
            await r.ready
          } catch {
            // (the store could not load the room: this client is closed, the next one loads it again)
            return s.close(1011, 'the room could not be read')
          }
          // (it closed while the room was being read: its join was taken all the same — a peer
          // nobody was behind, counted and written to for as long as the room was held, and the one
          // asked to migrate a version when it was the first to need it: nobody here was, D370)
          if (!open) return
          if (m[0] == 'j' && !joined) {
            joined = (async () => {
              const [, version, from, pending, me, epoch] = m
              if (!Number.isSafeInteger(version) || version < 0 || (o.version != null && version > o.version)) return s.close(4008, 'an unknown version')
              if (r.version > version) return s.close(4009, 'a newer version holds the room')
              if (version > r.version) {
                r.version = version
                for (const p of r.peers) if (p.v < version) p.s.close(4009, 'a newer version holds the room')
                persist(name, r)
              }
              Object.assign(peer, { v: version, me: String(me) })
              r.peers.add(peer)
              // (what it wrote offline first — a migration among it counts before another is asked for)
              accept(name, r, Array.isArray(pending) ? pending : [], peer, peer)
              const whole = epoch !== r.epoch
              say(peer, ['o', whole ? r.ops : r.ops.slice(Number(from) || 0), r.ops.length])
              // (one client migrates a version: the first to join that needs it; another, if it leaves first)
              const go = version > r.migrated && !(r.migrator && r.peers.has(r.migrator) && r.migrator.v >= version)
              if (go) r.migrator = peer
              say(peer, ['w', r.migrated, go ? 1 : 0, r.epoch, whole ? 1 : 0])
              for (const p of r.peers) if (p != peer && p.p != null) say(peer, ['p', p.me, p.p])
            })()
            return
          }
          await joined
          if (!r.peers.has(peer)) return
          if (m[0] == 'o' && Array.isArray(m[1])) {
            accept(name, r, m[1], peer)
            // (a whole log sent back after a restart: confirmed, so the client takes this epoch)
            if (m[2]) say(peer, ['s', r.epoch])
          }
          else if (m[0] == 'p') {
            peer.p = m[1]
            for (const p of r.peers) if (p != peer) say(p, ['p', peer.me, m[1]])
          }
        },
        close: () => {
          if (!open) return
          open = false
          r.conns--
          if (r.peers.delete(peer)) {
            // (its migration not made: the next client that needs it makes it)
            if (r.migrator === peer) {
              r.migrator = [...r.peers].find((p) => p.v > r.migrated)
              if (r.migrator) say(r.migrator, ['m'])
            }
            if (peer.p != null) for (const p of r.peers) say(p, ['p', peer.me, null])
          }
          release(name, r)
        },
      }
    },
    /** a server-side copy of `name` (server rendering): `cb` gets the log now and each write after */
    mirror(name: string, cb: (ops: Op[], at: number) => void): [Op[], number] {
      const r = room(name)
      r.mirrors.add(cb)
      return [r.ops, r.ops.length]
    },
    /** what a page is seeded with: the room's log and its length */
    snapshot: (name: string): [Op[], number] => [room(name).ops, room(name).ops.length],
    /** the inspector's view of a room: its size and who is in it, never its content */
    async inspect(name: string) {
      const r = room(name)
      await r.ready
      return { room: name, version: r.version, ops: r.ops.length, bytes: r.bytes, clients: r.peers.size, present: [...r.peers].filter((p) => p.p != null).length }
    },
    /** write what is pending now (a shutdown) */
    /** the rooms held in memory now (a room nobody holds leaves once it is saved) */
    get rooms() {
      return rooms.size
    },
    // (a room still being read is saved once it is: it was saved as it stood, empty, and a store
    // that is given the whole room had that in place of its log until the next save; one that
    // could not be read has nothing to save. And a flush's save ends as the timer's does — the room
    // let go if nobody holds it, a refused save tried again: flush() had taken the timer's place
    // and neither was done, so the room stayed in memory, and what was refused waited for the next
    // write to be saved, D370)
    flush: () =>
      Promise.all(
        [...rooms].map(([n, r]) =>
          r.ready.then(
            () => (clearTimeout(r.timer), (r.timer = undefined), write(n, r).then((v) => (release(n, r), v), (e) => (failed(n, r)(e), Promise.reject(e)))),
            () => {},
          ),
        ),
      ),
  }
}
export type Relay = ReturnType<typeof relay>

/** a live hub (`@qatjs/server/live`), as `attach` serves it over a WebSocket */
export interface LiveHub {
  connect(req: Request, push: (data: string) => void): { keys(list: unknown): void; close(): void }
}

/**
 * Serve `r` on `server`'s WebSocket upgrades at `path` (default `/__qat/sync`), and a live hub at
 * `/__qat/live` (`@qatjs/core/live/ws`: each socket one page's session); other upgrades are left to other
 * listeners.
 */
export function attach<S extends Server>(server: S, r: Relay | null, o: { path?: string; /** who may join a room (required: without it, nobody does) */ onJoin?: RelayOptions['onJoin']; live?: LiveHub | null | (() => LiveHub | null | Promise<LiveHub | null>) } = {}): S {
  // (a message is a client's own operations or its keys: 8 MB at most, where ws's own limit is 100 MiB)
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8e6 })
  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x')
    if (url.pathname == '/__qat/live' && o.live) {
      const hub = typeof o.live == 'function' ? await o.live() : o.live
      if (!hub) return
      const headers = Object.entries(req.headers).filter(([k, v]) => v != null && !k.startsWith(':')).map(([k, v]) => [k, String(v)] as [string, string])
      return wss.handleUpgrade(req, socket, head, (ws) => {
        const s = hub.connect(new Request(`http://${req.headers.host}${req.url}`, { headers }), (d) => ws.send(d))
        ws.on('message', (d) => {
          try {
            s.keys(JSON.parse(String(d)))
          } catch {}
        })
        ws.on('close', () => s.close())
      })
    }
    if (url.pathname != (o.path ?? '/__qat/sync') || !r) return
    const name = url.searchParams.get('room') ?? ''
    // (no onJoin: nobody joins — a room is the app's to open, by its session; qatjs dev and qatjs preview,
    // on this machine, pass their own; 14 D, H3)
    const ok = !!name && !!o.onJoin && (await o.onJoin(req, name))
    // (said once, on the server: the client sees only 4003, which reads as a bug of the relay)
    if (!o.onJoin && !said) (said = true), console.warn(`@qatjs/sync-server: a join to room ${JSON.stringify(name)} was refused (4003) — attach() was given no onJoin, and without one nobody joins. Pass onJoin: (request, room) => …, true for who may write to the room (by the request's session)`)
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (!ok) return ws.close(4003, 'not allowed')
      const c = r.join(name, ws)
      // (what fails here — the store's load — closes this client; it is never an unhandled rejection)
      ws.on('message', (d) => c.message(String(d)).catch((e) => (console.error(`qat sync: room ${name}:`, e), ws.close(1011, 'the room could not be read'))))
      ws.on('close', c.close)
    })
  })
  return server
}

/**
 * Server rendering with shared documents: `shared()` on the server mirrors the relay's rooms, and a
 * page that read one carries its log (`<script id="qat-sync">`) so the browser starts where the
 * server rendered, and is sent `Cache-Control: private, no-store`: never in a shared cache. The
 * page's HTML is buffered to add it.
 * @example export default withSync(createHandler({ app, template }), r)
 */
export function withSync(handler: (req: Request, ...a: any[]) => Response | Promise<Response>, r: Relay) {
  const als = new AsyncLocalStorage<Set<string>>()
  const G: any = globalThis
  G.__qat_sync = (name: string, cb: (ops: Op[], at: number) => void) => r.mirror(name, cb)
  G.__qat_sync_read = (name: string) => als.getStore()?.add(name)
  // (the documents made before this, as the app's modules were imported)
  for (const [name, cb] of G.__qat_sync_wait?.splice(0) ?? []) cb(...r.mirror(name, cb))
  return async (req: Request, ...a: any[]) => {
    const used = new Set<string>()
    const res = await als.run(used, () => handler(req, ...a))
    if (!res.headers.get('content-type')?.includes('text/html')) return res
    const html = await res.text()
    if (!used.size) return new Response(html, res)
    const seed = JSON.stringify(Object.fromEntries([...used].map((n) => [n, r.snapshot(n)]))).replace(/</g, '\\u003c')
    const headers = new Headers(res.headers)
    headers.set('cache-control', 'private, no-store')
    headers.delete('content-length')
    const tag = `<script type="application/json" id="qat-sync">${seed}</script>`
    return new Response(html.includes('</body>') ? html.replace('</body>', tag + '</body>') : html + tag, { status: res.status, headers })
  }
}
