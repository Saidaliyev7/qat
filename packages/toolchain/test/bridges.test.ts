// Other frameworks' components in a Qat app, the toolchain's side (Phase 10 B1): which import
// sources are a framework's (bridgesOf), a local Angular component compiled for Angular's JIT as
// the Angular CLI compiles one, a package whose ESM a browser cannot load as it is (rxjs's esm5)
// bundled once in dev, a package stylesheet imported as a module, and both examples built.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { angularJit, isAngularComponent } from '../src/angular.js'
import { bridgesOf } from '../src/bridges.js'
import { compress } from '../src/compress.js'
import { dev } from '../src/dev.js'

const repo = process.cwd()
const ex = (name: string, f = '') => join(repo, 'examples', name, f)

describe('bridgesOf: a framework from the package (its peer) or the local file', () => {
  it('a Vue package; an Angular component file; Angular Material itself is the framework’s own, never wrapped', () => {
    const vue = ex('bridge-vue', 'src/app.qx')
    expect(bridgesOf(vue, readFileSync(vue, 'utf8'))).toEqual({ '@vuepic/vue-datepicker': 'vue' })
    const ng = ex('bridge-angular', 'src/app.qx')
    expect(bridgesOf(ng, readFileSync(ng, 'utf8'))).toEqual({ './orders-table.component.ts': 'angular' })
    expect(bridgesOf(ng, `import { MatTableModule } from '@angular/material/table'\nimport { signal } from 'qat'\nimport type { X } from 'vue'`)).toEqual({})
  })
})

describe('a local Angular component: compiled for JIT, as the Angular CLI does', () => {
  it('its signal inputs and outputs declared for JIT (Angular’s own transform), its decorator kept for the runtime compiler', async () => {
    const f = ex('bridge-angular', 'src/orders-table.component.ts')
    const code = readFileSync(f, 'utf8')
    expect(isAngularComponent(f, code)).toBe(true)
    const out = await angularJit(code, f, ex('bridge-angular'))
    expect(out).toContain('rows: [{ type: i0.Input, args: [{ isSignal: true, alias: "rows", required: false, transform: undefined },] }]')
    expect(out).toContain('select: [{ type: i0.Output, args: ["select",] }]')
    expect(out).not.toMatch(/\binput<|: Order\[\]/) // (types stripped)
  }, 60_000)
})

describe('dev: what the bridged packages need', () => {
  it('rxjs’s esm5 (relative imports without an extension) is bundled once; a package stylesheet is a module', async () => {
    const s = await dev({ root: ex('bridge-angular'), port: 0, hmr: false, log: () => {} } as any)
    try {
      const page = await (await fetch(new URL('/', s.url))).text()
      const map = JSON.parse(/<script type="importmap">([^<]+)<\/script>/.exec(page)![1]).imports
      expect(map.rxjs).toMatch(/^\/@deps\/rxjs\.js$/)
      const vs = await dev({ root: ex('bridge-vue'), port: 0, hmr: false, log: () => {} } as any)
      try {
        const css = await fetch(new URL('/@modules/@vuepic/vue-datepicker/dist/main.css?import', vs.url))
        expect(css.headers.get('content-type')).toMatch(/javascript/)
      } finally {
        await vs.close()
      }
    } finally {
      await s.close()
    }
  }, 120_000)
})

describe('compress: both examples build, the framework in its own chunks', () => {
  it.each([
    ['bridge-vue', /runtime-core-/, 'vue'],
    ['bridge-angular', /core-/, 'angular'],
  ])('%s', async (name, chunk) => {
    const r: any = await compress({ root: ex(name), log: null })
    const report = JSON.parse(readFileSync(join(r.outDir, 'report.json'), 'utf8'))
    expect(report.chunks.some((c: any) => chunk.test(c.file))).toBe(true)
    // (the Qat entry stays small: the framework is the bridged component's)
    expect(r.initial).toBeLessThan(8_000)
  }, 120_000)
})
