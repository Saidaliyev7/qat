// SPDX-License-Identifier: MIT
/**
 * `qat/sync` (Phase 12 B1, D312): shared state that merges. `shared(initial, { room })` is a deep
 * store, read and written as `state([])` is, whose every write is an operation the app's own relay
 * (`qat dev`, `@qat/sync-server`) passes to everyone in the room. Offline, writes queue; on
 * reconnect they merge.
 *
 * The CRDT is Qat's own (Yjs is 29 kB gzip; Loro and Automerge ship 1.1–1.2 MB of WASM: D312):
 *   - an object is a map of last-writer-wins registers: concurrent writes to one key, the later
 *     Lamport clock wins (ties: the higher client id); `delete` is a write of nothing. Its keys'
 *     order is the order they arrived in, which may differ between clients: order is an array's;
 *   - an array is an RGA sequence: an insert goes after the element it was made after, concurrent
 *     inserts there newest first; a removal is a tombstone (an insert after it still has its place);
 *     `a[i] = v` is a register on the element (a removal wins over it);
 *   - a value written is copied in: objects and arrays in it become nodes of their own, their ids
 *     derived from the operation's, so every replica builds the same tree;
 *   - `sort`, `reverse`, `fill` and `copyWithin` write each element that moved.
 * Operations are idempotent and applied in any order (one whose node or element has not arrived
 * waits for it), so replicas that saw the same operations hold the same document.
 * @example const todos = shared([], { room: 'todos' }); todos.push({ text: 'Milk', done: false })
 */
// (built apart: it shares no code with the core's split and must not move its bytes)
import { type Signal, batch, signal } from 'qat'
import { deep, raw } from 'qat/deep'

/** an operation: [id, kind, node, a, b] — 0 set a key (a, value b), 1 insert after element a (b), 2 remove element a, 3 put element a (b) */
export type Op = [string, 0 | 1 | 2 | 3, string, unknown?, unknown?]
/** an element: its id (and insertion clock), its value's clock, its value, removed */
type Elem = { i: string; c: string; t: string; v: unknown; d?: 1 }
type Node = { r: any; l?: Elem[]; t?: Map<string, string> }

export interface SharedOptions {
  /** the room: everyone who opens it shares one document */
  room: string
  /** the document's version (default 1): a client of an older one is `outdated` and does not merge */
  version?: number
  /** a step for each version: run, as ordinary writes, by the first client of that version to join */
  migrate?: Record<number, (doc: any) => void>
  /** the relay (default: this origin's `/__qat/sync`, which `qat dev` serves) */
  url?: string
  /** keep the document and the writes not yet sent in localStorage (or a Storage-shaped adapter): a reload offline keeps them */
  persist?: 'local' | { getItem(key: string): string | null; setItem(key: string, value: string): void }
  /** the connection to the relay (default: a WebSocket to `url`) — `@qat/vault/sync` seals each operation in it */
  socket?: (url: URL) => WebSocket
}

/** where a room stands, and who else is in it (`room(doc)`) */
export interface Room {
  /** 'connecting', 'open', 'offline' (writes queue), 'outdated' (a newer version joined), 'denied' (onJoin refused, or the room is full) */
  status: Signal<'connecting' | 'open' | 'offline' | 'outdated' | 'denied'>
  /** the writes not yet confirmed by the relay */
  pending: Signal<number>
  /** the others' presence (opt-in: `present()`), by client */
  others: Signal<Record<string, unknown>>
  /** my presence, sent to the others (a cursor, a name); null leaves */
  present(state: unknown): void
  /** this client's id in the room */
  me: string
}

/** reserved (D312): a field typed `Secret<T>` will stay on its client; not in v1 */
export type Secret<T> = T & { readonly __secret?: never }

const G: any = globalThis
const num = (c: string) => parseInt(c)
/** which of two clocks is later (`n.client`): > 0 when `a` is */
const later = (a: string, b: string) => num(a) - num(b) || (a > b ? 1 : a < b ? -1 : 0)
const plain = (v: any) => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
const rooms = new WeakMap<object, Room>()

/** a replica of one document */
function replica(init: unknown) {
  const nodes = new Map<string, Node>()
  const ids = new WeakMap<object, string>()
  const seen = new Set<string>()
  const log: Op[] = []
  let wait: Op[] = []
  let clock = 0
  /** a value copied in: its objects and arrays nodes, their ids derived from `id` */
  const make = (v: any, id: string): any => {
    if (!v || typeof v != 'object') return v
    const r: any = Array.isArray(v) ? [] : {}
    const n: Node = { r }
    if (Array.isArray(v)) n.l = v.map((x, k) => ({ i: id + ':' + k, c: id, t: id, v: (r[k] = make(x, id + ':' + k)) }))
    else for (const k in (n.t = new Map()), v) n.t.set(k, id), (r[k] = make(v[k], id + '/' + k))
    nodes.set(id, n)
    ids.set(r, id)
    return r
  }
  /** the visible index of element `x` */
  const at = (l: Elem[], x: number) => l.slice(0, x).filter((e) => !e.d).length
  const apply = (o: Op): boolean => {
    const [id, k, nid, a, b] = o
    if (seen.has(id)) return true
    const n = nodes.get(nid)
    const l = n?.l
    let x = l ? (k == 1 && !a ? -1 : l.findIndex((e) => e.i == a)) : 0
    if (!n || x < (k == 1 && !a ? -1 : 0)) return false
    clock = Math.max(clock, num(id))
    const p = deep(n.r)
    if (!k) {
      const was = n.t!.get(a as string)
      if (!was || later(id, was) > 0) n.t!.set(a as string, id), b === undefined ? delete p[a as string] : (p[a as string] = make(b, id))
    } else if (k == 1) {
      // (RGA: after its element, past the inserts there that are newer than it)
      for (x++; x < l!.length && later(l![x].c, id) > 0; ) x++
      const e: Elem = { i: id, c: id, t: id, v: make(b, id) }
      l!.splice(x, 0, e)
      p.splice(at(l!, x), 0, e.v)
    } else {
      const e = l![x]
      if (k == 2) e.d || (p.splice(at(l!, x), 1), (e.d = 1))
      else if (later(id, e.t) > 0) (e.t = id), (e.v = make(b, id)), e.d || (p[at(l!, x)] = e.v)
    }
    seen.add(id)
    log.push(o)
    return true
  }
  /** apply what arrived (each waits until its node or element has) */
  const recv = (ops: Op[]) =>
    batch(() => {
      wait.push(...ops)
      for (let more = 1; more; ) {
        more = 0
        wait = wait.filter((o) => !apply(o) || !(more = 1))
      }
    })
  return { root: make(init, '0.'), nodes, ids, log, seen, recv, tick: () => ++clock, at }
}

/**
 * A document shared by everyone in `room`, through the app's relay: read and write it as a deep
 * `state`. On the server it renders the relay's last snapshot (seeded into the page); a static
 * route cannot use it (QX-SYNC-STATIC).
 * @example const board = shared({ title: '', cards: [] }, { room: 'board-7', version: 2, migrate: { 2: (d) => (d.cards ??= []) } })
 */
export function shared<T extends object>(initial: T, o: SharedOptions): T {
  const d = replica(initial)
  const me = Math.random().toString(36).slice(2, 8)
  const version = o.version ?? 1
  const status = signal<Room['status'] extends Signal<infer S> ? S : never>('connecting')
  const others = signal<Record<string, unknown>>({})
  const pending = signal(0)
  const key = 'qat:sync:' + o.room
  let out: Op[] = []
  let from = 0
  let mine: unknown = null
  let ws: WebSocket | undefined
  const send = (m: unknown[]) => ws?.readyState == 1 && ws.send(JSON.stringify(m))
  const keep = o.persist == 'local' ? G.localStorage : o.persist
  const save = () => {
    pending.set(out.length)
    keep?.setItem(key, JSON.stringify([d.log, from, out]))
  }
  const local = (k: Op[1], nid: string, a?: unknown, b?: unknown): string => {
    // (a removal has no value: JSON would make `undefined` a null)
    const op = [d.tick() + '.' + me, k, nid, a] as Op
    if (b !== undefined) op.push(plain(b))
    d.recv([op])
    out.push(op)
    send(['o', [op]])
    save()
    return op[0]
  }
  // ---- the view: reads through `deep` (tracked), writes as operations
  const views = new WeakMap<object, any>()
  const visible = (r: any) => d.nodes.get(d.ids.get(r)!)!.l!.filter((e) => !e.d)
  const splice = (r: any, start: number, count?: number, ...items: unknown[]) => {
    const nid = d.ids.get(r)!
    const vs = visible(r)
    const len = vs.length
    start = start < 0 ? Math.max(len + start, 0) : Math.min(start, len)
    count = count === undefined ? len - start : Math.min(Math.max(count, 0), len - start)
    const gone = vs.slice(start, start + count)
    batch(() => {
      for (const e of gone) local(2, nid, e.i)
      let after = start ? vs[start - 1].i : ''
      for (const it of items) after = local(1, nid, after, it)
    })
    return gone.map((e) => view(e.v))
  }
  const arrays: Record<string, (r: any, ...a: any[]) => unknown> = {
    splice,
    push: (r, ...it) => (splice(r, visible(r).length, 0, ...it), visible(r).length),
    unshift: (r, ...it) => (splice(r, 0, 0, ...it), visible(r).length),
    pop: (r) => splice(r, -1, 1)[0],
    shift: (r) => splice(r, 0, 1)[0],
  }
  for (const m of ['sort', 'reverse', 'fill', 'copyWithin'])
    arrays[m] = (r, ...a) => {
      const vs = visible(r)
      const now = (Array.prototype as any)[m].apply(vs.map((e) => e.v), a)
      batch(() => vs.forEach((e, i) => now[i] !== e.v && local(3, d.ids.get(r)!, e.i, now[i])))
      return view(r)
    }
  const view = (v: any): any => {
    if (!v || typeof v != 'object' || !d.ids.has((v = raw(v)))) return v
    let x = views.get(v)
    if (!x)
      views.set(
        v,
        (x = new Proxy(v, {
          get: (r, k) => (G.__qat_sync_read?.(o.room), Array.isArray(r) && Object.hasOwn(arrays, k) ? (...a: unknown[]) => arrays[k as string](r, ...a) : view(deep(r)[k])),
          set(r, k: string, v) {
            if (!Array.isArray(r)) return local(0, d.ids.get(r)!, k, v), true
            const vs = visible(r)
            const i = +k
            k == 'length' ? splice(r, v) : i < vs.length ? local(3, d.ids.get(r)!, vs[i].i, v) : splice(r, vs.length, 0, v)
            return true
          },
          deleteProperty: (r, k: string) => (Array.isArray(r) ? splice(r, +k, 1) : local(0, d.ids.get(r)!, k), true),
          has: (r, k) => k in deep(r),
          ownKeys: (r) => Reflect.ownKeys(deep(r)),
        })),
      )
    // (qat/scenario: a shared document's fields merge, they do not conflict)
    ;(G.__qat_shared ??= new WeakSet()).add(x)
    return x
  }
  const doc = view(d.root)
  const handle: Room = {
    status,
    pending,
    others,
    me,
    present: (state) => send(['p', (mine = state)]),
  }
  rooms.set(doc, handle)
  // (the devtools Sync panel's view: each room, its version and its log)
  ;(G.__qat_rooms ??= {})[o.room] = [handle, d.log, version]
  // ---- what the page starts from: the server's seed, else what this browser kept
  // (on the server, a module's shared() may run before withSync is set up: it waits for it)
  const mirror = (ops: Op[], at: number) => (d.recv(ops), (from = at))
  const seed = G.__qat_sync?.(o.room, mirror)
  G.__qat_sync || (G.__qat_sync_wait ??= []).push([o.room, mirror])
  const kept = seed ?? (G.document?.getElementById('qat-sync') && JSON.parse(G.document.getElementById('qat-sync').textContent)[o.room])
  if (kept) d.recv(kept[0]), (from = kept[1])
  else if (keep?.getItem(key)) {
    const [log, at, queued] = JSON.parse(keep.getItem(key))
    d.recv(log)
    from = at
    out = queued
  }
  // ---- the relay: reconnect with backoff; what is pending goes again
  if (!seed && G.WebSocket && G.location) {
    let delay = 500
    const open = () => {
      const url = new URL(o.url ?? '/__qat/sync', location.href)
      url.protocol = url.protocol.replace('http', 'ws')
      url.searchParams.set('room', o.room)
      ws = o.socket ? o.socket(url) : new WebSocket(url)
      ws.onopen = () => ((delay = 500), send(['j', version, from, out, me]), mine != null && send(['p', mine]))
      ws.onmessage = (m) => {
        const [t, x, y] = JSON.parse(m.data)
        if (t == 'w') {
          status.set('open')
          // (a newer version than the room's: its steps, as writes)
          for (let v = x + 1; v <= version; v++) o.migrate?.[v]?.(doc)
        } else if (t == 'o') {
          d.recv(x)
          from = y
          const got = new Set((x as Op[]).map((op) => op[0]))
          out = out.filter((op) => !got.has(op[0]))
          save()
        } else if (t == 'p') {
          const all = { ...others() }
          y == null ? delete all[x] : (all[x] = y)
          others.set(all)
        }
      }
      ws.onclose = (e) => {
        others.set({})
        // (4009: a newer version holds the room; 4003, 4013: onJoin refused, the room is full)
        if (e.code > 4e3) return status.set(e.code == 4009 ? 'outdated' : 'denied')
        status.set('offline')
        setTimeout(open, (delay = Math.min(delay * 2, 1e4)) * (0.5 + Math.random() / 2))
      }
    }
    open()
  }
  return doc
}

/**
 * A shared document's room: its status, its pending writes, presence.
 * @example const r = room(todos); r.present({ name: 'Ann' }); effect(() => console.log(r.status(), Object.keys(r.others())))
 */
export const room = (doc: object): Room => rooms.get(doc)!

/** @internal the replica, for tests and the relay's merge (the same CRDT) */
export { replica }
