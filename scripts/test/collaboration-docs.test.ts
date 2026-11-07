// docs/collaboration.md as a test (Phase 12 B4): every export of the entry points it documents is
// named in it; every example and file it points to exists; its server/live.js runs as written (a
// hub that resolves a key from SQLite); its sync example is the one examples/sync runs.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const repo = join(import.meta.dirname, '../..')
const md = readFileSync(join(repo, 'docs/collaboration.md'), 'utf8')
const blocks = [...md.matchAll(/```(\w+)\n([\s\S]*?)\n```/g)].map((m) => ({ lang: m[1], code: m[2], file: /^\/\/ (\S+)/.exec(m[2])?.[1] }))

// (node:sqlite: Node 22.13 and later without a flag; on 22.12 the page says to bring better-sqlite3, 14)
const sqlite = await import('node:sqlite').then(() => true, () => false)

describe('docs/collaboration.md', () => {
  it('names every export of what it documents', async () => {
    const entries: Record<string, string> = {
      '@qatjs/core/sync': 'packages/qat/src/sync.ts',
      '@qatjs/core/live': 'packages/qat/src/live.ts',
      '@qatjs/core/scenario': 'packages/qat/src/scenario.ts',
      '@qatjs/server/live': 'packages/server/src/live.ts',
      '@qatjs/sync-server': 'packages/sync-server/src/index.ts',
      '@qatjs/sync-yjs': 'packages/sync-yjs/src/index.ts',
    }
    const internal = new Set(['replica', 'live', 'within', 'Op', 'Saved', 'Socket', 'LiveHub', 'Hub', 'Relay', 'PgClient', 'PgListener', 'SqliteDb', 'Store', 'RelayOptions', 'LiveOptions', 'SharedOptions', 'Room', 'Secret', 'Change', 'CommitReport', 'Scenario', 'YjsRoom'])
    for (const [entry, file] of Object.entries(entries)) {
      expect(md, entry).toContain(entry)
      const src = readFileSync(join(repo, file), 'utf8')
      const names = [...src.matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)].map((m) => m[1]).filter((n) => !internal.has(n))
      for (const n of names) expect(md, `${entry}#${n}`).toMatch(new RegExp('`[^`]*\\b' + n + '\\b'))
    }
  })

  it('every example and file it points to exists', () => {
    for (const p of [...md.matchAll(/`(examples\/[\w/.-]+)`/g)].map((m) => m[1])) expect(existsSync(join(repo, p)), p).toBe(true)
  })

  it.skipIf(!sqlite)('its server/live.js runs as written: a hub that resolves a key from SQLite', async () => {
    const live = blocks.find((b) => b.file === 'server/live.js')!
    const dir = mkdtempSync(join(tmpdir(), 'qat-collab-'))
    try {
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(join(dir, 'stock.db'))
      db.exec("create table stock (id text primary key, n integer); insert into stock values ('5', 3)")
      db.close()
      const file = join(dir, 'live.mjs')
      writeFileSync(file, live.code.replace("'stock.db'", JSON.stringify(join(dir, 'stock.db'))).replace("'@qatjs/server/live'", JSON.stringify(join(repo, 'packages/server/src/live.ts'))))
      const hub = (await import(file)).default
      const r = await hub.handle(new Request('http://x/__qat/live?k=' + encodeURIComponent('["stock","5"]')))
      expect(await r.json()).toBe(3)
    } finally {
      // (the page's hub keeps its database open, and Windows does not remove an open file: the
      // temporary folder is left to the system there — EBUSY, 14)
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {}
    }
  })

  it('its shared list is the one examples/sync runs', () => {
    const todos = readFileSync(join(repo, 'examples/sync/src/todos.js'), 'utf8')
    expect(blocks.find((b) => b.file === 'src/todos.js')!.code).toContain("shared([], { room: 'todos' })")
    expect(todos).toMatch(/shared\(init, \{ room: .*'todos'/)
  })
})
