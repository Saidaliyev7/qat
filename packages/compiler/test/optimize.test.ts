// Phase 10a's corpus gate, per output optimization (packages/test/test/optimize/<optimization>/):
// every file of its corpus compiles differently with it than without it and says so in
// `meta.optimized`; every file of its do-not-touch corpus (untouched/) compiles byte for byte the
// same both ways. (The model-equivalence gate is packages/test/test/optimize.test.ts.)
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compile } from '../src/index'

const dir = join(process.cwd(), 'packages/test/test/optimize')
const ITEMS = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []
/** an item's whole-program input, when it has one: (f)'s plan.json, what `qatjs compress` would pass (static-props.js; the toolchain's test checks it is that) */
const planOf = (item: string, file: string) => {
  const rel = file.slice(join(dir, item).length + 1)
  const read = (name: string) => (existsSync(join(dir, item, name)) ? JSON.parse(readFileSync(join(dir, item, name), 'utf8'))[rel] : undefined)
  // (plan.json: (f)'s static props; deferred.json: 10b B1's deferred imports, D286)
  return { ...(read('plan.json') ? { staticProps: read('plan.json') } : {}), ...(read('deferred.json') ? { deferred: read('deferred.json') } : {}), ...(read('statics.json') ? { statics: read('statics.json') } : {}) }
}
const both = (file: string, item: string) => {
  const src = readFileSync(file, 'utf8')
  const on = compile(src, { filename: file, ...planOf(item, file) })
  const off = compile(src, { filename: file, ...planOf(item, file), optimize: { [item]: false } as any })
  for (const r of [on, off]) expect(r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message)).toEqual([])
  return { on, off }
}

for (const item of ITEMS)
  describe(item, () => {
    const files = readdirSync(join(dir, item)).filter((f) => f.endsWith('.qx'))
    const untouched = existsSync(join(dir, item, 'untouched')) ? readdirSync(join(dir, item, 'untouched')).filter((f) => f.endsWith('.qx')) : []
    it('has a corpus and a do-not-touch corpus', () => expect([files.length > 0, untouched.length > 0]).toEqual([true, true]))
    for (const f of files)
      it(`changes: ${f}`, () => {
        const { on, off } = both(join(dir, item, f), item)
        expect(on.code).not.toBe(off.code)
        expect(on.meta.optimized).toContain(item)
      })
    for (const f of untouched)
      it(`does not touch: ${f}`, () => {
        const { on, off } = both(join(dir, item, 'untouched', f), item)
        expect(on.code).toBe(off.code)
        expect(on.meta.optimized ?? []).not.toContain(item)
      })
  })
