// `qatjs compress` (main spec §9): the shop's production build — route chunks, the shared qat chunk,
// hashes, the preload manifest, CSS extracted (the entry's inlined), env, dev code stripped (the HMR
// runtime is 0 B of dist/), source maps; and a generated 10k-line app under the TS-phase budget (5 s).
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { limit, median, samples } from '../../../scripts/ci/perf.mjs'
import { compress } from '../src/compress.js'

const shop = join(process.cwd(), 'examples/shop')
const out = '.out/compress-shop'
const dist = join(shop, out)
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))
let r: Awaited<ReturnType<typeof compress>>

beforeAll(async () => {
  writeFileSync(join(shop, '.env.production'), 'PUBLIC_BUILD=prod-build\nSECRET_TOKEN=never-in-dist\n')
  try {
    r = await compress({ root: shop, out, log: null })
  } finally {
    rmSync(join(shop, '.env.production'))
  }
}, 30_000)

describe('qatjs compress on examples/shop', () => {
  it('every page() is its own chunk; what every route needs of qat and @qatjs/* is one chunk, the rest goes with the routes that use it', () => {
    const routes = r.chunks.filter((c) => c.route?.includes('pages/')).map((c) => c.route)
    expect(routes).toEqual(expect.arrayContaining(['src/pages/home.qx', 'src/pages/cart.tsx', 'src/pages/checkout.qx', 'src/pages/products/detail.qx', 'src/pages/products/list.qx']))
    const shared = r.chunks.find((c) => c.file.startsWith('qat-') && c.packages.includes('@qatjs/core'))!
    expect(shared.packages).toEqual(expect.arrayContaining(['@qatjs/core', '@qatjs/router', '@qatjs/store']))
    // (exact route sets: @qatjs/form only for the two routes with a form, never in the initial chunk)
    expect(shared.packages).not.toContain('@qatjs/form')
    const form = r.chunks.find((c) => c.file.startsWith('form-'))!
    expect(form.packages).toEqual(['@qatjs/form'])
    const sets = Object.fromEntries(r.report.routes.map((x: any) => [x.path, x.chunks]))
    expect(sets['/checkout']).toContain('form.js')
    expect(sets['/contact']).toContain('form.js')
    expect(sets['/']).not.toContain('form.js')
    // (an opt-in entry, @qatjs/form/offline, is merged into the one page that imports it)
    // (@qatjs/ui's az loader rides with the route whose copied qat/ui component reads its words — the
    // checkout's <Field>, 9c B1 — and the words themselves are a chunk of their own, loaded on an az
    // page only: 10b B1, D284)
    for (const c of r.chunks.filter((c) => c !== shared && c !== form && c.route !== 'src/pages/contact.qx' && c.packages.some((p) => p !== '@qatjs/ui'))) expect(c.packages.filter((p) => p !== '@qatjs/ui').length).toBe(1)
    expect(r.chunks.filter((c) => c.packages.length === 1 && c.packages[0] === '@qatjs/ui').map((c) => c.file.replace(/-[\w-]{8}\.js$/, ''))).toContain('az')
    const contact = readFileSync(join(dist, 'assets', r.chunks.find((c) => c.route === 'src/pages/contact.qx')!.file), 'utf8')
    expect(contact).toContain('qat-form') // the offline queue
    expect(readFileSync(join(dist, 'assets', shared.file), 'utf8')).not.toContain('qat-form')
  })

  it('file names carry content hashes; the manifest lists each chunk with its imports and CSS', () => {
    for (const c of r.chunks) expect(c.file).toMatch(/-[\w-]{8}\.js$/)
    const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'))
    expect(manifest['src/main.js'].file).toMatch(/^assets\/main-[\w-]{8}\.js$/)
    expect(manifest['src/pages/home.qx'].css).toMatch(/^assets\/home-[\w-]{8}\.css$/)
    expect(manifest['src/main.js'].imports).toEqual(expect.arrayContaining([expect.stringMatching(/^assets\/qat-/)]))
  })

  it('index.html: the hashed entry, modulepreload for its imports, the entry CSS inlined, a small global sheet in the page', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8')
    expect(html).toMatch(/<script type="module" src="\/assets\/main-[\w-]{8}\.js" integrity="sha384-[\w+\/=]+"><\/script>/)
    expect(html).toMatch(/<link rel="modulepreload" href="\/assets\/qat-[\w-]{8}\.js" integrity="sha384-[\w+\/=]+">/)
    // (the shop's global.css is 2 kB: written into the page, not one more request before the first paint — D362)
    expect(html).not.toMatch(/rel="stylesheet"/)
    expect(readdirSync(join(dist, 'assets')).filter((f) => /^global-.*\.css$/.test(f))).toEqual([])
    expect(html).not.toContain('/src/')
  })

  it('a lazy chunk loads its own extracted CSS; CSS is minified', () => {
    const home = r.chunks.find((c) => c.route === 'src/pages/home.qx')!
    const css = readFileSync(join(dist, home.css!), 'utf8')
    expect(css).toMatch(/\[q-[\w]+\]/)
    expect(css).not.toContain('\n  ')
    expect(readFileSync(join(dist, 'assets', home.file), 'utf8')).toContain('./' + home.css!.split('/').pop())
  })

  it('the initial route’s JS is ≤ 15 kB gzip (Phase 4 DoD)', () => {
    expect(r.initial).toBeLessThanOrEqual(15_000)
  })

  it('dev code is stripped: the HMR runtime and the router’s dev hook are 0 B of dist/', () => {
    const js = files(dist).filter((f) => f.endsWith('.js')).map((f) => readFileSync(f, 'utf8')).join('\n')
    // (and the await attribution: src/api.js's awaits are instrumented in dev and --report only, 9c B1)
    for (const s of ['/@qatjs/hmr.js', 'hot.c(', 'hot.s(', '__qat_hot', '__qat_dev', '_hot$css', 'qat.hot', 'import.meta.env', '__qat_pair', 'hot.w(', 'hot.k(']) expect(js).not.toContain(s)
    // (and the checkout's invariant() rules, with @qatjs/core/invariant, and nothing of qat/test: 9c B6)
    expect(readFileSync(join(process.cwd(), 'examples/shop/src/pages/checkout.qx'), 'utf8')).toContain('invariant(placing <= 1')
    for (const s of ['__qat_invariant', 'QX-INVARIANT', 'one order at a time', '@qatjs/core/invariant', '@qatjs/test', '__qat_h(', 'qatHandler', '__qat_graph']) expect([s, js.includes(s)]).toEqual([s, false])
  })

  it('env: public variables are inlined; others never reach dist/', () => {
    const all = files(dist).map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(all).not.toContain('never-in-dist')
    expect(all).not.toContain('SECRET_TOKEN')
  })

  it('no source maps unless asked', () => {
    expect(files(dist).filter((f) => f.endsWith('.map'))).toEqual([])
  })
})

describe('qatjs compress --sourcemap', () => {
  it('--sourcemap writes maps and links them; --sourcemap hidden writes them without the link', async () => {
    await compress({ root: shop, out: '.out/compress-map', sourcemap: true, log: null })
    const linked = files(join(shop, '.out/compress-map/assets')).filter((f) => f.endsWith('.js'))
    expect(linked.every((f) => existsSync(f + '.map'))).toBe(true)
    expect(readFileSync(linked[0], 'utf8')).toMatch(/\/\/# sourceMappingURL=[\w.-]+\.map\s*$/)
    const map = JSON.parse(readFileSync(linked.find((f) => /home-/.test(f))! + '.map', 'utf8'))
    expect(map.sources.some((s: string) => s.endsWith('src/pages/home.qx'))).toBe(true)

    await compress({ root: shop, out: '.out/compress-hidden', sourcemap: 'hidden', log: null })
    const hidden = files(join(shop, '.out/compress-hidden/assets')).filter((f) => f.endsWith('.js'))
    expect(hidden.every((f) => existsSync(f + '.map'))).toBe(true)
    for (const f of hidden) expect(readFileSync(f, 'utf8')).not.toContain('sourceMappingURL')
  }, 30_000)
})

describe('qatjs compress at scale', () => {
  it('10k lines of .qx (100 routes) in under 5 s', async () => {
    const root = join(process.cwd(), 'packages/toolchain/test/.out/big-app')
    rmSync(root, { recursive: true, force: true })
    mkdirSync(join(root, 'src/pages'), { recursive: true })
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'big', private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }))
    writeFileSync(join(root, 'index.html'), '<!doctype html><html><head></head><body><script type="module" src="/src/main.js"></script></body></html>')
    let lines = 0
    const pages = []
    for (let i = 0; i < 100; i++) {
      const rows = Array.from({ length: 20 }, (_, j) => `      <li class="row" class:on={n > ${j}}>\n        <span>{label} {n * ${j}}</span>\n        <button on:click={() => (n += ${j})}>+{${j}}</button>\n      </li>`).join('\n')
      const src = `import { shared } from '../shared.js'\n\nexport default function Page${i}({ title }: { title: string }) {\n  let n = state(${i})\n  let items = state([] as number[])\n  let label = derived(title + ' ' + shared(n))\n  effect(() => {\n    document.title = label\n  })\n  return (\n    <section class="page">\n      <h1>{label}</h1>\n      {if (n > 10)}<p>big</p>{else}<p>small</p>{/if}\n      {for (const x of items)}<i key={x}>{x}</i>{/for}\n      <ul>\n${rows}\n      </ul>\n    </section>\n  )\n}\n\n<style>\n.page { padding: ${i}px; }\n.row { display: flex; }\n.on { color: red; }\n</style>\n`
      lines += src.split('\n').length
      writeFileSync(join(root, `src/pages/p${i}.qx`), src)
      pages.push(`  () => import('./pages/p${i}.qx'),`)
    }
    writeFileSync(join(root, 'src/shared.js'), 'export const shared = (n) => `#${n}`\n')
    writeFileSync(join(root, 'src/main.js'), `import { component, render } from '@qatjs/core'\nconst pages = [\n${pages.join('\n')}\n]\nconst m = await pages[0]()\nrender(() => component(m.default, { title: 'x' }), document.body)\n`)
    expect(lines).toBeGreaterThanOrEqual(10_000)
    // (a perf gate: a full build each time — no incremental cache — its median in CI against the calibrated limit, D232)
    const times: number[] = []
    let res: any
    for (let i = 0, n = samples(1); i < n; i++) {
      const t0 = performance.now()
      res = await compress({ root, log: null, cache: false })
      times.push(performance.now() - t0)
    }
    expect(res.chunks.length).toBeGreaterThanOrEqual(101)
    const ms = median(times)
    expect(ms).toBeLessThan(limit('compress.10k-loc.ms', ms, 5000))
  }, 240_000)
})
