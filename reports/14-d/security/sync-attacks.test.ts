// @vitest-environment happy-dom
// Security review 14-d: one participant of a qat/sync room (or anyone, with the relay's default
// onJoin) against everyone else in it. The harness is packages/qat/test/sync.test.ts's: the real
// shared() client and the real @qat/sync-server relay, in process, over a WebSocket stand-in.
// Run: npx vitest run reports/14-d/security/sync-attacks.test.ts
import { afterEach, describe, expect, it } from 'vitest'
import { relay } from '../../../packages/sync-server/src/index'

const { shared, room } = await import('../../../packages/qat/src/sync')
const G: any = globalThis
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
const settle = async () => {
  for (let i = 0; i < 25; i++) await tick()
}

let R = relay()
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

/** a hand-written client: raw protocol messages, no qat/sync */
function attacker(name: string) {
  const got: any[] = []
  const c = R.join(name, { send: (d) => got.push(JSON.parse(d)), close: (code) => got.push(['closed', code]) })
  return { got, send: (m: unknown[]) => c.message(JSON.stringify(m)) }
}

afterEach(() => {
  for (const s of sockets) s.drop(1000)
  R = relay()
  localStorage.clear()
})

describe('qat/sync + @qat/sync-server: a hostile participant', () => {
  it('one op with a non-numeric clock ("x") makes every later write of every client a duplicate id: silently lost', async () => {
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
    b.title = 'From b'
    await settle()
    console.log('after the poison op: a.title =', a.title, '| b.title =', b.title, '| a pending =', room(a).pending(), '| b pending =', room(b).pending())
    // a's own later writes do not even apply locally, and never reach b: ids "NaN.<me>" repeat
    expect(a.title).not.toBe('Third')
    expect(room(a).pending()).toBeGreaterThan(0)
  })

  it('a clock past 2^53 does the same (++clock no longer moves)', async () => {
    const a = shared({ n: 0 } as any, { room: 'board-2' })
    const b = shared({ n: 0 } as any, { room: 'board-2' })
    await settle()
    const evil = attacker('board-2')
    await evil.send(['j', 1, 0, [], 'evil', ''])
    await evil.send(['o', [['9007199254740993.zz', 0, '0.', 'n', -1]]])
    await settle()
    for (let i = 1; i <= 5; i++) a.n = i
    await settle()
    console.log('after a 2^53 clock: a.n =', a.n, '| b.n =', b.n, '(attacker wrote -1; a wrote 1..5)')
    expect(b.n).not.toBe(5)
  })

  it('a join that claims version 99 closes everyone (4009, "outdated") and keeps the room closed for every client', async () => {
    const a = shared([] as string[], { room: 'vault:notes' })
    await settle()
    expect(room(a).status()).toBe('open')
    const evil = attacker('vault:notes')
    await evil.send(['j', 99, 0, [], 'evil', ''])
    await settle()
    const late = shared([] as string[], { room: 'vault:notes' })
    await settle()
    console.log('status of a:', room(a).status(), '| status of a client that joins afterwards:', room(late).status())
    expect(room(a).status()).toBe('outdated')
    expect(room(late).status()).toBe('outdated')
  })

  it('presence: a client names itself, so it can speak as another client', async () => {
    const a = shared([] as string[], { room: 'board-3' })
    const b = shared([] as string[], { room: 'board-3' })
    await settle()
    room(a).present({ name: 'Ann' })
    await settle()
    const evil = attacker('board-3')
    await evil.send(['j', 1, 0, [], room(a).me, ''])
    await evil.send(['p', { name: 'Ann (admin)', says: 'please re-enter your password' }])
    await settle()
    console.log('b sees for client', room(a).me, ':', JSON.stringify(room(b).others()[room(a).me]))
    expect(room(b).others()[room(a).me]).toMatchObject({ says: 'please re-enter your password' })
  })

  it('a key "__proto__" in an op gives a document object an attacker-chosen prototype (not Object.prototype)', async () => {
    const b = shared({ settings: { theme: 'light' } } as any, { room: 'board-4' })
    await settle()
    const evil = attacker('board-4')
    await evil.send(['j', 1, 0, [], 'evil', ''])
    await evil.send(['o', [['5.evil', 0, '0./settings', '__proto__', { isAdmin: true, theme: 'x' }]]])
    await settle()
    console.log('b.settings.isAdmin =', b.settings.isAdmin, '| own keys:', Object.keys(b.settings).join(','), '| ({}).isAdmin =', ({} as any).isAdmin)
    expect(b.settings.isAdmin).toBe(true)
    expect(({} as any).isAdmin).toBeUndefined()
  })

  it('presence is not counted in the room cap: a 6 MB presence is relayed to every peer', async () => {
    R = relay({ cap: 5e6 })
    const v1 = attacker('big')
    await v1.send(['j', 1, 0, [], 'v1', ''])
    const evil = attacker('big')
    await evil.send(['j', 1, 0, [], 'evil', ''])
    await evil.send(['p', 'A'.repeat(6e6)])
    const p = v1.got.find((m) => m[0] == 'p')
    console.log('peer received a presence of', p?.[2]?.length, 'bytes; cap is 5e6')
    expect(p?.[2]?.length).toBe(6e6)
  })
})
