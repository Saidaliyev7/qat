// SPDX-License-Identifier: MIT
/**
 * `@qatjs/server/live` (Phase 12 B2, D313): the server side of live loads (`@qatjs/core/live`). A hub keeps
 * each page's session — one Server-Sent Events stream (or WebSocket) per page — and the keys its
 * live loads subscribe to. A key names what the server pushes: `['stock', '5']` is resolved by
 * `resolve.stock(['5'], request)`, with the session's own request (its cookies: the auth is the
 * request's). When something changes, `hub.changed('stock', '5')` (or an adapter) resolves the keys
 * it covers again, per session, and pushes those whose value differs — at most once per `every` ms
 * (50) per session, together. A session has at most `cap` keys (50).
 *
 *   // server/live.js — qatjs dev and qatjs preview serve it at /__qat/live
 *   import { live, sqlite } from '@qatjs/server/live'
 *   const hub = live({ resolve: { stock: ([id]) => db.prepare('select n from stock where id = ?').get(id).n } })
 *   sqlite(hub, db)
 *   export default hub
 *
 * Its endpoint, `/__qat/live`: `GET` with `Accept: text/event-stream` opens a session (its first
 * event names it: `{"s": id}`, then `[[key, value], …]`); `POST ?s=<id>` with the keys (JSON) sets
 * what it subscribes to; `GET ?k=<key>` reads a key once (a live load's first read, and the server
 * render's, through `withLive`). Standard Request and Response only: Node, workerd, any edge.
 */
// (built apart: a server entry of its own; @qatjs/server's bytes do not move)
import { AsyncLocalStorage } from 'node:async_hooks'

type Resolver = (args: unknown[], req: Request) => unknown
export interface LiveOptions {
  /** each key's first part → its value now, for this request */
  resolve: Record<string, Resolver>
  /** the keys a session may hold (default 50): more are left out */
  cap?: number
  /** the coalescing window, ms (default 50): changes within it are pushed together */
  every?: number
}
type Session = { req: Request; keys: Set<string>; last: Map<string, string>; dirty: Set<string>; push(data: string): void; timer?: ReturnType<typeof setTimeout>; retry?: number }

const PATH = '/__qat/live'
const parse = (k: string): unknown[] | null => {
  try {
    const v = JSON.parse(k)
    return Array.isArray(v) && typeof v[0] == 'string' ? v : null
  } catch {
    return null
  }
}

/** a hub: sessions, their keys, and what is pushed when something changes */
export function live(o: LiveOptions) {
  const cap = o.cap ?? 50
  const every = o.every ?? 50
  const sessions = new Map<string, Session>()
  /** the streams' sessions, by id (a POST names one) */
  const open = new Map<string, ReturnType<typeof session>>()
  /** a key's value for a request (undefined: no resolver for it) */
  const value = async (key: string, req: Request) => {
    const k = parse(key)
    const fn = k && Object.hasOwn(o.resolve, k[0] as string) ? o.resolve[k[0] as string] : null
    return fn ? fn(k!.slice(1), req) : undefined
  }
  /**
   * resolve a session's dirty keys and push what differs, once the window is over. A key whose
   * resolve throws — its database locked by another writer, a service down — stays dirty and is
   * resolved again after 100 ms, doubling to 1 s, until it resolves: no change is lost, only
   * delayed; its error is logged once per streak (14 D)
   *
   * One at a time per session: the timer's place is held until its keys are resolved, and a change
   * that comes meanwhile waits for the next one. (It was given up first: a change during a resolve
   * that took longer than the window began a second, and the one that ended last pushed last — the
   * older value, which the page then kept until the next change, D364.)
   */
  const flush = (s: Session, ms = every) =>
    (s.timer ??= setTimeout(async () => {
      const keys = [...s.dirty]
      s.dirty.clear()
      const out: [string, unknown][] = []
      const failed: string[] = []
      try {
        for (const k of keys) {
          if (!s.keys.has(k)) continue
          try {
            const v = await value(k, s.req)
            // (the key again, after the wait: a session that closed while it was resolved was
            // pushed the value, and a key dropped meanwhile was pushed and its value kept as the
            // last one — asked for again at that value, it was not pushed, D370)
            if (!s.keys.has(k)) continue
            const text = JSON.stringify(v ?? null)
            if (s.last.get(k) !== text) s.last.set(k, text), out.push([k, v ?? null])
          } catch (e) {
            if (!s.retry) console.error(`qat live: ${k}:`, e)
            failed.push(k)
          }
        }
        if (out.length) s.push(JSON.stringify(out))
      } finally {
        s.timer = undefined
      }
      if (failed.length) {
        for (const k of failed) s.dirty.add(k)
        s.retry = Math.min((s.retry ?? 50) * 2, 1000)
        flush(s, s.retry)
      } else s.retry = undefined
      // (what changed while these resolved; with a retry waiting, it goes with the retry)
      if (s.dirty.size) flush(s)
    }, ms))
  const session = (req: Request, push: (data: string) => void) => {
    const id = crypto.randomUUID()
    const s: Session = { req, keys: new Set(), last: new Map(), dirty: new Set(), push }
    sessions.set(id, s)
    push(JSON.stringify({ s: id }))
    return {
      id,
      /** what the page subscribes to now: each new key is pushed its current value */
      keys(list: unknown) {
        const want = new Set((Array.isArray(list) ? list : []).filter((k) => typeof k == 'string' && parse(k)).slice(0, cap) as string[])
        for (const k of s.keys) if (!want.has(k)) s.keys.delete(k), s.last.delete(k)
        for (const k of want) if (!s.keys.has(k)) s.keys.add(k), s.dirty.add(k)
        if (s.dirty.size) flush(s)
      },
      close() {
        clearTimeout(s.timer)
        // (no key left: a resolve that is running, or failing and retried, finds nothing to do)
        s.keys.clear()
        sessions.delete(id)
      },
    }
  }
  const hub = {
    /**
     * Something changed: every subscribed key that starts with these parts (all keys, with none) is
     * resolved again in each session, and pushed if its value differs.
     * @example hub.changed('stock', '5'); hub.changed('orders'); hub.changed()
     */
    changed(...parts: unknown[]) {
      const prefix = JSON.stringify(parts).slice(0, -1)
      for (const s of sessions.values()) {
        for (const k of s.keys) if (!parts.length || k == prefix + ']' || k.startsWith(prefix + ',')) s.dirty.add(k)
        if (s.dirty.size) flush(s)
      }
    },
    /** the sessions open now */
    get sessions() {
      return sessions.size
    },
    /** a session over another transport (a WebSocket: `@qatjs/sync-server`'s `attach(…, { live })`) */
    connect: session,
    /** the endpoint: a Response for `/__qat/live`, else null */
    async handle(req: Request): Promise<Response | null> {
      const url = new URL(req.url)
      if (url.pathname != PATH) return null
      const k = url.searchParams.get('k')
      if (req.method == 'GET' && k) {
        const v = await value(k, req)
        return v === undefined ? new Response('no such key', { status: 404 }) : Response.json(v, { headers: { 'cache-control': 'private, no-store' } })
      }
      if (req.method == 'POST') {
        const ses = open.get(url.searchParams.get('s') ?? '')
        if (!ses) return new Response('no such session', { status: 404 })
        ses.keys(await req.json().catch(() => []))
        return new Response(null, { status: 204 })
      }
      if (req.method != 'GET') return new Response(null, { status: 405 })
      const enc = new TextEncoder()
      let ping: ReturnType<typeof setInterval>
      let ses: ReturnType<typeof session>
      let done = false
      /** the page went: its session ends, and nothing is written to the closed stream (a write would throw in a timer) */
      const end = () => {
        if (done) return
        done = true
        clearInterval(ping)
        ses.close()
        open.delete(ses.id)
      }
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          const write = (text: string) => {
            if (done) return
            try {
              c.enqueue(enc.encode(text))
            } catch {
              end()
            }
          }
          ses = session(req, (data) => write(`data: ${data}\n\n`))
          open.set(ses.id, ses)
          // (a comment now and then: proxies keep the stream open)
          ping = setInterval(() => write(': ping\n\n'), 25e3)
          // (a timer that keeps no process alive: a server that is closing closes)
          ;(ping as any).unref?.()
          req.signal?.addEventListener('abort', () => {
            end()
            try {
              c.close()
            } catch {}
          })
        },
        cancel: end,
      })
      return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } })
    },
  }
  return hub
}
export type Hub = ReturnType<typeof live>

/** poll and diff: every `every` ms (1000), every key is resolved again and pushed if it changed */
export const poll = (hub: Hub, { every = 1000 } = {}) => {
  const t: any = setInterval(() => hub.changed(), every)
  t.unref?.()
  return () => clearInterval(t)
}

/** a Postgres client, as `pg`'s `Client` is (no driver is bundled) */
export interface PgListener {
  query(text: string): Promise<unknown>
  on(event: 'notification', fn: (m: { channel: string; payload?: string }) => void): unknown
}
/**
 * Postgres LISTEN/NOTIFY: `NOTIFY qat_live, '["stock","5"]'` (a key's parts as JSON; none: every
 * key) is `hub.changed('stock', '5')`.
 */
export async function postgres(hub: Hub, client: PgListener, { channel = 'qat_live' } = {}) {
  if (!/^\w+$/.test(channel)) throw new Error(`qat live: the channel must be a plain name (${channel})`)
  client.on('notification', (m) => {
    if (m.channel != channel) return
    let parts: unknown = []
    try {
      parts = m.payload ? JSON.parse(m.payload) : []
    } catch {
      parts = [m.payload]
    }
    hub.changed(...(Array.isArray(parts) ? parts : [parts]))
  })
  await client.query(`LISTEN ${channel}`)
}

/** an SQLite connection, as node:sqlite's `DatabaseSync` (or better-sqlite3's) is */
export interface SqliteDb {
  prepare(sql: string): { get(): unknown }
}
/**
 * SQLite: a write by another connection or process moves `PRAGMA data_version`; checked every
 * `every` ms (200), a move resolves every key again (pushed when it changed). A write through this
 * same connection does not move it: call `hub.changed()` after it.
 */
export const sqlite = (hub: Hub, db: SqliteDb, { every = 200 } = {}) => {
  const version = () => (db.prepare('PRAGMA data_version').get() as { data_version: number }).data_version
  let seen = version()
  const t: any = setInterval(() => {
    // (another connection mid-write: `database is locked` — read again at the next tick, never a
    // crash of the server, 14 D)
    let now
    try {
      now = version()
    } catch {
      return
    }
    if (now !== seen) (seen = now), hub.changed()
  }, every)
  t.unref?.()
  return () => clearInterval(t)
}

/**
 * A server's handler with the hub at `/__qat/live`; and on the server, a load's
 * `fetch('/__qat/live?k=…')` answered in process with the page request's auth — the server render
 * shows the value, and the page then subscribes to it.
 * @example export default withLive(createHandler({ app, template }), hub)
 */
export function withLive<H extends (req: Request, ...a: any[]) => Response | Promise<Response>>(handler: H, hub: Hub) {
  const als = new AsyncLocalStorage<Request>()
  const G: any = globalThis
  const f = G.fetch
  G.fetch = (input: any, init?: RequestInit) => {
    const req = als.getStore()
    if (req && typeof input == 'string' && input.startsWith(PATH + '?')) return hub.handle(new Request(new URL(input, req.url), { headers: req.headers })).then((r) => r ?? new Response(null, { status: 404 }))
    return f(input, init)
  }
  return async (req: Request, ...a: any[]) => (await hub.handle(req)) ?? als.run(req, () => handler(req, ...a))
}
