// @vitest-environment happy-dom
// A hostile participant of a @qatjs/core/sync room against everyone else in it (Phase 14 D, H3 and a medium:
// the outside review's reproductions, reports/14-d/security/sync-attacks.test.ts, each now refused).
// The real shared() client and the real @qatjs/sync-server relay, in process, over a WebSocket stand-in.
import { afterEach, describe, expect, it } from 'vitest'
import { relay } from '../../sync-server/src/index'

const { shared, room } = await import('../src/sync')
const G: any = globalThis
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
const settle = async () => {
  for (let i = 0; i < 25; i++) await tick()
}

let R = relay({ version: 1 })
const sockets = new Set<FakeSocket>()
class FakeSocket {
  readyState = 0
  onopen?: () => void
  onmessage?: (m: { data: string }) => void
  onclose?: (e: { code: number }) => void
  conn: ReturnType<typeof R.join> | null = null
  constructor(url: string | URL) {
    const name = new URL(url).searchParams.get('room')!
    sockets.add(this)
    setTimeout(() => {
      this.readyState = 1
      this.conn = R.join(name, { send: (d) => setTimeout(() => this.readyState == 1 && this.onmessage?.({ data: d })), close: (code) => this.drop(code ?? 1000) })
      this.onopen?.()
    })
  }
  send(d: string) {
    const c = this.conn
    setTimeout(() => c?.message(d))
  }
  drop(code: number) {
    if (this.readyState == 3) return
    this.readyState = 3
    this.conn?.close()
    sockets.delete(this)
    setTimeout(() => this.onclose?.({ code }))
  }
}
G.WebSocket = FakeSocket

/** a hand-written client: raw protocol messages, no @qatjs/core/sync */
function attacker(name: string) {
  const got: any[] = []
  const c = R.join(name, { send: (d) => got.push(JSON.parse(d)), close: (code) => got.push(['closed', code]) })
  return { got, send: (m: unknown[]) => c.message(JSON.stringify(m)) }
}

afterEach(() => {
  for (const s of sockets) s.drop(1000)
  R = relay({ version: 1 })
  localStorage.clear()
})

describe('@qatjs/core/sync + @qatjs/sync-server: a hostile participant is refused', () => {
  it('an op whose clock is no counter ("x") is dropped: every later write of every client lands', async () => {
    const a = shared({ title: 'Plan' } as any, { room: 'board-1' })
    const b = shared({ title: 'Plan' } as any, { room: 'board-1' })
    await settle()
    const evil = attacker('board-1')
    await evil.send(['j', 1, 0, [], 'evil', ''])
    await evil.send(['o', [['x', 0, '0.', 'note', 'hi']]])
    await settle()
    a.title = 'First'
    await settle()
    a.title = 'Second'
    a.title = 'Third'
    await settle()
    expect([a.title, b.title, room(a).pending(), (b as any).note]).toEqual(['Third', 'Third', 0, undefined])
  })

  it('a clock past 2^53 is dropped too: the writes after it land', async () => {
    const a = shared({ n: 0 } as any, { room: 'board-2' })
    const b = shared({ n: 0 } as any, { room: 'board-2' })
    await settle()
    const evil = attacker('board-2')
    await evil.send(['j', 1, 0, [], 'evil', ''])
    await evil.send(['o', [['9007199254740993.zz', 0, '0.', 'n', -1]]])
    await settle()
    for (let i = 1; i <= 5; i++) a.n = i
    await settle()
    expect([a.n, b.n]).toEqual([5, 5])
  })

  it('a client cannot raise a room past the version this server deploys: its join closes, 4008; the room stays open', async () => {
    const a = shared([] as string[], { room: 'vault:notes' })
    await settle()
    const evil = attacker('vault:notes')
    await evil.send(['j', 99, 0, [], 'evil', ''])
    await settle()
    const late = shared([] as string[], { room: 'vault:notes' })
    await settle()
    expect([evil.got.at(-1), room(a).status(), room(late).status()]).toEqual([['closed', 4008], 'open', 'open'])
  })

  it('a key "__proto__" in an op, or inside a value, sets no prototype', async () => {
    const b = shared({ settings: { theme: 'light' } } as any, { room: 'board-4' })
    await settle()
    const evil = attacker('board-4')
    await evil.send(['j', 1, 0, [], 'evil', ''])
    await evil.send(['o', [['5.evil', 0, '0./settings', '__proto__', { isAdmin: true }], ['6.evil', 0, '0.', 'more', JSON.parse('{"__proto__":{"isAdmin":true},"ok":1}')]]])
    await settle()
    expect([b.settings.isAdmin, Object.getPrototypeOf(b.settings) === Object.prototype, b.more?.isAdmin, b.more?.ok]).toEqual([undefined, true, undefined, 1])
  })
})
