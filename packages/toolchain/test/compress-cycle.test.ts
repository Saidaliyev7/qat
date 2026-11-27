// The chunk plan and packages that import each other (D351). A package's modules of one route set
// are one chunk; with `pa` → `pb` → `pa/base.js` that made two chunks each importing the other, and
// a chunk is evaluated whole: `pb` ran before `pa/base.js` had, and read a binding not yet there.
// As modules the same program runs (base, then pb, then pa). Planned, then built and run in Chrome.
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium, type Browser } from 'playwright-core'
import { afterAll, describe, expect, it } from 'vitest'
import { plan, type PlanModule } from '../src/bundle/plan.js'
import { compress } from '../src/compress.js'
import { preview } from '../src/preview.js'

/** the chunks of a plan that import each other, as pairs of their modules */
function chunkCycles(list: PlanModule[]) {
  const p = plan(list)
  const unitOf = (id: string) => p.placement.get(id)!.unit
  const edges = new Map(p.units.map((u) => [u.index, new Set<number>()]))
  for (const m of list) for (const i of m.imports) if (unitOf(i) !== unitOf(m.id)) edges.get(unitOf(m.id))!.add(unitOf(i))
  // (any cycle, of any length: a walk from each chunk back to itself)
  const cyclic: string[][] = []
  for (const start of edges.keys()) {
    const seen = new Set<number>()
    const stack = [...edges.get(start)!]
    while (stack.length) {
      const u = stack.pop()!
      if (u === start) { cyclic.push(p.units[start].modules); break }
      if (seen.has(u)) continue
      seen.add(u)
      stack.push(...edges.get(u)!)
    }
  }
  return cyclic
}
const m = (id: string, size: number, imports: string[] = [], more: Partial<PlanModule> = {}): PlanModule => ({ id, size, imports, dynamicImports: [], ...more })

describe('the chunk plan: no chunk imports a chunk that imports it', () => {
  it('two packages that import each other', () => {
    expect(chunkCycles([m('e', 100, ['a1'], { entry: true }), m('a1', 4000, ['b1'], { pkg: 'A' }), m('b1', 4000, ['a2'], { pkg: 'B' }), m('a2', 500, [], { pkg: 'A' })])).toEqual([])
  })
  it('a module of the app between two modules of a package (a plugin registry the package reads)', () => {
    expect(chunkCycles([m('e', 100, ['a1'], { entry: true }), m('a1', 4000, ['x'], { pkg: 'A' }), m('x', 4000, ['a2']), m('a2', 500, [], { pkg: 'A' })])).toEqual([])
  })
  it('three packages in a ring, and a package whose modules no other stands between is still one chunk', () => {
    expect(chunkCycles([m('e', 100, ['a1'], { entry: true }), m('a1', 4000, ['b1'], { pkg: 'A' }), m('b1', 4000, ['c1'], { pkg: 'B' }), m('c1', 4000, ['a2'], { pkg: 'C' }), m('a2', 4000, [], { pkg: 'A' })])).toEqual([])
    const p = plan([m('e', 100, ['a1'], { entry: true }), m('a1', 4000, ['a2', 'b1'], { pkg: 'A' }), m('a2', 4000, [], { pkg: 'A' }), m('b1', 4000, [], { pkg: 'B' })])
    expect(p.units.map((u) => u.modules.join())).toEqual(['a1,a2', 'b1', 'e'])
  })
})

describe('built and run', () => {
  const dir = join(process.cwd(), 'packages/toolchain/test/.out/compress-cycle')
  const PAD = JSON.stringify('x'.repeat(3600))
  let server: Awaited<ReturnType<typeof preview>> | undefined
  let browser: Browser | undefined
  afterAll(async () => {
    await browser?.close()
    await server?.close()
  })
  it('pa → pb → pa/base.js: the page shows what the modules compute', async () => {
    rmSync(dir, { recursive: true, force: true })
    const files: Record<string, string> = {
      'package.json': JSON.stringify({ name: 'compress-cycle', private: true, type: 'module', dependencies: { '@qatjs/core': '*', pa: '1.0.0', pb: '1.0.0' } }),
      'index.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
      'src/main.js': "import { a } from 'pa'\ndocument.getElementById('app').textContent = a\n",
      'node_modules/pa/package.json': JSON.stringify({ name: 'pa', version: '1.0.0', type: 'module', exports: { '.': './index.js', './base.js': './base.js' } }),
      'node_modules/pa/index.js': `import { b } from 'pb'\nexport const padA = ${PAD}\nexport const a = 'a(' + b + ')' + padA.length\n`,
      'node_modules/pa/base.js': "export const base = 'base'\n",
      'node_modules/pb/package.json': JSON.stringify({ name: 'pb', version: '1.0.0', type: 'module', exports: { '.': './index.js' } }),
      // (read as the module is evaluated: what a chunk run too early cannot do)
      'node_modules/pb/index.js': `import { base } from 'pa/base.js'\nexport const padB = ${PAD}\nexport const b = 'b(' + base.toUpperCase() + ')' + padB.length\n`,
    }
    for (const [f, text] of Object.entries(files)) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
    mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
    symlinkSync(join(process.cwd(), 'packages/qat'), join(dir, 'node_modules/@qatjs/core'), 'junction')
    await compress({ root: dir, log: null })
    server = await preview({ root: dir, port: 0, log: null })
    browser = await chromium.launch({ channel: 'chrome' })
    const page = await browser.newPage()
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(server.url + '/')
    await expect.poll(() => page.locator('#app').textContent(), { timeout: 5000 }).toBe('a(b(BASE)3600)3600')
    expect(errors).toEqual([])
  }, 60_000)
})
