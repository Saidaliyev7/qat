// SPDX-License-Identifier: MIT
/**
 * `@qatjs/sync-yjs` (Phase 12 B4, D316): rich text for @qatjs/core/sync. @qatjs/core/sync's own CRDT covers lists
 * and maps; for text that several people edit at once, use Yjs. This adapter carries a Yjs
 * document through the same relay — `qatjs dev`, `qatjs preview`, `@qatjs/sync-server` — as operations
 * of a room of its own: each Yjs update is one, its id fresh, its content base64 (the relay never
 * reads it). Updates merge in any order, so a reconnect sends what is pending and takes what it
 * missed, as @qatjs/core/sync does. Texts and maps read as signals.
 * @example const notes = yjs('notes-7'); const body = notes.text('body'); effect(() => console.log(body.value())); body.y.insert(0, 'Hi')
 */
import { type Signal, signal } from '@qatjs/core'
import * as Y from 'yjs'

export interface YjsRoom {
  doc: Y.Doc
  /** 'connecting', 'open', 'offline' (updates queue), 'denied' */
  status: Signal<'connecting' | 'open' | 'offline' | 'denied'>
  /** a shared text: `y` to edit it (insert, delete, format), `value` its text as a signal */
  text(name: string): { y: Y.Text; value: Signal<string> }
  /** a shared map: `y` to edit it, `value` its JSON as a signal */
  map(name: string): { y: Y.Map<unknown>; value: Signal<Record<string, unknown>> }
  close(): void
}

// (in pieces: all of a large update's bytes as the arguments of one call is a RangeError — a
// pasted page of text, an image kept in a map, D375)
const b64 = (u: Uint8Array) => {
  let s = ''
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768))
  return btoa(s)
}
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const REMOTE = Symbol('relay')

/** a Yjs document shared by everyone in `room`, through the app's relay */
export function yjs(room: string, o: { url?: string; doc?: Y.Doc } = {}): YjsRoom {
  const doc = o.doc ?? new Y.Doc()
  const me = Math.random().toString(36).slice(2, 8)
  const status = signal<'connecting' | 'open' | 'offline' | 'denied'>('connecting')
  let n = 0
  let from = 0
  /** the relay's room as this client last knew it: another one, after a restart, may lack the document */
  let epoch = ''
  let out: [string, string][] = []
  let ws: WebSocket | undefined
  let closed = false
  const send = (m: unknown[]) => ws?.readyState == 1 && ws.send(JSON.stringify(m))
  const update = (u: Uint8Array, origin: unknown) => {
    if (origin === REMOTE) return
    const op: [string, string] = [`${++n}.${me}`, b64(u)]
    out.push(op)
    send(['o', [op]])
  }
  doc.on('update', update)
  // (the wait before a reconnect, the room's and not each socket's: every socket began at 500 ms
  // again, so the wait never doubled — 1 s each time, for as long as the relay was away, D370)
  let delay = 500
  const open = () => {
    // (a room closed while its reconnect waited opened again, D367)
    if (closed) return
    const url = new URL(o.url ?? '/__qat/sync', location.href)
    url.protocol = url.protocol.replace('http', 'ws')
    url.searchParams.set('room', room)
    ws = new WebSocket(url)
    ws.onopen = () => ((delay = 500), send(['j', 1, from, out, me, epoch]))
    ws.onmessage = (m) => {
      // (a socket that is closing still delivers what was on its way: a closed room said 'open',
      // and took what came into a document it had let go of, D370)
      if (closed) return
      const [t, ops, at, ep, whole] = JSON.parse(m.data)
      if (t == 'w') {
        status.set('open')
        // (a relay that is not the one this client knew — it restarted, maybe without the room —
        // is given the document again, as one update; its epoch is this client's once it says it
        // has it, 's'. The join carried no epoch, and what the old relay had confirmed was this
        // client's alone: one who joined later did not get it, D375)
        whole && epoch ? send(['o', [[`${++n}.${me}`, b64(Y.encodeStateAsUpdate(doc))]], 1]) : (epoch = ep)
      }
      if (t == 's') epoch = ops
      if (t != 'o') return
      Y.transact(doc, () => ops.forEach((op: [string, string]) => Y.applyUpdate(doc, bytes(op[1]), REMOTE)), REMOTE)
      from = at
      const got = new Set(ops.map((op: [string, string]) => op[0]))
      out = out.filter((op) => !got.has(op[0]))
    }
    ws.onclose = (e) => {
      if (closed) return
      if (e.code > 4e3) return status.set('denied')
      status.set('offline')
      setTimeout(open, (delay = Math.min(delay * 2, 1e4)) * (0.5 + Math.random() / 2))
    }
  }
  if (globalThis.WebSocket && globalThis.location) open()
  const off: (() => void)[] = []
  const watch = <T>(y: Y.AbstractType<any>, read: () => T) => {
    const value = signal(read())
    const f = () => value.set(read())
    y.observeDeep(f)
    // (let go at close, as the update handler is, D368)
    off.push(() => y.unobserveDeep(f))
    return value
  }
  return {
    doc,
    status,
    text: (name) => {
      const y = doc.getText(name)
      return { y, value: watch(y, () => y.toString()) }
    },
    map: (name) => {
      const y = doc.getMap(name)
      return { y, value: watch(y, () => y.toJSON()) }
    },
    // (a document passed in kept the closed room's handler, and its queue grew with every edit, D367)
    close: () => ((closed = true), doc.off('update', update), off.forEach((f) => f()), ws?.close()),
  }
}
