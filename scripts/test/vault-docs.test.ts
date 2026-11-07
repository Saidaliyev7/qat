// docs/vault.md and docs/threat-model.md as tests (Phase 13.2, D319): the first paragraph says that
// losing the keys loses the data; every export of the vault's entries is named; every example and
// file it points to exists; its server/vault.js runs as written; its notes store is the one
// examples/vault-notes runs, and a <Compare> over it is a compile error; the wording rule —
// "device-encrypted, server-blind", never the other name but on the threat model's one line.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { secretDiagnostics } from '../../packages/compiler/src/index'

const repo = join(import.meta.dirname, '../..')
const md = readFileSync(join(repo, 'docs/vault.md'), 'utf8')
const threat = readFileSync(join(repo, 'docs/threat-model.md'), 'utf8')
const blocks = [...md.matchAll(/```(\w+)\n([\s\S]*?)\n```/g)].map((m) => ({ lang: m[1], code: m[2], file: /^\/\/ (\S+)/.exec(m[2])?.[1] }))

describe('docs/vault.md', () => {
  it('says first that losing every key and the code loses the data', () => {
    const first = md.split('\n\n')[1]
    expect(first).toMatch(/device-encrypted, server-blind/)
    expect(first).toMatch(/recovery code\s+is lost too, the data is lost/)
    expect(threat.split('\n\n')[1]).toMatch(/the data is lost/)
  })

  it('names every export of what it documents', () => {
    const entries: Record<string, string> = {
      '@qatjs/vault': 'packages/vault/src/index.ts',
      '@qatjs/vault/sync': 'packages/vault/src/sync.ts',
      '@qatjs/vault/escrow': 'packages/vault/src/escrow.ts',
      '@qatjs/vault/words': 'packages/vault/src/words.ts',
      '@qatjs/server/vault': 'packages/server/src/vault.ts',
    }
    // (@internal: what the entries share among themselves)
    const internal = new Set(['local', 'remote', 'enter', 'join', 'start', 'K', 'ask', 'kek', 'ext', 'KEK', 'pbkdf', 'fail', 'rand', 'te', 'unwrap', 'deposit'])
    for (const [entry, file] of Object.entries(entries)) {
      expect(md, entry).toContain(entry)
      const src = readFileSync(join(repo, file), 'utf8')
      const names = [...src.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]).filter((n) => !internal.has(n))
      for (const n of names) expect(md, `${entry}#${n}`).toMatch(new RegExp('`[^`]*\\b' + n + '\\b'))
    }
  })

  it('every example and file it points to exists', () => {
    for (const p of [...(md + threat).matchAll(/`((?:examples|packages)\/[\w/.-]+)`/g)].map((m) => m[1])) expect(existsSync(join(repo, p)), p).toBe(true)
  })

  it('its server/vault.js runs as written: per owner, blob-only, a moved version refused', async () => {
    const block = blocks.find((b) => b.file === 'server/vault.js')!
    const dir = mkdtempSync(join(tmpdir(), 'qat-vault-docs-'))
    try {
      const file = join(dir, 'vault.mjs')
      writeFileSync(file, block.code.replace("'./vaults'", JSON.stringify(join(dir, 'vaults'))).replace("'@qatjs/server/vault'", JSON.stringify(join(repo, 'packages/server/src/vault.ts'))))
      const v = (await import(file)).default
      const req = (user: string | null, init?: RequestInit) => new Request('http://x/__qat/vault/blob:notes', { ...init, headers: user ? { 'x-user': user } : {} })
      expect((await v.handle(req(null))).status).toBe(401)
      expect((await v.handle(req('ada', { method: 'PUT', body: JSON.stringify({ blob: 'AAAA', version: 1, base: 0 }) }))).status).toBe(200)
      expect((await v.handle(req('ada', { method: 'PUT', body: JSON.stringify({ blob: 'AAAB', version: 2, base: 0 }) }))).status).toBe(409)
      expect(Object.keys(await (await v.handle(req('ada'))).json()).sort()).toEqual(['blob', 'id', 'updatedAt', 'version'])
      expect((await v.handle(req('bob'))).status).toBe(404)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('its notes store is the one examples/vault-notes runs; a <Compare> over it is QX-SECRET-IN-SCENARIO', () => {
    const doc = blocks.find((b) => b.file === 'src/notes.js')!.code
    const example = readFileSync(join(repo, 'examples/vault-notes/src/notes.js'), 'utf8')
    for (const line of ["persist: 'vault',", 'sync: true,', 'add: (s, /** @type {string} */ text) => s.items.push({ id: crypto.randomUUID(), text }),', 'remove: (s, /** @type {string} */ id) => s.items.splice(s.items.findIndex((n) => n.id === id), 1),']) {
      expect(doc, line).toContain(line)
      expect(example, line).toContain(line)
    }
    const compare = `import { Compare, scenario, scoped } from '@qatjs/core/scenario'\nimport { notes } from './notes.js'\nexport default function Trial() {\n  const s = scenario({ name: 'Try' })\n  return <Compare scope={s}>{(side) => <p>{side}: {scoped(notes.items).length}</p>}</Compare>\n}\n`
    const ds = secretDiagnostics({ 'src/notes.js': example, 'src/trial.qx': compare })
    expect(ds.filter((d) => d.severity === 'error').map((d) => d.code)).toContain('QX-SECRET-IN-SCENARIO')
  })
})

describe('the wording rule (Phase 13)', () => {
  it('"device-encrypted, server-blind": the other name only on the threat model\'s "what we do not claim" line', () => {
    // (the owner's own files — the build prompts, CLAUDE.md — are theirs; reports/ holds outside
    // reviewers' words as they wrote them, 14 D)
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: repo, encoding: 'utf8' })
      .split('\n')
      .filter((f) => f && !/^qat-.*prompt\.md$|^CLAUDE\.md$|^reports\//.test(f) && !/\.(png|jpe?g|webp|avif|woff2?|ttf|ico|gz|br|vsix|pdf)$/.test(f) && !f.startsWith('scripts/test/vault-docs.test.ts') && existsSync(join(repo, f)))
    const hits: string[] = []
    for (const f of files) {
      const text = readFileSync(join(repo, f), 'utf8')
      if (!/e2ee|end-to-end/i.test(text)) continue
      text.split('\n').forEach((l, i) => /e2ee|end-to-end/i.test(l) && hits.push(`${f}:${i + 1}: ${l.trim()}`))
    }
    expect(hits).toEqual(['docs/threat-model.md:50: We do not call this end-to-end encrypted (E2EE): that name waits for an external audit.'])
  })
})
