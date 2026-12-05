// @vitest-environment happy-dom
// @qatjs/sync-yjs (D375):
// - a large update: its bytes were spread into one String.fromCharCode(...bytes) call, which throws
//   a RangeError past the engine's argument limit — a pasted page of text, an image in a map;
// - a relay that came back without the room (a restart, a memory store): the join did not carry
//   the room's epoch, so the client never learned the relay was another and kept what the relay
//   had confirmed to itself — a client that joined later did not get it.
import { describe, expect, it } from 'vitest'
import { relay } from '../../sync-server/src/index'
import { yjs } from '../src/index'

let R = relay()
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
const settle = async (n = 40) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r))
}

describe('@qatjs/sync-yjs: a large update, a relay that restarted', () => {
  it('an update of 400 kB goes through, and arrives as it was', async () => {
    const a = yjs('big')
    const b = yjs('big')
    await settle()
    const text = 'qat '.repeat(100_000)
    expect(() => a.text('body').y.insert(0, text)).not.toThrow()
    await settle(80)
    expect(b.text('body').value().length).toBe(text.length)
    a.close()
    b.close()
  })
  it('after a restart of the relay without its rooms, the client gives it the document again: one who joins later has it', async () => {
    const a = yjs('kept')
    await settle()
    a.text('body').y.insert(0, 'written before the restart')
    await settle()
    // the relay is another one now, and knows nothing of the room; a's socket drops and it joins again
    R = relay()
    for (const s of [...sockets]) s.drop()
    await new Promise((r) => setTimeout(r, 1300))
    await settle()
    expect(a.status()).toBe('open')
    const late = yjs('kept')
    await settle(80)
    expect(late.text('body').value()).toBe('written before the restart')
    a.close()
    late.close()
  }, 15_000)
})
