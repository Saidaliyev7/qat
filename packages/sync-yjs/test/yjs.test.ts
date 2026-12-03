// @vitest-environment happy-dom
// @qatjs/sync-yjs (Phase 12 B4, D316): two people editing one text through @qatjs/sync-server's relay,
// in process (a WebSocket stand-in, a message a task later): concurrent inserts merge into one text;
// edits made offline queue and merge on reconnect; the text is a signal. The relay keeps each update
// by its id and never reads it.
import { describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { effect, root } from '@qatjs/core'
import { relay } from '../../sync-server/src/index'
import { yjs } from '../src/index'

const R = relay()
let online = true
const sockets = new Set<any>()
;(globalThis as any).WebSocket = class {
  readyState = 0
  onopen?: () => void
  onmessage?: (m: { data: string }) => void
  onclose?: (e: { code: number }) => void
  conn: any
  constructor(url: string | URL) {
    const name = new URL(url).searchParams.get('room')!
    sockets.add(this)
    setTimeout(() => {
      if (!online) return this.drop()
      this.readyState = 1
      this.conn = R.join(name, { send: (d) => setTimeout(() => this.readyState == 1 && this.onmessage?.({ data: d })), close: () => this.drop() })
      this.onopen?.()
    })
  }
  send(d: string) {
    setTimeout(() => this.conn?.message(d))
  }
  close() {
    this.drop()
  }
  drop() {
    if (this.readyState == 3) return
    this.readyState = 3
    this.conn?.close()
    sockets.delete(this)
    setTimeout(() => this.onclose?.({ code: 1006 }))
  }
}
const settle = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r))
}

describe('@qatjs/sync-yjs', () => {
  it('two editors, one text: concurrent edits merge; the text is a signal', async () => {
    const a = yjs('doc')
    const b = yjs('doc')
    await settle()
    expect([a.status(), b.status()]).toEqual(['open', 'open'])
    const ta = a.text('body')
    const tb = b.text('body')
    const seen: string[] = []
    const stop = root((d) => (effect(() => void seen.push(tb.value())), d))
    ta.y.insert(0, 'Hello')
    await settle()
    expect(tb.value()).toBe('Hello')
    // (at once, at both ends)
    ta.y.insert(5, ' world')
    tb.y.insert(0, '> ')
    await settle()
    expect(ta.value()).toBe(tb.value())
    expect(ta.value()).toBe('> Hello world')
    expect(seen.at(-1)).toBe('> Hello world')
    stop()
    a.close()
    b.close()
  })

  it('offline: edits queue; on reconnect they merge with what the other wrote', async () => {
    const a = yjs('notes')
    const b = yjs('notes')
    await settle()
    a.text('t').y.insert(0, 'abc')
    await settle()
    online = false
    for (const s of [...sockets]) s.drop()
    await settle()
    expect(a.status()).toBe('offline')
    a.text('t').y.insert(3, ' from a')
    online = true
    b.text('t').y.insert(0, 'b: ')
    await new Promise((r) => setTimeout(r, 1500))
    await settle()
    expect([a.status(), a.text('t').value()]).toEqual(['open', b.text('t').value()])
    expect(a.text('t').value()).toBe('b: abc from a')
    a.close()
    b.close()
  })

  it('closed while its reconnect waits, a room does not open again (D367)', async () => {
    vi.useFakeTimers()
    try {
      const a = yjs('gone')
      await vi.advanceTimersByTimeAsync(50)
      expect(a.status()).toBe('open')
      for (const s of [...sockets]) s.drop()
      await vi.advanceTimersByTimeAsync(1)
      expect([a.status(), sockets.size]).toEqual(['offline', 0])
      a.close()
      await vi.advanceTimersByTimeAsync(20_000)
      expect(sockets.size).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('closed, a room no longer hears the document it was given (D367)', async () => {
    const doc = new Y.Doc()
    const a = yjs('given', { doc })
    await settle()
    const coded = vi.spyOn(globalThis, 'btoa')
    try {
      doc.getText('t').insert(0, 'a')
      expect(coded).toHaveBeenCalledTimes(1)
      a.close()
      doc.getText('t').insert(1, 'b')
      expect(coded).toHaveBeenCalledTimes(1)
    } finally {
      coded.mockRestore()
    }
    await settle()
  })

  it('closed, a room lets go of what it watched in the document it was given (D368)', async () => {
    const doc = new Y.Doc()
    const a = yjs('watched', { doc })
    const t = a.text('t')
    t.y.insert(0, 'a')
    expect(t.value()).toBe('a')
    a.close()
    t.y.insert(1, 'b')
    expect([t.y.toString(), t.value()]).toEqual(['ab', 'a'])
    await settle()
  })
})
