// The public surface (11b B1, D299): surface.json is the surface as it is (a change to it is a
// commit that says so), and a name removed from it needs a ledger entry listing it. Since phase-9,
// qat/ui's moves are the case: each name that left its file is in the ledger.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { exportsOf } from '../src/upgrade/index.js'
import { changes, surface, unledgered } from '../src/upgrade/surface.js'

const repo = join(import.meta.dirname, '../../..')
const ledger = JSON.parse(readFileSync(join(import.meta.dirname, '../upgrade-ledger.json'), 'utf8'))
const git = (args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 })
const hasTag = (t: string) => {
  try {
    return !!git(['rev-parse', '--verify', '--quiet', `refs/tags/${t}`]).trim()
  } catch {
    return false
  }
}

describe('the public surface', () => {
  it('surface.json is current: no name came or went without `node scripts/upgrade/surface.mjs --update`', () => {
    const before = JSON.parse(readFileSync(join(import.meta.dirname, '../surface.json'), 'utf8')).surface
    const d = changes(before, surface(repo))
    expect(d).toEqual({ removed: [], added: [] })
  })
  it('it covers every published entry point and qat/ui file', () => {
    const s = surface(repo)
    expect(s.qat).toEqual(expect.arrayContaining(['signal', 'computed', 'effect', 'batch', 'root']))
    expect(s['@qat/load/pages']).toEqual(['Page', 'pages'])
    expect(s['@qat/tanstack-query']).toEqual(expect.arrayContaining(['query', 'queryClient', 'invalidate']))
    expect(s['@qat/ui:calendar/calendar.qx']).toEqual(expect.arrayContaining(['Calendar', 'firstDay', 'weeks']))
  })
  it('a name removed with no ledger entry is reported; one the ledger lists is not', () => {
    const { removed } = changes({ qat: ['signal', 'gone'], '@qat/ui:date/date.qx': ['Calendar', 'DatePicker'] }, { qat: ['signal'], '@qat/ui:date/date.qx': ['DatePicker'] })
    expect(removed).toEqual(['qat#gone', '@qat/ui:date/date.qx#Calendar'])
    expect(unledgered(removed, ledger)).toEqual(['qat#gone'])
  })
  it.runIf(hasTag('phase-9'))('since phase-9: every name that left a qat/ui file is in the ledger', () => {
    const at = (ref: string) => {
      const out: Record<string, string[]> = {}
      for (const f of git(['ls-tree', '-r', '--name-only', ref, 'packages/ui/components']).split('\n').filter((f) => /\.(qx|tsx|ts)$/.test(f)))
        out[`@qat/ui:${f.replace('packages/ui/components/', '')}`] = [...exportsOf(git(['show', `${ref}:${f}`]))]
      return out
    }
    const { removed } = changes(at('phase-9'), at('HEAD'))
    expect(removed.length).toBeGreaterThan(0)
    expect(unledgered(removed, ledger)).toEqual([])
  }, 60_000)
})
