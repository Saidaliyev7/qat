// docs/collaboration.md: the relay example (server.js) and two qat/sync clients merging; onJoin denial; cap
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
const { attach, file, relay } = await import('../../../../packages/sync-server/dist/index.js')
const sync = await import('../../../../packages/qat/dist/sync.js')
const { shared, room } = sync

const dir = join(import.meta.dirname, 'rooms')
const rooms = relay({ store: file(dir), cap: 2000 })
const server = createServer((req, res) => res.writeHead(404).end())
// (the doc's onJoin reads a cookie; Node's WebSocket client sends none, so allow by room here, and test denial separately)
attach(server, rooms, { onJoin: (req, room) => room !== 'secret' })
await new Promise((r) => server.listen(0, r))
const url = `ws://localhost:${server.address().port}/__qat/sync`; globalThis.location = new URL(`http://localhost:${server.address().port}/`)

const a = shared([], { room: 'todos', url })
const b = shared([], { room: 'todos', url })
for (let i = 0; i < 40 && (room(a).status() !== 'open' || room(b).status() !== 'open'); i++) await tick(25)
console.log('status', room(a).status(), room(b).status(), 'me', room(a).me)
a.push({ text: 'from a', done: false })
b.push({ text: 'from b', done: false })
for (let i = 0; i < 40 && (a.length < 2 || b.length < 2); i++) await tick(25)
console.log('a', JSON.stringify(a), '\nb', JSON.stringify(b), 'pending', room(a).pending(), room(b).pending())
a[0].done = true
await tick(150)
console.log('b sees done:', b[0]?.done ?? b[1]?.done, JSON.stringify(b))

const s = shared({}, { room: 'secret', url })
await tick(300)
console.log('onJoin false → status', room(s).status())

// cap: write past 2000 bytes
const big = shared([], { room: 'big', url })
for (let i = 0; i < 40 && room(big).status() !== 'open'; i++) await tick(25)
for (let i = 0; i < 30; i++) big.push('x'.repeat(100))
await tick(300)
console.log('past the cap → status', room(big).status(), 'pending', room(big).pending())
server.closeAllConnections?.()
server.close()
process.exit(0)
