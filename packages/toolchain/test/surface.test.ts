// The public surface (11b B1, D299): surface.json is the surface as it is (a change to it is a
// commit that says so), and a name removed from it needs a ledger entry listing it. Since phase-9,
// qat/ui's moves are the case: each name that left its file is in the ledger.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { exportsOf } from '../src/upgrade/index.js'
import { dtsDiff, signatureChanges, signatures } from '../src/upgrade/signatures.js'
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
    expect(s['@qatjs/core']).toEqual(expect.arrayContaining(['signal', 'computed', 'effect', 'batch', 'root']))
    expect(s['@qatjs/load/pages']).toEqual(['Page', 'pages'])
    expect(s['@qatjs/tanstack-query']).toEqual(expect.arrayContaining(['query', 'queryClient', 'invalidate']))
    expect(s['@qatjs/ui:calendar/calendar.qx']).toEqual(expect.arrayContaining(['Calendar', 'firstDay', 'weeks']))
  })
  it('a name removed with no ledger entry is reported; one the ledger lists is not', () => {
    const { removed } = changes({ qat: ['signal', 'gone'], '@qatjs/ui:date/date.qx': ['Calendar', 'DatePicker'] }, { qat: ['signal'], '@qatjs/ui:date/date.qx': ['DatePicker'] })
    expect(removed).toEqual(['qat#gone', '@qatjs/ui:date/date.qx#Calendar'])
    expect(unledgered(removed, ledger)).toEqual(['qat#gone'])
  })
  it.runIf(hasTag('phase-9'))('since phase-9: every name that left a qat/ui file is in the ledger', () => {
    const at = (ref: string) => {
      const out: Record<string, string[]> = {}
      for (const f of git(['ls-tree', '-r', '--name-only', ref, 'packages/ui/components']).split('\n').filter((f) => /\.(qx|tsx|ts)$/.test(f)))
        out[`@qatjs/ui:${f.replace('packages/ui/components/', '')}`] = [...exportsOf(git(['show', `${ref}:${f}`]))]
      return out
    }
    const { removed } = changes(at('phase-9'), at('HEAD'))
    expect(removed.length).toBeGreaterThan(0)
    expect(unledgered(removed, ledger)).toEqual([])
  }, 60_000)
})

describe('the public surface by signature (Phase 12 A6, D309)', () => {
  it('surface-types.json is current: no signature changed without `node scripts/upgrade/surface.mjs --update`', () => {
    const before = JSON.parse(readFileSync(join(import.meta.dirname, '../surface-types.json'), 'utf8')).signatures
    expect(signatureChanges(before, signatures(repo)).map((x) => x.id)).toEqual([])
  }, 60_000)

  it('each name with its type: functions by their signatures, interfaces and aliases by their members', () => {
    const s = JSON.parse(readFileSync(join(import.meta.dirname, '../surface-types.json'), 'utf8')).signatures
    expect(s['@qatjs/core'].signal).toBe('{ <T>(initial: T) => Signal<T> }')
    expect(s['@qatjs/core'].Signal).toBe('type<T> = (() => T) & { set(value: T): void; update(fn: (value: T) => T): void; readonly [SIG]: unknown; }')
    expect(s['@qatjs/router'].query).toBe('{ (name: string, fallback: string) => Signal<string>; (name: string, fallback: number) => Signal<number> }')
    expect(s['@qatjs/store'].Adapter).toBe('interface { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void }')
    expect(JSON.stringify(s)).not.toContain(repo)
  })

  it('a changed parameter is a .d.ts diff of its entry point, and needs a ledger entry', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qat-sig-'))
    try {
      const write = (src: string) => {
        mkdirSync(join(dir, 'packages/x/src'), { recursive: true })
        writeFileSync(join(dir, 'packages/x/package.json'), JSON.stringify({ name: '@qatjs/x', exports: { '.': './dist/index.js' } }))
        writeFileSync(join(dir, 'packages/x/src/index.ts'), src)
        mkdirSync(join(dir, 'packages/ui/components'), { recursive: true })
        return signatures(dir)
      }
      const before = write(`export function go(to: string): void {}\nexport interface O { a?: number }\nexport type Mode = 'b' | 'a'`)
      const now = write(`export function go(to: string, o: { replace: boolean }): void {}\nexport interface O { a?: number; b: 'z' | 'y' }\nexport type Mode = 'a' | 'b'`)
      expect(before['@qatjs/x'].Mode).toBe('type = "a" | "b"')
      const changed = signatureChanges(before, now)
      expect(changed.map((x) => x.id)).toEqual(['@qatjs/x#O', '@qatjs/x#go'])
      expect(dtsDiff(changed)).toBe(
        [
          '--- @qatjs/x.d.ts',
          '+++ @qatjs/x.d.ts',
          '- export O: interface { a?: number | undefined }',
          '+ export O: interface { a?: number | undefined; b: "y" | "z" }',
          '- export go: { (to: string) => void }',
          '+ export go: { (to: string, o: { replace: boolean; }) => void }',
        ].join('\n'),
      )
      expect(unledgered(changed.map((x) => x.id), ledger)).toEqual(['@qatjs/x#O', '@qatjs/x#go'])
      // (a parameter renamed is not a change)
      expect(signatureChanges(now, write(`export function go(where: string, opts: { replace: boolean }): void {}\nexport interface O { a?: number; b: 'z' | 'y' }\nexport type Mode = 'a' | 'b'`))).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)

  it.runIf(hasTag('v0.9.0-rc.1'))('since 0.9.0-rc.1: every signature that changed is in the ledger', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qat-rc1-'))
    try {
      execFileSync('sh', ['-c', `git archive v0.9.0-rc.1 packages | tar -x -C "${dir}"`], { cwd: repo })
      // (the release's sources, resolved through this checkout's installed dependencies)
      symlinkSync(join(repo, 'node_modules'), join(dir, 'node_modules'))
      for (const p of readdirSync(join(dir, 'packages')))
        try {
          symlinkSync(join(repo, 'packages', p, 'node_modules'), join(dir, 'packages', p, 'node_modules'))
        } catch {}
      const changed = signatureChanges(signatures(dir), signatures(repo))
      expect(changed.length).toBeGreaterThan(0)
      expect(unledgered(changed.map((x) => x.id), ledger)).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)
})
