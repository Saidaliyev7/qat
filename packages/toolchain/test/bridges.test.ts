// Other frameworks' components in a Qat app, the toolchain's side (Phase 10 B1): which import
// sources are a framework's (bridgesOf), a local Angular component compiled for Angular's JIT as
// the Angular CLI compiles one, a package whose ESM a browser cannot load as it is (rxjs's esm5)
// bundled once in dev, a package stylesheet imported as a module, and both examples built.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { angularJit, isAngularComponent } from '../src/angular.js'
import { bridgeReport, bridgesFor, bridgesOf } from '../src/bridges.js'
import { incremental } from '../src/bundle/incremental.js'
import { markdown } from '../src/impact.js'
import { compress } from '../src/compress.js'
import { dev } from '../src/dev.js'

const repo = process.cwd()
const ex = (name: string, f = '') => join(repo, 'examples', name, f)

describe('a build’s cache knows a component by the frameworks of what it imports (D357)', () => {
  it('a .ts that becomes an Angular component while its importer stays as it was: the importer’s key is another — it gave the old compile; neither file is read while it has not changed', async () => {
    const root = join(repo, 'packages/toolchain/test/.out/bridges-key')
    rmSync(root, { recursive: true, force: true })
    mkdirSync(join(root, 'src'), { recursive: true })
    const app = join(root, 'src/app.qx')
    const widget = join(root, 'src/widget.ts')
    // (older than the two seconds within which a file's stat is not trusted)
    const old = (f: string, text: string, at: number) => (writeFileSync(f, text), utimesSync(f, at, at))
    old(app, `import { Widget } from './widget.ts'\nexport default function App() { return <Widget /> }\n`, 1_700_000_000)
    old(widget, `export const Widget = () => 'plain'\n`, 1_700_000_000)
    const build = () => {
      const inc = incremental(root)
      const r = bridgesFor(inc, app, inc.source(app)!)
      return { bridges: r, reads: inc.reads, save: () => (inc as any).cache.save?.() }
    }
    // (a file written in the last two seconds is read again, whatever its stat says)
    const settle = () => new Promise((r) => setTimeout(r, 2100))
    await settle()
    const first = build()
    expect(first.bridges).toEqual({})
    first.save()
    // (the second build reads nothing, and says the same)
    const second = build()
    expect([second.bridges, second.reads]).toEqual([{}, 0])
    old(widget, `import { Component } from '@angular/core'\n@Component({ selector: 'x-widget', template: 'ng' })\nexport class Widget {}\n`, 1_700_000_100)
    await settle()
    const third = build()
    expect([third.bridges, third.reads]).toEqual([{ './widget.ts': 'angular' }, 1])
  })
})

describe('bridgesOf: a framework from the package (its peer) or the local file', () => {
  it('a Vue package; an Angular component file; Angular Material itself is the framework’s own, never wrapped', () => {
    const vue = ex('bridge-vue', 'src/app.qx')
    expect(bridgesOf(vue, readFileSync(vue, 'utf8'))).toEqual({ '@vuepic/vue-datepicker': 'vue' })
    const ng = ex('bridge-angular', 'src/app.qx')
    expect(bridgesOf(ng, readFileSync(ng, 'utf8'))).toEqual({ './orders-table.component.ts': 'angular' })
    expect(bridgesOf(ng, `import { MatTableModule } from '@angular/material/table'\nimport { signal } from '@qatjs/core'\nimport type { X } from 'vue'`)).toEqual({})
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

describe('compress: what a bridge costs, said', () => {
  it.each([
    ['bridge-vue', 'Vue', 'src/app.qx#DatePicker', 20_000, 50_000],
    ['bridge-angular', 'Angular', 'src/app.qx#OrdersTable', 60_000, 100_000],
  ])('%s: the framework’s runtime, the component that brings it, its route (report.json and the log)', async (name, framework, component, min, max) => {
    const lines: string[] = []
    const r: any = await compress({ root: ex(name), log: (s: string) => lines.push(s) })
    const report = JSON.parse(readFileSync(join(r.outDir, 'report.json'), 'utf8'))
    const [b] = report.bridges
    expect(b).toMatchObject({ framework, components: [component], routes: ['/'], only: [] })
    expect(b.runtime).toBeGreaterThan(min)
    expect(b.runtime).toBeLessThan(max)
    expect(lines.some((l) => l.startsWith(`  bridged: ${framework} `) && l.includes(component))).toBe(true)
  }, 120_000)
  it('Angular ahead of time (D269): the runtime ≤ 100 kB gzip, and no JIT compiler in any file of the build', async () => {
    const r: any = await compress({ root: ex('bridge-angular'), log: null })
    const report = JSON.parse(readFileSync(join(r.outDir, 'report.json'), 'utf8'))
    expect(report.bridges[0].runtime).toBeLessThanOrEqual(100_000)
    // (strings only @angular/compiler has: its lexer's and parser's)
    const MARKERS = ['Unexpected character "EOF"', 'Unterminated quote', 'Invalid ICU message', 'makeBindingParser']
    const compiler = readFileSync(join(ex('bridge-angular'), 'node_modules/@angular/compiler/fesm2022/compiler.mjs'), 'utf8')
    for (const m of MARKERS) expect(compiler, m).toContain(m)
    const files = readdirSync(join(r.outDir, 'assets')).filter((f) => f.endsWith('.js'))
    for (const f of files) for (const m of MARKERS) expect(readFileSync(join(r.outDir, 'assets', f), 'utf8').includes(m), `${f}: ${m}`).toBe(false)
  }, 120_000)
  it('QX-BRIDGE-ONLY: a route page whose only interactive content is bridged (no handler of its own)', () => {
    const vue = ex('bridge-vue', 'src/app.qx')
    const compiled = new Map<string, any>([[vue, { code: 'component(DatePicker, {})', meta: { usages: [{ name: 'DatePicker' }], imports: [{ source: '@vuepic/vue-datepicker', specifiers: [{ local: 'DatePicker', imported: 'VueDatePicker' }] }] } }]])
    const chunks = [{ file: 'assets/vue.js', gzip: 30_000, packages: ['vue', '@vue/runtime-dom'] }]
    expect(bridgeReport({ compiled, chunks, routes: [{ path: '/', files: ['assets/vue.js'] }], pages: [{ path: '/', file: vue }], rel: () => 'src/app.qx' })).toEqual([{ framework: 'Vue', runtime: 30_000, components: ['src/app.qx#DatePicker'], routes: ['/'], only: ['/'] }])
    // (with a handler of its own, it is not)
    compiled.get(vue).code = "on(_button$1, 'click', add); component(DatePicker, {})"
    expect(bridgeReport({ compiled, chunks, routes: [], pages: [{ path: '/', file: vue }], rel: () => 'src/app.qx' })[0].only).toEqual([])
  })
  it('check --impact: the bridged frameworks’ runtime before and after, and their components', () => {
    const md = markdown({ base: 'main', head: 'working tree', changed: ['src/app.qx'], outside: [], files: [], routes: [], pages: [], bridges: [{ framework: 'Vue', before: null, after: 32_150, components: ['src/app.qx#DatePicker'], only: [] }] } as any)
    expect(md).toContain('| Bridged framework | Runtime | Components |')
    expect(md).toContain('| Vue | — → 32.15 kB | `src/app.qx#DatePicker` |')
  })
})

describe('qatjs check: a bridged component typed from its own types', () => {
  const run = (name: string, extra: Record<string, string>) => {
    const copy = join(repo, 'packages/toolchain/test/.out', `bridge-types-${name}`)
    rmSync(copy, { recursive: true, force: true })
    mkdirSync(copy, { recursive: true })
    for (const f of ['src', 'package.json', 'index.html']) cpSync(ex(name, f), join(copy, f), { recursive: true })
    symlinkSync(ex(name, 'node_modules'), join(copy, 'node_modules'), 'dir')
    for (const [f, t] of Object.entries(extra)) writeFileSync(join(copy, f), t)
    const r = spawnSync(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'check', copy, '--json'], { encoding: 'utf8' })
    return JSON.parse(r.stdout).diagnostics.filter((d: any) => d.code.startsWith('TS')).map((d: any) => `${d.file}:${d.line} ${d.code}`)
  }
  it('Vue: its props, events and v-model checked (a wrong value, an event it does not emit)', () => {
    expect(run('bridge-vue', {
      'src/wrong.qx': `import { VueDatePicker } from '@vuepic/vue-datepicker'\nexport default function W() {\n  let n = state(0)\n  return (\n    <div>\n      <VueDatePicker placeholder={3} />\n      <VueDatePicker on:nothing={() => n++} />\n      <VueDatePicker bind:modelValue={n} on:closed={() => n++} />\n    </div>\n  )\n}\n`,
    })).toEqual(['src/wrong.qx:6 TS2322', 'src/wrong.qx:7 TS2322'])
  }, 120_000)
  it('Angular: its inputs, outputs and models checked (a wrong input type, an output it does not have)', () => {
    expect(run('bridge-angular', {
      'src/wrong.qx': `import { OrdersTable } from './orders-table.component.ts'\nexport default function W() {\n  let picked = state('')\n  return (\n    <div>\n      <OrdersTable rows={3} />\n      <OrdersTable on:nothing={() => {}} />\n      <OrdersTable rows={[]} picked={picked} on:select={(o) => (picked = o.id)} aria-label="Orders" />\n    </div>\n  )\n}\n`,
    })).toEqual(['src/wrong.qx:6 TS2322', 'src/wrong.qx:7 TS2322'])
  }, 120_000)
})
