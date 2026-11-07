// @vitest-environment happy-dom
// Phase 10a's model-equivalence gate: every corpus component of each output optimization, compiled
// with the optimization and without it, is explored (`explore(…, { model: true })`: each observable
// state — the page, its fields, what waits — and the event leading from one to another, by the
// bounded search). The two models must be the same: the optimization keeps what the page does. And
// the two outputs must differ: the corpus is what the optimization changes.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { explore } from '../src/explore.js'
import { mismatches, shadow } from '../src/rules.js'
import { compileForTest } from '../src/transform.js'
import { loadAll } from './harness'

const dir = join(process.cwd(), 'packages/test/test/optimize')
/** each optimization's corpus folder (packages/test/test/optimize/<optimization>/*.qx) */
const ITEMS = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)

for (const item of ITEMS)
  describe(`${item}: the same model with and without it`, () => {
    for (const file of readdirSync(join(dir, item)).filter((f) => f.endsWith('.qx')))
      it(file, async () => {
        const path = join(dir, item, file)
        // (the harness compiles with the built compiler: a stale build would compare two equal outputs)
        const src = readFileSync(path, 'utf8')
        // (on is asked for: a never-written state stays a signal in a recording build by default, D279)
        // ((f)'s whole-program input, plan.json: what `qatjs compress` passes this file)
        const plan = join(dir, item, 'plan.json')
        const deferredOf = join(dir, item, 'deferred.json')
        const staticsOf = join(dir, item, 'statics.json')
        const whole = { ...(existsSync(plan) ? { staticProps: JSON.parse(readFileSync(plan, 'utf8'))[file] } : {}), ...(existsSync(deferredOf) ? { deferred: JSON.parse(readFileSync(deferredOf, 'utf8'))[file] } : {}), ...(existsSync(staticsOf) ? { statics: JSON.parse(readFileSync(staticsOf, 'utf8'))[file] } : {}) }
        // (10b B1: a deferred component's module loaded with the rest — the gate compares what is shown,
        // not when: a render one tick later is the same model, D286)
        const parts = existsSync(join(dir, item, 'parts')) ? readdirSync(join(dir, item, 'parts')).filter((f) => f.endsWith('.qx')).map((f) => join(dir, item, 'parts', f)) : []
        const compiled = (options = {}) => compileForTest(src, path, file, '@qatjs/test/counter', { ...whole, ...options }).code
        expect(compiled({ optimize: { [item]: true } }), 'the optimization changes this file (is packages/compiler built?)').not.toBe(compiled({ optimize: { [item]: false } }))
        const [on] = await loadAll([path, ...parts], dir, { ...whole, optimize: { [item]: true } })
        const [off] = await loadAll([path, ...parts], dir, { ...whole, optimize: { [item]: false } })
        const options = { depth: 4, budget: 120_000 }
        mismatches.length = 0
        shadow.checks = 0
        const a = await explore(on.default, { ...options, model: true })
        // (10b B6: the delta mode ran, and every result of it was checked against the chain as written — none differed)
        if (item === 'incremental') expect(shadow.checks).toBeGreaterThan(0)
        expect(mismatches).toEqual([])
        const b = await explore(off.default, { ...options, model: true })
        expect(a.stats.capped).toBe(null)
        expect(a.model!.states.length).toBeGreaterThan(0)
        expect(a.model!.edges.length).toBeGreaterThan(0)
        expect(a.model).toEqual(b.model)
      }, 180_000)
  })
