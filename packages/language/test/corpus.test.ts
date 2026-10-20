// Phase 2b corpus: 60 cases with one type error at a known location, 40 that must report nothing.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkAll } from '../src'
import { ERRORS, PASSES } from './cases'

const root = process.cwd() + '/packages/language/test/.corpus/'
rmSync(root, { recursive: true, force: true })
mkdirSync(root, { recursive: true })
cpSync(process.cwd() + '/packages/language/test/lib', root + 'lib', { recursive: true })

const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
const expected = new Map<string, { line: number; col: number }>()
for (const [name, src] of Object.entries(ERRORS)) {
  const at = src.indexOf('@@')
  if (at < 0) throw new Error('no @@ marker: ' + name)
  const clean = src.replace('@@', '')
  const before = clean.slice(0, at)
  expected.set('e-' + slug(name) + '.qx', { line: before.split('\n').length, col: at - before.lastIndexOf('\n') })
  writeFileSync(root + 'e-' + slug(name) + '.qx', clean)
}
for (const [name, src] of Object.entries(PASSES)) writeFileSync(root + 'p-' + slug(name) + '.qx', src)

const all = await checkAll(root)
const byFile = new Map<string, typeof all>()
for (const d of all) byFile.set(d.file, [...(byFile.get(d.file) ?? []), d])
const show = (ds: typeof all) => ds.map((d) => `${d.line}:${d.col} ${d.code} ${d.message.split('\n')[0]}`)

describe(`${Object.keys(ERRORS).length} error cases: check reports exactly the marked location`, () => {
  for (const name of Object.keys(ERRORS)) {
    const file = 'e-' + slug(name) + '.qx'
    it(name, () => {
      const errs = (byFile.get(file) ?? []).filter((d) => d.severity === 'error')
      const want = expected.get(file)!
      expect(errs.length, show(errs).join('\n') || 'no errors').toBeGreaterThan(0)
      expect(show(errs).filter((s) => !s.startsWith(`${want.line}:${want.col} `)).join("\n"), `expected ${want.line}:${want.col}`).toBe("")
    })
  }
})

describe(`${Object.keys(PASSES).length} must-pass cases report nothing`, () => {
  for (const name of Object.keys(PASSES))
    it(name, () => {
      expect(show(byFile.get("p-" + slug(name) + ".qx") ?? []).join("\n")).toBe("")
    })
})

describe('the library itself is clean', () => {
  it('lib/*', () => expect(show(all.filter((d) => d.file.startsWith('lib/')))).toEqual([]))
})

describe('a parallel check (worker shards) reports exactly what the serial check does', () => {
  it('4 workers on this corpus', async () => {
    process.env.QAT_CHECK_WORKERS = '4'
    try {
      const parallel = await checkAll(root)
      // (the same diagnostics; TypeScript may print a large type's members in another order)
      const at = (ds: typeof all) => ds.map((d) => `${d.file}:${d.line}:${d.col} ${d.code}`)
      expect(at(parallel)).toEqual(at(all))
    } finally {
      delete process.env.QAT_CHECK_WORKERS
    }
  }, 60_000)
})
