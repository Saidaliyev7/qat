// The shop's live hub (Phase 12 B2, D313): `qatjs dev` and `qatjs preview` serve it at /__qat/live. The
// stock count of each product lives in SQLite; a write by another connection or process (the
// warehouse, an order placed elsewhere) moves its data_version, and every page showing a count
// that changed is pushed the new one.
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { live, sqlite } from '@qatjs/server/live'

const SEED = { 1: 12, 2: 4, 3: 7, 4: 2, 5: 30 }
// (Node 22.12, the minimum, has no node:sqlite without a flag: there the counts live in memory, and
// a write from another process is not seen, 14 D)
const sq = await import('node:sqlite').catch(() => null)
let stock = (/** @type {string} */ id) => /** @type {Record<string, number>} */ (SEED)[id] ?? 0
/** @type {any} */ let db = null
if (sq) {
  // (a file path, not a URL's pathname: on Windows that is /D:/…, 14 D)
  const file = process.env.QAT_SHOP_STOCK ?? fileURLToPath(new URL('../node_modules/.qat/stock.db', import.meta.url))
  mkdirSync(dirname(file), { recursive: true })
  db = new sq.DatabaseSync(file)
  db.exec('create table if not exists stock (id text primary key, n integer not null)')
  db.exec("insert or ignore into stock values ('1', 12), ('2', 4), ('3', 7), ('4', 2), ('5', 30)")
  const count = db.prepare('select n from stock where id = ?')
  stock = (id) => /** @type {any} */ (count.get(id))?.n ?? 0
}

const hub = live({ resolve: { stock: ([id]) => stock(String(id)) } })
if (db) sqlite(hub, db)
export default hub
