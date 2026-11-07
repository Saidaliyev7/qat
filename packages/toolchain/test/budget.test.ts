// `qatjs budget` (Phase 8 B4) with the real CLI on a copy of examples/shop with two page budgets:
// the build numbers are compress's (report.json's route sizes, through graph.json's route → chunk
// edges), the field comes from a file or a local endpoint (127.0.0.1: nothing leaves the machine),
// missing field data is — and exits 0, and --fail-on build|field|both set the exit code.
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { validate } from '@qatjs/schemas'
import { budgetTable, parseTargets, parseWindow } from '../src/budget.js'

const repo = join(import.meta.dirname, '../../..')
const bin = join(import.meta.dirname, '../bin/qatjs.js')
const out = join(import.meta.dirname, '.out/budget')
const shop = join(out, 'shop')
/** the CLI, without blocking this process (the local endpoint answers from it) */
const run = (args: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((done) => {
    execFile(process.execPath, [bin, 'budget', shop, ...args], { encoding: 'utf8' }, (e, stdout, stderr) => done({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, out: stdout, err: stderr }))
  })
const NOW = Date.now()
const rows = (list: [string, Record<string, number>][]) => list.map(([route, m]) => JSON.stringify({ t: NOW - 3_600_000, route, ...m })).join('\n') + '\n'
/** the field file: `/` fast, `/cart` slow to paint */
const FIELD = rows([
  ['/', { LCP: 1200, INP: 60, CLS: 0.01 }],
  ['/', { LCP: 1400, INP: 80, CLS: 0.02 }],
  ['/cart', { LCP: 4100, INP: 90 }],
  ['/cart', { LCP: 3900 }],
])
const GOOD = rows([['/', { LCP: 1200, INP: 60, CLS: 0.01 }]])

let server: ReturnType<typeof createServer>
let endpoint = ''
const asked: string[] = []

beforeAll(async () => {
  rmSync(shop, { recursive: true, force: true })
  // (not what other tests write and remove meanwhile — dist-* and build/ outputs, .qat-* work dirs (the
  // determinism test's), node_modules/.qat's caches —
  // which a copy trips over half-deleted, ENOENT; node_modules is copied below, its links made absolute)
  cpSync(join(repo, 'examples/shop'), shop, { recursive: true, filter: (s) => !/[\\/](dist|dist-[^\\/]*|build|node_modules|test-results|playwright-report|\.out|\.qat[^\\/]*|e2e)$/.test(s) })
  rmSync(join(shop, 'node_modules'), { recursive: true, force: true })
  // (links made absolute: as written, `../../../../packages/x` points nowhere from the copy, and
  // compress now stops on an import nothing resolves — the build had left them bare, 14 D)
  cpSync(join(repo, 'examples/shop/node_modules'), join(shop, 'node_modules'), { recursive: true, verbatimSymlinks: false, filter: (s) => !/[\\/]\.qat$/.test(s) })
  // (two budgets: /cart's generous, /contact's just under its size until the test lowers it)
  const routes = join(shop, 'src/routes.js')
  writeFileSync(routes, readFileSync(routes, 'utf8').replace("page('./pages/cart.tsx')", "page('./pages/cart.tsx', { budget: '30kb' })").replace("page('./pages/contact.qx', { mode: 'client' })", "page('./pages/contact.qx', { mode: 'client', budget: '30kb' })"))
  execFileSync(process.execPath, [bin, 'compress', shop], { stdio: 'pipe' })
  writeFileSync(join(shop, 'vitals.ndjson'), FIELD)
  writeFileSync(join(shop, 'good.ndjson'), GOOD)
  server = createServer((req, res) => {
    asked.push(req.url ?? '')
    if (req.url?.startsWith('/vitals')) return res.writeHead(200, { 'content-type': 'application/x-ndjson' }).end(FIELD)
    res.writeHead(500).end()
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const a = server.address()
  endpoint = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`
}, 120_000)
afterAll(() => server?.close())

const json = async (args: string[]) => {
  const r = (await run([...args, '--json']))
  return { ...r, table: JSON.parse(r.out) }
}
const routeOf = (t: any, path: string) => t.routes.find((r: any) => r.path === path)

describe('qatjs budget', { timeout: 30_000 }, () => {
  it('build only: every route with its initial JS, the same sizes as report.json, its limit; field —', async () => {
    const r = (await run([]))
    expect(r.code).toBe(0)
    expect(r.out.split('\n')[0]).toMatch(/^route\s+build kB\s+limit\s+p75 LCP\s+p75 INP\s+p75 CLS\s+target\s+status$/)
    expect(r.out).toMatch(/^\/cart\s+[\d.]+\s+30\.00\s+—\s+—\s+—\s+2\.50 s · 200 ms · 0\.1\s+ok$/m)
    expect(r.out).toMatch(/field: no data \(no endpoint: --endpoint or package\.json#qat\.vitals\)/)
    const { table } = (await json([]))
    const report = JSON.parse(readFileSync(join(shop, 'dist/report.json'), 'utf8'))
    for (const rr of report.routes) expect(routeOf(table, rr.path).build.gzip).toBe(rr.gzip)
    expect(routeOf(table, '/cart').build.limit).toBe(30000)
    expect(validate(table)).toEqual([])
  })
  it('field only: p75 per route from a file, with no limits', async () => {
    const { code, table } = (await json(['--endpoint', 'vitals.ndjson']))
    expect(code).toBe(0)
    expect(table.field).toBe('ok')
    expect(routeOf(table, '/').field).toEqual({ samples: 2, LCP: 1400, INP: 80, CLS: 0.02 })
    expect(routeOf(table, '/').status).toEqual({ build: null, field: 'ok', over: [] })
    expect(routeOf(table, '/products').field.samples).toBe(0)
  })
  it('both: build and field in one row, from a local endpoint (the window passed as ?since)', async () => {
    asked.length = 0
    const r = (await run(['--endpoint', endpoint + '/vitals', '--window', '7d']))
    expect(r.code).toBe(0)
    expect(r.out).toMatch(/^\/cart\s+[\d.]+\s+30\.00\s+4\.10 s\s+90 ms\s+—\s+2\.50 s · 200 ms · 0\.1\s+over: LCP$/m)
    expect(r.out).toMatch(new RegExp(`field: 4 visits in the last 7 days from ${endpoint.replace(/\./g, '\\.')}/vitals`))
    expect(asked).toHaveLength(1)
    const since = Number(new URL(asked[0], 'http://x').searchParams.get('since'))
    expect(Math.abs(Date.now() - 7 * 86_400_000 - since)).toBeLessThan(60_000)
  })
  it('missing data: an endpoint that cannot be read warns, shows —, and never fails', async () => {
    for (const e of [endpoint + '/broken', 'http://127.0.0.1:1/vitals', 'nope.ndjson']) {
      const r = (await run(['--endpoint', e, '--fail-on', 'field']))
      expect(r.code).toBe(0)
      expect(r.err).toMatch(/qatjs budget: field data unavailable/)
      expect(r.out).toMatch(/field: no data from /)
    }
  })
  it('--fail-on build: exit 1 only when a route is over its limit', async () => {
    expect((await run(['--fail-on', 'build'])).code).toBe(0)
    const routes = join(shop, 'src/routes.js')
    const text = readFileSync(routes, 'utf8')
    try {
      // (contact's limit under its size: compress itself refuses the build, so the graph says it before)
      writeFileSync(routes, text.replace("mode: 'client', budget: '30kb'", "mode: 'client', budget: '1kb'"))
      spawnSync(process.execPath, [bin, 'compress', shop], { stdio: 'pipe' })
      const r = (await run(['--fail-on', 'build']))
      expect(r.code).toBe(1)
      expect(r.out).toMatch(/^\/contact\s+[\d.]+\s+1\.00\s.*over: build$/m)
      expect(r.out).toMatch(/--fail-on: build over budget \(\/contact\)/)
      expect((await run(['--fail-on', 'field', '--endpoint', 'good.ndjson'])).code).toBe(0)
    } finally {
      writeFileSync(routes, text)
      execFileSync(process.execPath, [bin, 'compress', shop], { stdio: 'pipe' })
    }
  }, 60_000)
  it('--fail-on field: exit 1 when a p75 is over its target; --target moves it', async () => {
    expect((await run(['--fail-on', 'field', '--endpoint', 'vitals.ndjson'])).code).toBe(1)
    expect((await run(['--fail-on', 'field', '--endpoint', 'good.ndjson'])).code).toBe(0)
    expect((await run(['--fail-on', 'field', '--endpoint', 'vitals.ndjson', '--target', 'LCP=5000'])).code).toBe(0)
    // (build over budget does not fail field)
    expect((await run(['--fail-on', 'build', '--endpoint', 'vitals.ndjson'])).code).toBe(0)
  })
  it('--fail-on both: either fails; --json carries what failed', async () => {
    const { code, table } = (await json(['--fail-on', 'both', '--endpoint', 'vitals.ndjson']))
    expect(code).toBe(1)
    expect(table.failed).toEqual(['field'])
    expect(validate(table)).toEqual([])
    expect((await run(['--fail-on', 'both', '--endpoint', 'good.ndjson'])).code).toBe(0)
  })
  it('usage: a bad --fail-on, window or target, or no build, exits 2', async () => {
    expect((await run(['--fail-on', 'size'])).code).toBe(2)
    expect((await run(['--window', 'soon'])).code).toBe(2)
    expect((await run(['--target', 'FID=1'])).code).toBe(2)
    const r = spawnSync(process.execPath, [bin, 'budget', join(out, 'nowhere')], { encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/run qatjs compress first/)
  })
  it("the devtools seam: budgetTable({ root }) gives the Routes panel the same rows (qatjs dev's /@qatjs/budget)", async () => {
    const rows = await budgetTable({ root: shop, endpoint: 'vitals.ndjson' })
    const cart = rows!.find((r) => r.route === '/cart')!
    expect(cart).toMatchObject({ build: expect.any(Number), limit: 30000, lcp: 4100, inp: 90, cls: null, target: '2.50 s · 200 ms · 0.1', status: 'over', over: ['LCP'] })
    expect(rows!.find((r) => r.route === '/products')!.status).toBe('—')
    expect(await budgetTable({ root: join(out, 'nowhere') })).toBeNull()
  })
  it('windows and targets as flags', async () => {
    expect(parseWindow(undefined)).toBe(28 * 86_400_000)
    expect(parseWindow('12h')).toBe(12 * 3_600_000)
    expect(parseWindow('2w')).toBe(14 * 86_400_000)
    expect(parseWindow('1500')).toBe(1500)
    expect(parseTargets('LCP=2000,CLS=0.05')).toEqual({ LCP: 2000, CLS: 0.05 })
  })
})

// package.json#qat.vitals = { endpoint, window } (D207): read by qatjs budget and qatjs dev's
// /@qatjs/budget; the endpoint is the app's own (a file, a path on the app's server, or a URL on
// qat.site's origin); another origin is QX-VITALS-FOREIGN-ENDPOINT in check, budget and dev, and
// one from package.json is never contacted. (Every server here is 127.0.0.1.)
describe('package.json#qat.vitals', { timeout: 60_000 }, () => {
  const pkgFile = () => join(shop, 'package.json')
  /** run `fn` with package.json#qat set to `qat`, then put package.json back */
  const withKey = async (qat: Record<string, unknown>, fn: () => Promise<void>) => {
    const text = readFileSync(pkgFile(), 'utf8')
    const pkg = JSON.parse(text)
    writeFileSync(pkgFile(), JSON.stringify({ ...pkg, qat: { ...pkg.qat, ...qat } }, null, 2) + '\n')
    try {
      await fn()
    } finally {
      writeFileSync(pkgFile(), text)
    }
  }
  const check = () => JSON.parse(spawnSync(process.execPath, [bin, 'check', shop, '--json', '--no-types'], { encoding: 'utf8', maxBuffer: 64 << 20 }).stdout).diagnostics.filter((d: any) => d.file === 'package.json')

  it('relative: a local file of rows, and its window', async () => {
    await withKey({ vitals: { endpoint: 'vitals.ndjson', window: '7d' } }, async () => {
      const r = await run([])
      expect(r.code).toBe(0)
      expect(r.err).not.toMatch(/QX-VITALS/)
      expect(r.out).toMatch(/field: 4 visits in the last 7 days from vitals\.ndjson/)
      expect(check()).toEqual([])
    })
  })

  it('relative: a path on the app’s server, read from package.json#qat.site’s origin (the window as ?since)', async () => {
    await withKey({ site: endpoint + '/', vitals: { endpoint: '/vitals', window: '2w' } }, async () => {
      asked.length = 0
      const { code, table } = await json([])
      expect(code).toBe(0)
      expect(table.source).toBe('/vitals')
      expect(routeOf(table, '/cart').field).toMatchObject({ samples: 2, LCP: 4100 })
      expect(asked).toHaveLength(1)
      expect(Math.abs(Date.now() - 14 * 86_400_000 - Number(new URL(asked[0], 'http://x').searchParams.get('since')))).toBeLessThan(60_000)
      expect(check()).toEqual([])
    })
    // (no site to read a path from: — with why, never a failure)
    await withKey({ vitals: { endpoint: '/vitals' } }, async () => {
      const r = await run(['--fail-on', 'field'])
      expect(r.code).toBe(0)
      expect(r.err).toMatch(/\/vitals: a path on the app's server: set package\.json#qat\.site/)
    })
  })

  it('same-origin: an absolute URL on the site’s origin is read, with no warning', async () => {
    await withKey({ site: endpoint + '/shop/', vitals: { endpoint: endpoint + '/vitals' } }, async () => {
      asked.length = 0
      const r = await run([])
      expect(r.code).toBe(0)
      expect(r.err).not.toMatch(/QX-VITALS/)
      expect(r.out).toMatch(/field: 4 visits in the last 28 days/)
      expect(asked).toHaveLength(1)
      expect(check()).toEqual([])
    })
  })

  it('foreign: QX-VITALS-FOREIGN-ENDPOINT in qatjs check and qatjs budget, and the endpoint is never contacted', async () => {
    // (the "foreign" server is this test's own, on 127.0.0.1, under another origin than the site's)
    await withKey({ site: 'https://shop.example/', vitals: { endpoint: endpoint + '/vitals', window: '7d' } }, async () => {
      asked.length = 0
      const r = await run(['--fail-on', 'field'])
      expect(r.code).toBe(0)
      expect(r.err).toMatch(/qatjs budget: warning QX-VITALS-FOREIGN-ENDPOINT: the vitals endpoint http:\/\/127\.0\.0\.1:\d+\/vitals is on another origin \(http:\/\/127\.0\.0\.1:\d+\) than the app's \(https:\/\/shop\.example/)
      expect(r.out).toMatch(/field: no data from /)
      expect(asked).toEqual([])
      const [d] = check()
      expect(d).toMatchObject({ file: 'package.json', code: 'QX-VITALS-FOREIGN-ENDPOINT', severity: 'warning' })
      // (at the endpoint key)
      expect(readFileSync(pkgFile(), 'utf8').split('\n')[d.line - 1]).toMatch(/"endpoint"/)
    })
    // (no site: any absolute URL is another origin than the app's own)
    await withKey({ vitals: { endpoint: 'https://collector.example/vitals' } }, async () => {
      expect(check().map((d: any) => d.code)).toEqual(['QX-VITALS-FOREIGN-ENDPOINT'])
    })
    // (a key of the wrong shape is an error in check and a usage error in budget)
    await withKey({ vitals: { url: '/vitals' } }, async () => {
      expect(check().map((d: any) => [d.code, d.severity])).toEqual([['QX-VITALS-CONFIG', 'error']])
      expect((await run([])).code).toBe(2)
    })
  })

  it('the flags override the key: --endpoint (read as asked, with the warning when foreign) and --window', async () => {
    await withKey({ site: 'https://shop.example/', vitals: { endpoint: endpoint + '/vitals', window: '1h' } }, async () => {
      // (the key's foreign endpoint is not used: the flag's file is)
      asked.length = 0
      const a = await run(['--endpoint', 'vitals.ndjson', '--window', '7d'])
      expect(a.err).not.toMatch(/QX-VITALS/)
      expect(a.out).toMatch(/field: 4 visits in the last 7 days from vitals\.ndjson/)
      expect(asked).toEqual([])
      // (the key's window when no --window: the rows are an hour old, so 1h holds none of them)
      expect((await run(['--endpoint', 'vitals.ndjson'])).out).toMatch(/4 rows outside the window/)
      // (a foreign --endpoint is read, since it was asked for, and warned about)
      const b = await run(['--endpoint', endpoint + '/vitals', '--window', '7d'])
      expect(b.err).toMatch(/warning QX-VITALS-FOREIGN-ENDPOINT/)
      expect(b.out).toMatch(/field: 4 visits/)
      expect(asked).toHaveLength(1)
    })
  })

  it('qatjs dev: /@qatjs/budget serves the panel field data from the key — a local NDJSON fixture, and a path through --proxy', async () => {
    const { dev } = await import('../src/dev.js')
    await withKey({ vitals: { endpoint: 'vitals.ndjson', window: '7d' } }, async () => {
      const s = await dev({ root: shop, port: 0, devtools: true, log: null })
      try {
        const r = await (await fetch(s.url + '/@qatjs/budget')).json()
        expect(r).toMatchObject({ source: 'vitals.ndjson', samples: 4, error: null, warnings: [] })
        expect(r.rows.find((x: any) => x.route === '/cart')).toMatchObject({ lcp: 4100, inp: 90, status: 'over', over: ['LCP'] })
        expect(r.rows.find((x: any) => x.route === '/')).toMatchObject({ lcp: 1400, inp: 80, cls: 0.02 })
      } finally {
        await s.close()
      }
    })
    await withKey({ vitals: { endpoint: '/vitals' } }, async () => {
      asked.length = 0
      const s = await dev({ root: shop, port: 0, devtools: true, log: null, proxy: [`/vitals=${endpoint}`] })
      try {
        const r = await (await fetch(s.url + '/@qatjs/budget')).json()
        expect(r).toMatchObject({ source: '/vitals', samples: 4, error: null, warnings: [] })
        expect(asked).toHaveLength(1)
      } finally {
        await s.close()
      }
    })
    // (foreign: the warning, in the log at start and in the panel's data; nothing is contacted)
    await withKey({ vitals: { endpoint: endpoint + '/vitals' } }, async () => {
      asked.length = 0
      const logs: string[] = []
      const s = await dev({ root: shop, port: 0, devtools: true, log: (l: string) => logs.push(l) })
      try {
        const r = await (await fetch(s.url + '/@qatjs/budget')).json()
        expect(r.warnings.map((w: any) => w.code)).toEqual(['QX-VITALS-FOREIGN-ENDPOINT'])
        expect(r.samples).toBe(0)
        expect(asked).toEqual([])
        await expect.poll(() => logs.join('\n')).toMatch(/package\.json:\d+:\d+ warning QX-VITALS-FOREIGN-ENDPOINT/)
      } finally {
        await s.close()
      }
    })
  })
})
