// The panel's tables from the program graph alone (and the agent's JSON): routes and their chunk
// sets, chunk sizes from report.json, the budget table and its seam, the federation map from
// graph edges, explain joined to the graph down to the failing constraint, the signals graph, and
// the lazy load of a build's route slice and chunk parts (D198).
import { describe, expect, it } from 'vitest'
import { readGraph } from '@qatjs/graph'
import { budgetTable, chunkSet, chunkTable, failingConstraint, federationMap, joinExplain, joinSignals, loadGraph, reportSizes, routeTable, samplePath, signalGraph, spanOf } from '../src/model.js'

const G = (nodes: any[], edges: any[] = []) => readGraph({ $schema: 'https://qat.dev/schema/graph/v1.json', version: 1, nodes, edges })

const shop = G(
  [
    { id: 'src/routes.js#/', kind: 'route', path: '/', span: [10, 12, 10, 83] },
    { id: 'src/routes.js#/checkout', kind: 'route', path: '/checkout', span: [34, 50, 34, 77] },
    { id: 'src/routes.js#/done', kind: 'route', path: '/done', mode: 'client', span: [36, 16, 36, 59] },
    { id: 'chunk:home', kind: 'chunk', span: [1, 1, 1, 1], modules: ['src/pages/home.qx'] },
    { id: 'chunk:checkout', kind: 'chunk', span: [1, 1, 1, 1], modules: ['src/pages/checkout.qx'] },
    { id: 'chunk:done', kind: 'chunk', span: [1, 1, 1, 1], modules: ['src/pages/done.qx'] },
    { id: 'chunk:form', kind: 'chunk', span: [1, 1, 1, 1], modules: [] },
    { id: 'chunk:qat', kind: 'chunk', span: [1, 1, 1, 1], modules: [] },
    { id: 'src/pages/checkout.qx#Checkout', kind: 'component', span: [8, 16, 33, 2] },
    { id: 'src/pages/checkout.qx#Checkout.f', kind: 'form', in: 'src/pages/checkout.qx#Checkout', span: [9, 7, 13, 5] },
    { id: 'src/pages/checkout.qx#Checkout.<button>', kind: 'dom', in: 'src/pages/checkout.qx#Checkout', tag: 'button', binds: ['disabled'], span: [31, 7, 31, 80] },
    { id: 'src/pages/checkout.qx#Checkout.qty', kind: 'state', in: 'src/pages/checkout.qx#Checkout', span: [14, 7, 14, 20] },
    { id: 'src/pages/checkout.qx#Checkout.on:click<button>', kind: 'handler', in: 'src/pages/checkout.qx#Checkout', span: [20, 3, 20, 30], writes: ['src/pages/checkout.qx#Checkout.qty'] },
  ],
  [
    ['src/routes.js#/', 'chunk', 'chunk:home'],
    ['src/routes.js#/checkout', 'chunk', 'chunk:checkout'],
    ['src/routes.js#/done', 'chunk', 'chunk:done'],
    ['chunk:home', 'imports', 'chunk:qat'],
    ['chunk:checkout', 'imports', 'chunk:qat'],
    ['chunk:checkout', 'imports', 'chunk:form'],
    ['chunk:done', 'imports', 'chunk:qat'],
    ['src/routes.js#/checkout', 'renders', 'src/pages/checkout.qx#Checkout'],
    ['src/pages/checkout.qx#Checkout.on:click<button>', 'writes', 'src/pages/checkout.qx#Checkout.qty'],
  ],
)
const report = { chunks: [{ name: 'home.js', gzip: 400 }, { name: 'checkout.js', gzip: 800 }, { name: 'done.js', gzip: 300 }, { name: 'form.js', gzip: 1200 }, { name: 'qat.js', gzip: 4000 }], routes: [{ path: '/', gzip: 4400, budget: 5000, over: false }, { path: '/checkout', gzip: 6000, budget: 5000, over: true }] }

describe('Routes', () => {
  it('a route’s chunk set: its own chunks and what they import', () => {
    expect(chunkSet(shop, 'src/routes.js#/checkout')).toEqual({ own: ['checkout'], set: ['checkout', 'form', 'qat'] })
  })

  it('the route table from the graph alone, sizes filled from report.json when there is one', () => {
    expect(routeTable(shop).map((r) => [r.path, r.mode, r.set.length, r.gzip])).toEqual([
      ['/', null, 2, null],
      ['/checkout', null, 3, null],
      ['/done', 'client', 2, null],
    ])
    const rows = routeTable(shop, reportSizes(report))
    expect(rows.find((r) => r.path === '/checkout')).toMatchObject({ gzip: 6000, renders: ['src/pages/checkout.qx#Checkout'], span: 'src/routes.js:34:50' })
  })

  it('the chunk table: modules, imports, size and the routes that load each chunk', () => {
    const t = chunkTable(shop, reportSizes(report))
    expect(t[0]).toMatchObject({ name: 'qat', gzip: 4000, routes: ['/', '/checkout', '/done'] })
    expect(t.find((c) => c.name === 'form')).toMatchObject({ gzip: 1200, routes: ['/checkout'] })
    expect(t.find((c) => c.name === 'checkout')).toMatchObject({ modules: ['src/pages/checkout.qx'], imports: ['qat', 'form'] })
  })

  it('the budget table: `qatjs budget`’s rows through the seam, else the build’s numbers', () => {
    const rows = [{ route: '/', build: 4400, limit: 5000, lcp: 1800, inp: 90, target: 'p75', status: 'ok' }]
    expect(budgetTable({ rows })).toEqual({ source: 'qatjs budget', rows })
    expect(budgetTable({ report }).rows).toEqual([
      { route: '/', build: 4400, limit: 5000, lcp: null, inp: null, target: null, status: 'ok' },
      { route: '/checkout', build: 6000, limit: 5000, lcp: null, inp: null, target: null, status: 'over' },
    ])
    expect(budgetTable({ views: { '/x': { gzip: 100, budget: null } } })).toEqual({ source: 'dev production view', rows: [{ route: '/x', build: 100, limit: null, lcp: null, inp: null, target: null, status: 'no budget' }] })
  })

  it('a concrete path to ask the production view about', () => {
    expect([samplePath('/'), samplePath('/products/:id'), samplePath('/pay/**'), samplePath('*')]).toEqual(['/', '/products/1', '/pay', '/__qat-404'])
  })
})

describe('Federation', () => {
  it('each remote, its scopes, and the shell nodes that import its exposes (graph edges)', () => {
    const g = G(
      [
        { id: 'src/routes.js#/pay/**', kind: 'route', path: '/pay/**', span: [9, 5, 9, 40] },
        { id: 'payments:qat.federate.js#./routes', kind: 'remote', remote: 'payments', span: [1, 1, 1, 1] },
        { id: 'gone:qat.federate.js#./x', kind: 'remote', remote: 'gone', span: [1, 1, 1, 1] },
      ],
      [['src/routes.js#/pay/**', 'imports', 'payments:qat.federate.js#./routes']],
    )
    const m = federationMap(g, {
      remotes: [{ name: 'payments', url: 'http://localhost:4301/qat.json', versions: { qat: '0.9.0' }, framework: 'qat', mode: 'built', exposes: ['./routes'] }],
      imports: { 'payments/./routes': 'http://localhost:4301/assets/routes-abc.js', '@qatjs/core': '/assets/qat.js' },
      scopes: { 'http://localhost:4301/': { qat: 'http://localhost:4301/assets/shared/qat.js' } },
    })
    expect(m.remotes[0].usedBy).toEqual([{ expose: './routes', from: 'src/routes.js#/pay/**', span: 'src/routes.js:9:5' }])
    expect(m.remotes[0].scopes).toEqual([{ scope: 'http://localhost:4301/', entries: [{ from: 'qat', to: 'http://localhost:4301/assets/shared/qat.js' }] }])
    expect(m.remotes[0].imports).toEqual([{ from: 'payments/./routes', to: 'http://localhost:4301/assets/routes-abc.js' }])
    expect(m.unknown).toEqual(['gone:qat.federate.js#./x'])
  })
})

describe('Explain joined to the graph', () => {
  const tree = () => ({
    element: { label: '<button.btn>', disabled: true },
    touched: [
      {
        what: 'attr:disabled',
        effect: { component: 'Checkout', id: 'src/pages/checkout.qx#Checkout' },
        reads: [
          {
            id: 'src/pages/checkout.qx#Checkout.form#0.errors.zip',
            label: 'Checkout.form#0.errors.zip',
            kind: 'form error',
            children: [{ kind: 'constraint', failing: true, constraint: { element: '<input name=zip>', failing: ['patternMismatch'], validationMessage: 'Please match the requested format.', constraints: { pattern: '\\d{5}' } }, children: [] }],
          },
          { id: 'src/pages/checkout.qx#Checkout.qty', label: 'Checkout.qty', kind: 'state', children: [] },
          { id: 'src/pages/checkout.qx#Checkout.qty', label: 'Checkout.qty', kind: 'state', lastWriter: { handler: 'src/pages/checkout.qx#Checkout.on:click<button>', from: 'click' }, children: [] },
        ],
      },
    ],
  })

  it('forms by their source names, spans, the binding’s graph node, writers when no write was logged', () => {
    const t = joinExplain(shop, tree())
    const [zip, qty, written] = t.touched[0].reads
    expect(zip).toMatchObject({ id: 'src/pages/checkout.qx#Checkout.f.errors.zip', label: 'Checkout.f.errors.zip', formId: 'src/pages/checkout.qx#Checkout.f', span: 'src/pages/checkout.qx:9:7' })
    expect(qty).toMatchObject({ span: 'src/pages/checkout.qx:14:7', writers: [{ id: 'src/pages/checkout.qx#Checkout.on:click<button>', span: 'src/pages/checkout.qx:20:3' }] })
    expect(written.lastWriter.span).toBe('src/pages/checkout.qx:20:3')
    expect(written.writers).toBeUndefined()
    expect(t.touched[0].binding).toEqual({ id: 'src/pages/checkout.qx#Checkout.<button>', span: 'src/pages/checkout.qx:31:7', candidates: 1 })
  })

  it('“why is this disabled” bottoms out in the failing constraint', () => {
    expect(failingConstraint(tree())).toMatchObject({ failing: ['patternMismatch'], validationMessage: 'Please match the requested format.' })
    expect(failingConstraint({ touched: [{ reads: [{ kind: 'state', children: [] }] }] })).toBeNull()
  })

  it('the Signals tab names forms the same way', () => {
    expect(joinSignals(shop, [{ id: 'src/pages/checkout.qx#Checkout.form#0.values.zip', name: 'Checkout.form#0.values.zip' }])).toEqual([{ id: 'src/pages/checkout.qx#Checkout.f.values.zip', name: 'Checkout.f.values.zip' }])
  })

  it('a span: file, line, column', () => {
    expect(spanOf(shop, 'src/pages/checkout.qx#Checkout.qty')).toBe('src/pages/checkout.qx:14:7')
    expect(spanOf(shop, 'chunk:qat')).toBeNull()
    expect(spanOf(shop, 'nope')).toBeNull()
  })
})

describe('Signals graph', () => {
  it('sources, derived values and readers in three columns, an edge per reader', () => {
    const sg = signalGraph([
      { id: 'a', name: 'C.a', kind: 'state', subscribers: 2, cold: false, readers: [{ kind: 'derived', id: 'b', name: 'C.b' }, { kind: 'dom', name: '<p> text', component: { component: 'C', id: 'C' } }] },
      { id: 'b', name: 'C.b', kind: 'derived', subscribers: 0, cold: true, readers: [] },
    ])
    expect(sg.nodes.map((n) => [n.id, n.column])).toEqual([
      ['a', 0],
      ['b', 1],
      ['dom:<p> text:C', 2],
    ])
    expect(sg.edges).toEqual([
      ['a', 'b'],
      ['a', 'dom:<p> text:C'],
    ])
  })
})

describe('loading the graph', () => {
  const graph = { $schema: 'https://qat.dev/schema/graph/v1.json', version: 1, nodes: [{ id: 'src/main.js', kind: 'module' }], edges: [] }
  it('dev: .qat/graph.json, once the panel asks', async () => {
    const asked: string[] = []
    const r = await loadGraph(async (p) => (asked.push(p), p === '/.qat/graph.json' ? graph : null), { dev: true })
    expect(asked).toEqual(['/.qat/graph.json'])
    expect(r.graph!.node('src/main.js')).toBeTruthy()
  })

  it('a build without graph.json (v2): the index, the route’s slice, and the parts its chunks map to in the index (D207)', async () => {
    const v2 = { $schema: 'https://qat.dev/schema/graph/v2.json', version: 2 }
    const files: Record<string, any> = {
      '/graph/index.json': {
        ...v2,
        slice: 'index',
        nodes: [
          { id: 'src/routes.js#/', kind: 'route', path: '/', file: 'graph/routes/index-AAAAAAAA.json' },
          { id: 'src/routes.js#/products/:id', kind: 'route', path: '/products/:id', file: 'graph/routes/products/_id-BBBBBBBB.json' },
          { id: 'chunk:detail', kind: 'chunk', file: 'graph/chunks/detail-CCCCCCCC.json' },
          { id: 'chunk:home', kind: 'chunk', file: 'graph/chunks/home-EEEEEEEE.json' },
          { id: 'chunk:qat', kind: 'chunk', file: 'graph/chunks/qat-DDDDDDDD.json' },
        ],
        edges: [],
      },
      '/graph/routes/products/_id-BBBBBBBB.json': { ...v2, slice: 'src/routes.js#/products/:id', nodes: [{ id: 'src/routes.js#/products/:id', kind: 'route' }, { id: 'chunk:detail', kind: 'chunk' }, { id: 'chunk:qat', kind: 'chunk' }], edges: [] },
      '/graph/chunks/detail-CCCCCCCC.json': { ...v2, slice: 'chunk:detail', nodes: [{ id: 'chunk:detail', kind: 'chunk' }, { id: 'src/pages/detail.qx#Detail', kind: 'component' }], edges: [], modules: ['src/pages/detail.qx'] },
      '/graph/chunks/qat-DDDDDDDD.json': { ...v2, slice: 'chunk:qat', nodes: [{ id: 'chunk:qat', kind: 'chunk' }], edges: [], modules: [] },
    }
    const asked: string[] = []
    const r = await loadGraph(async (p) => (asked.push(p), files[p] ?? null), { dev: false, route: '/products/:id' })
    // (the home chunk's part is not the route's: never fetched)
    expect(asked).toEqual(['/graph.json', '/graph/index.json', '/graph/routes/products/_id-BBBBBBBB.json', '/graph/chunks/detail-CCCCCCCC.json', '/graph/chunks/qat-DDDDDDDD.json'])
    expect(r.graph!.node('src/pages/detail.qx#Detail')).toBeTruthy()
    expect(r.from).toBe('route slice graph/routes/products/_id-BBBBBBBB.json + 2 parts')
  })

  it('a v1 build (no chunk nodes in its index): the parts its slice’s chunk nodes name, by their hashed files (D198)', async () => {
    const files: Record<string, any> = {
      '/graph/index.json': { $schema: graph.$schema, version: 1, slice: 'index', nodes: [{ id: 'src/routes.js#/', kind: 'route', path: '/', file: 'graph/routes/index-AAAAAAAA.json' }, { id: 'src/routes.js#/products/:id', kind: 'route', path: '/products/:id', file: 'graph/routes/products/_id-BBBBBBBB.json' }], edges: [] },
      '/graph/routes/products/_id-BBBBBBBB.json': { $schema: graph.$schema, version: 1, slice: 'src/routes.js#/products/:id', nodes: [{ id: 'src/routes.js#/products/:id', kind: 'route' }, { id: 'chunk:detail', kind: 'chunk', file: 'graph/chunks/detail-CCCCCCCC.json' }, { id: 'chunk:qat', kind: 'chunk', file: 'graph/chunks/qat-DDDDDDDD.json' }], edges: [] },
      '/graph/chunks/detail-CCCCCCCC.json': { $schema: graph.$schema, version: 1, slice: 'chunk:detail', nodes: [{ id: 'chunk:detail', kind: 'chunk' }, { id: 'src/pages/detail.qx#Detail', kind: 'component' }], edges: [], modules: ['src/pages/detail.qx'] },
      '/graph/chunks/qat-DDDDDDDD.json': { $schema: graph.$schema, version: 1, slice: 'chunk:qat', nodes: [{ id: 'chunk:qat', kind: 'chunk' }], edges: [], modules: [] },
    }
    const asked: string[] = []
    const r = await loadGraph(async (p) => (asked.push(p), files[p] ?? null), { dev: false, route: '/products/:id' })
    expect(asked).toEqual(['/graph.json', '/graph/index.json', '/graph/routes/products/_id-BBBBBBBB.json', '/graph/chunks/detail-CCCCCCCC.json', '/graph/chunks/qat-DDDDDDDD.json'])
    expect(r.graph!.node('src/pages/detail.qx#Detail')).toBeTruthy()
    expect(r.from).toBe('route slice graph/routes/products/_id-BBBBBBBB.json + 2 parts')
  })
})
