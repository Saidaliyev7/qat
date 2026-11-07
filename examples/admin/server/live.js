// The admin's live hub (Phase 12 B2, D313): `qatjs preview` serves it at /__qat/live. Each order's
// status, as the backend holds it, lives in SQLite; another session's change (the courier's app, the
// warehouse, another admin) is a write by another connection, and every open orders page is pushed
// the statuses that changed.
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { live, sqlite } from '@qatjs/server/live'
import { orders } from '../src/data.js'

// (Node 22.12, the minimum, has no node:sqlite without a flag: there the statuses live in memory,
// and a write from another process is not seen, 14 D)
const sq = await import('node:sqlite').catch(() => null)
const seeded = Object.fromEntries((await orders()).map((o) => [o.id, o.status]))
let statuses = () => seeded
/** @type {any} */ let db = null
if (sq) {
  // (a file path, not a URL's pathname: on Windows that is /D:/…, 14 D)
  const file = process.env.QAT_ADMIN_DB ?? fileURLToPath(new URL('../node_modules/.qat/orders.db', import.meta.url))
  mkdirSync(dirname(file), { recursive: true })
  db = new sq.DatabaseSync(file)
  db.exec('create table if not exists status (id text primary key, status text not null)')
  const seed = db.prepare('insert or ignore into status values (?, ?)')
  for (const [id, status] of Object.entries(seeded)) seed.run(id, status)
  const all = db.prepare('select id, status from status')
  statuses = () => Object.fromEntries(all.all().map((/** @type {any} */ r) => [r.id, r.status]))
}

const hub = live({ resolve: { status: () => statuses() } })
if (db) sqlite(hub, db)
export default hub
