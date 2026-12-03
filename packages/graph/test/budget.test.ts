// @qatjs/graph/budget: the route budget table qatjs budget prints and the devtools Routes panel shows —
// the build's numbers from the graph (route → chunk edges, the entry's chunks, the chunks' imports)
// and report.json (sizes), the field's p75 from vitals rows in a window, and what --fail-on fails.
import { describe, expect, it } from 'vitest'
import { validate } from '@qatjs/schemas'
import { DAY, budgetCells, budgetTable, budgetText, p75, parseRows } from '@qatjs/graph/budget'

const SCHEMA = 'https://qat.dev/schema/graph/v1.json'
const graph = {
  $schema: SCHEMA,
  version: 1,
  nodes: [
    { id: 'src/routes.js#/', kind: 'route', path: '/' },
    { id: 'src/routes.js#/cart', kind: 'route', path: '/cart', budget: 5000 },
    { id: 'src/routes.js#/big', kind: 'route', path: '/big', budget: 5000 },
    { id: 'src/routes.js#/pay/**', kind: 'route', path: '/pay/**', remote: 'payments' },
    { id: 'chunk:main', kind: 'chunk', entry: true, modules: ['src/main.js'] },
    { id: 'chunk:qat', kind: 'chunk', modules: [] },
    { id: 'chunk:home', kind: 'chunk', modules: ['src/pages/home.qx'] },
    { id: 'chunk:cart', kind: 'chunk', modules: ['src/pages/cart.qx'] },
    { id: 'chunk:big', kind: 'chunk', modules: ['src/pages/big.qx'] },
    { id: 'chunk:chart', kind: 'chunk', modules: ['src/chart.js'] },
    { id: 'chunk:error', kind: 'chunk', modules: ['src/pages/error.qx'] },
  ],
  edges: [
    ['chunk:main', 'imports', 'chunk:qat'],
    ['chunk:big', 'imports', 'chunk:chart'],
    ['src/routes.js#/', 'chunk', 'chunk:home'],
    ['src/routes.js#/cart', 'chunk', 'chunk:cart'],
    ['src/routes.js#/big', 'chunk', 'chunk:big'],
  ],
}
const report = { chunks: [{ name: 'main.js', gzip: 100 }, { name: 'qat.js', gzip: 3600 }, { name: 'home.js', gzip: 1200 }, { name: 'cart.js', gzip: 600 }, { name: 'big.js', gzip: 900 }, { name: 'chart.js', gzip: 4000 }, { name: 'error.js', gzip: 300 }] }
const now = Date.UTC(2026, 9, 22)
const row = (route: string, m: Record<string, number>, ago = DAY) => ({ t: now - ago, route, ...m })
const at = (t: ReturnType<typeof budgetTable>, path: string) => t.routes.find((r) => r.path === path)!

describe('build numbers: the initial set from the graph, sizes from report.json, the limit from the route', () => {
  const t = budgetTable({ graph, report, now })
  it('a route is its chunks, what they import and the entry chunks with theirs', () => {
    expect(at(t, '/').build).toEqual({ gzip: 100 + 3600 + 1200, limit: null, chunks: 3 })
    expect(at(t, '/cart').build).toEqual({ gzip: 100 + 3600 + 600, limit: 5000, chunks: 3 })
    expect(at(t, '/big').build).toEqual({ gzip: 100 + 3600 + 900 + 4000, limit: 5000, chunks: 4 })
  })
  it('a remote route has no chunks of this build: build kB is —', () => {
    expect(at(t, '/pay/**').build).toEqual({ gzip: null, limit: null, chunks: 0 })
    expect(budgetCells(t).rows.find((r) => r[0] === '/pay/**')!.slice(1, 3)).toEqual(['—', '—'])
  })
  it('status: over its limit, within it, or nothing to compare', () => {
    expect(at(t, '/big').status).toEqual({ build: 'over', field: null, over: ['build'] })
    expect(at(t, '/cart').status).toEqual({ build: 'ok', field: null, over: [] })
    expect(at(t, '/').status).toEqual({ build: null, field: null, over: [] })
    const cells = budgetCells(t).rows
    expect(cells.map((r) => r[7])).toEqual(['—', 'ok', 'over: build', '—'])
  })
  it('chunks that import each other: each route counts the whole circle (D367)', () => {
    const circle = {
      $schema: SCHEMA,
      version: 1,
      nodes: [
        { id: 'r#/a', kind: 'route', path: '/a' },
        { id: 'r#/b', kind: 'route', path: '/b' },
        ...['a', 'b', 'c'].map((n) => ({ id: 'chunk:' + n, kind: 'chunk', modules: [] })),
      ],
      edges: [
        ['chunk:a', 'imports', 'chunk:b'],
        ['chunk:b', 'imports', 'chunk:a'],
        ['chunk:a', 'imports', 'chunk:c'],
        ['r#/a', 'chunk', 'chunk:a'],
        ['r#/b', 'chunk', 'chunk:b'],
      ],
    }
    const c = budgetTable({ graph: circle, report: { chunks: ['a', 'b', 'c'].map((n) => ({ name: n + '.js', gzip: 100 })) }, now })
    expect([at(c, '/a').build, at(c, '/b').build]).toEqual([{ gzip: 300, limit: null, chunks: 3 }, { gzip: 300, limit: null, chunks: 3 }])
  })
  it('without report.json the sizes are 0, never invented', () => {
    expect(at(budgetTable({ graph, now }), '/').build.gzip).toBe(0)
  })
})

describe('field numbers: p75 per metric over the window', () => {
  it('p75 is the nearest rank', () => {
    expect(p75([])).toBeNull()
    expect(p75([5])).toBe(5)
    expect(p75([1, 2, 3, 4])).toBe(3)
    expect(p75([4, 1, 3, 2, 5, 6, 7, 8])).toBe(6)
  })
  const rows = [
    row('/', { LCP: 1000, INP: 50, CLS: 0.01 }),
    row('/', { LCP: 2000, INP: 80 }),
    row('/', { LCP: 3000, CLS: 0.3 }),
    row('/', { LCP: 1500 }),
    // (outside the window, without a time, unreadable: skipped)
    row('/', { LCP: 99999 }, 40 * DAY),
    { route: '/', LCP: 99999 },
    { LCP: 1 } as any,
    row('/cart', { INP: 500 }),
    row('/old', { LCP: 1 }),
  ]
  const t = budgetTable({ graph, report, rows, now, window: 28 * DAY })
  it('each metric over the rows that have it', () => {
    expect(at(t, '/').field).toEqual({ samples: 4, LCP: 2000, INP: 80, CLS: 0.3 })
    expect(at(t, '/cart').field).toEqual({ samples: 1, LCP: null, INP: 500, CLS: null })
  })
  it('over a target: the metrics named; under: ok', () => {
    expect(at(t, '/').status).toEqual({ build: null, field: 'over', over: ['CLS'] })
    expect(at(t, '/cart').status).toEqual({ build: 'ok', field: 'over', over: ['INP'] })
    expect(budgetTable({ graph, report, rows, now, targets: { CLS: 0.5, INP: 600 } }).routes.map((r) => r.status.field)).toEqual(['ok', 'ok', null, null])
  })
  it('rows outside the window or unreadable are counted, routes the build lacks listed', () => {
    expect(t.skipped).toBe(3)
    expect(t.unmatched).toEqual([{ route: '/old', samples: 1 }])
    expect(budgetText(t)).toMatch(/field: 5 visits in the last 28 days, 3 rows outside the window or unreadable\nfield routes the build does not have: \/old \(1\)/)
  })
  it('the cells: seconds over 1000 ms, CLS to two places', () => {
    expect(budgetCells(t).rows[0]).toEqual(['/', '4.90', '—', '2.00 s', '80 ms', '0.30', '2.50 s · 200 ms · 0.1', 'over: CLS'])
    expect(budgetCells(t).head).toEqual(['route', 'build kB', 'limit', 'p75 LCP', 'p75 INP', 'p75 CLS', 'target', 'status'])
  })
})

describe('missing field data is — and never fails', () => {
  it('no rows at all (no endpoint, or it could not be read)', () => {
    const t = budgetTable({ graph, report, rows: null, now, failOn: 'field' })
    expect(t.field).toBe('missing')
    expect(t.routes.every((r) => r.field.LCP === null && r.field.INP === null && r.field.CLS === null && r.field.samples === 0)).toBe(true)
    expect(t.failed).toEqual([])
    expect(budgetText(t)).toMatch(/field: no data \(no endpoint: --endpoint or package\.json#qat\.vitals\): p75 columns are —/)
    expect(budgetText({ ...t, source: 'https://x.example/vitals' })).toMatch(/no data from https:\/\/x\.example\/vitals/)
  })
  it('a route nobody visited, a metric no browser reported', () => {
    const t = budgetTable({ graph, report, rows: [row('/', { INP: 90 })], now, failOn: 'both' })
    expect(at(t, '/').field).toEqual({ samples: 1, LCP: null, INP: 90, CLS: null })
    expect(at(t, '/cart').field.samples).toBe(0)
    expect(budgetCells(t).rows[0].slice(3, 6)).toEqual(['—', '90 ms', '—'])
    // (/big is over its build limit: both fails on build, never on the absent field)
    expect(t.failed).toEqual(['build'])
  })
})

describe('--fail-on', () => {
  const rows = [row('/', { LCP: 4000 })]
  const failed = (failOn: any, r: any = rows) => budgetTable({ graph, report, rows: r, now, failOn }).failed
  it('build: a route over its limit', () => {
    expect(failed('build')).toEqual(['build'])
    const fits = { ...graph, nodes: graph.nodes.map((n) => (n.id.endsWith('/big') ? { ...n, budget: 99999 } : n)) }
    expect(budgetTable({ graph: fits, report, rows, now, failOn: 'build' }).failed).toEqual([])
  })
  it('field: a p75 over its target', () => {
    expect(failed('field')).toEqual(['field'])
    expect(failed('field', [row('/', { LCP: 100 })])).toEqual([])
  })
  it('both: either', () => {
    expect(failed('both')).toEqual(['build', 'field'])
    expect(failed('both', [])).toEqual(['build'])
  })
  it('none: reports only', () => expect(failed(null)).toEqual([]))
  it('the text names what failed', () => expect(budgetText(budgetTable({ graph, report, rows, now, failOn: 'both' }))).toMatch(/--fail-on: build over budget \(\/big\)\n--fail-on: field over budget \(\/\)/))
})

describe('the output', () => {
  it('is schema budget v1, every case', () => {
    for (const t of [budgetTable({ graph, now }), budgetTable({ graph, report, rows: [row('/', { LCP: 1, INP: 2, CLS: 0 })], now, failOn: 'both', source: 'v.ndjson' })]) {
      expect(t.$schema).toBe('https://qat.dev/schema/budget/v1.json')
      expect(t.version).toBe(1)
      expect(validate(JSON.parse(JSON.stringify(t)))).toEqual([])
    }
  })
  it('rows: NDJSON or a JSON array; junk lines dropped', () => {
    expect(parseRows('{"t":1,"route":"/"}\n\nnot json\n{"t":2,"route":"/a","LCP":3}\n')).toEqual([{ t: 1, route: '/' }, { t: 2, route: '/a', LCP: 3 }])
    expect(parseRows('[{"t":1,"route":"/"}, 3]')).toEqual([{ t: 1, route: '/' }])
    expect(parseRows('')).toEqual([])
  })
})
