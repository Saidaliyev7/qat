// SPDX-License-Identifier: MIT
/**
 * `@qatjs/vault/sync` (Phase 13.2, D319): a vault store shared by the user's devices —
 * `store({ persist: 'vault', sync: true })` compiles to `syncStore`. Its state is a `@qatjs/core/sync`
 * document (the same CRDT: lists and maps merge), and every operation is sealed (AES-256-GCM, the
 * store's sync key from the vault's root) before it leaves the device: the relay (`qatjs dev`,
 * `@qatjs/sync-server`) keeps and passes ciphertext it cannot open, and the merge runs on each device,
 * on the operations it opened. Offline, writes queue — sealed, in IndexedDB — and merge on reconnect.
 *
 * Locked, the store holds its initial state, and the connection is closed. What the relay still
 * sees: the room's name (`vault:` and the store's name), how many operations, their sizes and times.
 * @example export const notes = store({ name: 'notes', state: { items: [] }, persist: 'vault', sync: true })
 */
import { SIG, batch, computed, report, signal } from '@qatjs/core'
import { type Op, shared } from '@qatjs/core/sync'
import type { Store, StoreDef } from '@qatjs/store'
import { b64, bytes, derive, join, local, open, seal, vaultStore } from '@qatjs/vault'

const te = (s: string) => new TextEncoder().encode(s)
const de = (b: Uint8Array) => new TextDecoder().decode(b)

/**
 * A connection that seals what it sends and opens what it receives: an operation goes as
 * `[nonce, ciphertext]` (the relay keeps it by that id), presence as ciphertext. What does not open
 * under the key — another vault's, or changed on the way — is dropped.
 */
export function sealed(key: CryptoKey, room: string, live: () => boolean = () => true): ((url: URL) => WebSocket) & { end(): void } {
  const open_ = new Set<WebSocket>()
  const sent = new Map<string, Op>()
  const one = async (op: Op): Promise<Op> => {
    let s = sent.get(op[0])
    if (!s) {
      const box = await seal(key, te(JSON.stringify(op)), room)
      sent.set(op[0], (s = [b64(box.subarray(0, 12)), b64(box)] as unknown as Op))
    }
    return s
  }
  const ops = (l: Op[]) => Promise.all(l.map(one))
  const opened = async (l: Op[]) => (await Promise.all(l.map((x) => open(key, bytes(x[1] as unknown as string), room).then((b) => JSON.parse(de(b)), () => null)))).filter(Boolean)
  const p = async (v: unknown) => (v == null ? v : b64(await seal(key, te(JSON.stringify(v)), room + ':p')))
  const unp = async (v: any) => (v == null ? v : JSON.parse(de(await open(key, bytes(v), room + ':p'))))
  const make = (url: URL) => {
    const ws = new WebSocket(url)
    open_.add(ws)
    let q: Promise<unknown> = Promise.resolve()
    let r: Promise<unknown> = Promise.resolve()
    const me: any = {
      readyState: 0,
      send: (data: string) =>
        (q = q.then(async () => {
          const m = JSON.parse(data)
          if (m[0] == 'j') m[3] = await ops(m[3])
          else if (m[0] == 'o') m[1] = await ops(m[1])
          else if (m[0] == 'p') m[1] = await p(m[1])
          if (live() && ws.readyState == 1) ws.send(JSON.stringify(m))
          // (one that cannot be sealed is reported; the queue goes on — it stopped for good)
        }).catch(report)),
      close: () => ws.close(),
    }
    ws.onopen = () => (live() ? ((me.readyState = 1), me.onopen?.()) : ws.close())
    // (locked: a code past 4000 ends the reconnects)
    ws.onclose = (e) => (open_.delete(ws), (me.readyState = 3), me.onclose?.(live() ? e : { code: 4001 }))
    ws.onmessage = (e) =>
      (r = r.then(async () => {
        const m = JSON.parse(e.data)
        if (m[0] == 'o') m[1] = await opened(m[1])
        else if (m[0] == 'p') m[2] = await unp(m[2]).catch(() => null)
        if (live()) me.onmessage?.({ data: JSON.stringify(m) })
        // (a frame that is not one — the relay's, or changed on the way — is dropped, as an
        // operation that does not open is: the frames after it were never read)
      }).catch(() => {}))
    return me
  }
  // (locked: every connection closes, and with live() false, none reconnects)
  return Object.assign(make, { end: () => open_.forEach((ws) => ws.close()) })
}

/**
 * `store(def)` as a vault document shared by the user's devices — what `store({ persist: 'vault',
 * sync: true })` compiles to. Its fields read and write the document (`notes.items.push(…)` is an
 * operation); locked, they hold the initial state, and writes to it are not kept.
 */
export function syncStore<S extends object, D = object, A = object>(def: StoreDef<S, D, A>): Store<S, D, A> {
  // (the module's other stores: the compiler routed its `store` import here)
  if (!(def as any).sync) return vaultStore(def)
  const name = def.name ?? 'store'
  const room = 'vault:' + name
  const names = Object.keys(def.state)
  ;(def as any).redact = names
  const doc = signal<any>(null)
  const fresh = () => JSON.parse(JSON.stringify(def.state))
  const blank = signal<any>(fresh())
  const s: any = () => view
  const view: any = {}
  const field = (k: string, f: any, set?: (v: unknown) => void) => {
    Object.defineProperty(s, k, { value: f, enumerable: true })
    Object.defineProperty(view, k, { get: f, set, enumerable: true })
  }
  for (const k of names) {
    const f: any = () => (doc() ?? blank())[k]
    f.set = (v: unknown) => (doc() ?? blank())[k] = v
    f.update = (fn: (v: any) => unknown) => f.set(fn(f()))
    field(k, f, f.set)
  }
  for (const k in def.derived) field(k, computed(() => (def.derived as any)[k](view)))
  for (const k in def.actions) s[k] = view[k] = (...a: unknown[]) => batch(() => (def.actions as any)[k](view, ...a))
  s[SIG] = true
  let gen = 0
  let end = () => {}
  // (each unlock is a new replica and connection; a lock ends the old one's)
  join(async (root) => {
    const mine = ++gen
    end()
    doc.set(null)
    blank.set(fresh())
    if (!root) return
    const key = await derive(root, 'sync:' + name, ['encrypt', 'decrypt'])
    const id = 'log:' + name
    // (the replica's log and its queue, sealed in IndexedDB: a reload offline keeps the writes)
    const box = await local.get(id)
    let kept: string | null = box ? de(await open(key, bytes(box), id)) : null
    let w: Promise<unknown> = Promise.resolve()
    const persist = {
      getItem: () => kept,
      setItem: (_: string, v: string) => {
        kept = v
        // (a save that fails is reported, and the next one is made: vaultStore's push)
        w = w.then(async () => mine == gen && local.put(id, b64(await seal(key, te(v), id)))).catch(report)
      },
    }
    const socket = sealed(key, room, () => mine == gen)
    end = socket.end
    if (mine == gen) doc.set(shared(fresh(), { room, persist, socket }))
  })
  return s
}
syncStore.scoped = syncStore
