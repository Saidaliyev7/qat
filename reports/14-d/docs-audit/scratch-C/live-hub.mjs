// docs/collaboration.md:191-201 server/live.js, then one read GET /__qat/live?k=… and a change through another connection
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { rmSync } from 'node:fs'
const { live, sqlite, withLive } = await import('../../../../packages/server/dist/live.js')
const f = join(import.meta.dirname, 'stock.db')
rmSync(f, { force: true })
const setup = new DatabaseSync(f)
setup.exec('create table stock (id text primary key, n int); insert into stock values (\'5\', 3)')

const db = new DatabaseSync(f)
const count = db.prepare('select n from stock where id = ?')
const hub = live({ resolve: { stock: ([id]) => count.get(String(id))?.n ?? 0 } })
const stop = sqlite(hub, db)
const handler = withLive(() => new Response('page'), hub)
const r = await handler(new Request('http://x/__qat/live?k=' + encodeURIComponent(JSON.stringify(['stock', '5']))))
console.log('one read:', r.status, await r.text())
// the doc's resolve is ([id]) => … : the key ['stock','5'] — is `id` '5' or 'stock'?
const r2 = await handler(new Request('http://x/__qat/live?k=' + encodeURIComponent(JSON.stringify(['stock', 'nope']))))
console.log('unknown id:', await r2.text())
typeof stop === 'function' && stop()
process.exit(0)
