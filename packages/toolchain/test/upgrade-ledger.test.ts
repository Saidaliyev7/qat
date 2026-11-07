// The qatjs upgrade ledger (packages/toolchain/upgrade-ledger.json): every change a user adapts to,
// read by `qatjs upgrade` (its runner ships in Phase 11). The file validates against @qatjs/schemas'
// upgrade-ledger v1, ids are unique, versions move forward, and each entry is what the CLI does.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readManifest, schemaURL, stamp, validate } from '@qatjs/schemas'
import { compare } from '../src/upgrade/semver.js'

const file = join(import.meta.dirname, '../upgrade-ledger.json')
const text = readFileSync(file, 'utf8')
const ledger = JSON.parse(text)
const semver = (v: string) => v.split('-')[0].split('.').map(Number)
// (prereleases ordered: 0.9.0-rc.1 < 0.9.0-rc.2 < 0.9.0, as qatjs upgrade orders them)
const before = (a: string, b: string) => compare(a, b) < 0

describe('upgrade-ledger.json', () => {
  it('is stamped by @qatjs/schemas (upgrade-ledger v1) and valid', () => {
    expect(Object.keys(ledger).slice(0, 2)).toEqual(['$schema', 'version'])
    expect(ledger.$schema).toBe(schemaURL('upgrade-ledger', 1))
    expect(validate(ledger)).toEqual([])
    expect(readManifest(text)).toEqual(ledger)
    const body = { ...ledger }
    delete body.$schema
    delete body.version
    expect(stamp('upgrade-ledger', body)).toEqual(ledger)
  })

  it('ids are unique; every entry moves forward; a compat window closes after it opens', () => {
    const ids = ledger.entries.map((e: any) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const e of ledger.entries) {
      expect([e.id, before(e.from, e.to)]).toEqual([e.id, true])
      if (e.compat) expect([e.id, before(e.to, e.compat.until)]).toEqual([e.id, true])
      expect(e.codemod.id).toBe(`${semver(e.to).slice(0, 2).join('.')}/${e.id}`)
    }
  })

  it('the first entry is the check --json envelope (D176), its codemod shipped in 11b (D299)', () => {
    expect(ledger.entries[0]).toMatchObject({
      id: 'check-json-envelope',
      kind: 'breaking',
      surface: 'qatjs check --json',
      compat: { until: '0.10.0' },
      codemod: { id: '0.9/check-json-envelope', status: 'shipped' },
      decision: 'D176',
    })
  })

  it('ships in the @qatjs/toolchain tarball, with qat/ui’s released files', () => {
    const files = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')).files
    expect(files).toContain('upgrade-ledger.json')
    expect(files).toContain('upgrade-ui.json')
  })

  it('every codemod the ledger says is shipped is one `qatjs upgrade` has; additions only report', async () => {
    const { CODEMODS } = await import('../src/upgrade/index.js')
    for (const e of ledger.entries) {
      if (e.kind === 'addition') expect([e.id, e.codemod.status]).toEqual([e.id, 'report'])
      else if (e.codemod.status === 'shipped') expect([e.id, typeof CODEMODS[e.id]]).toEqual([e.id, 'function'])
    }
  })

  it('compare: semver order, prereleases included', () => {
    expect(['0.10.0', '0.9.0', '0.9.0-rc.10', '0.9.0-rc.2', '0.9.0-next.0', '0.9.0-rc.1'].sort(compare)).toEqual(['0.9.0-next.0', '0.9.0-rc.1', '0.9.0-rc.2', '0.9.0-rc.10', '0.9.0', '0.10.0'])
  })
})
