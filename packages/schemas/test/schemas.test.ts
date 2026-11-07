// @qatjs/schemas: every schema is valid JSON Schema 2020-12 (Ajv, strict), the small validator agrees
// with Ajv, and readManifest() reads every version ever written (v0: the unversioned files from
// before schemas) into the current shape.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import { describe, expect, it } from 'vitest'
import { BASE, CURRENT, QatSchemaError, RESERVED, SCHEMAS, identify, readManifest, schemaOf, schemaURL, stamp, validate, validateSchema } from '@qatjs/schemas'

const dir = join(import.meta.dirname, '../schemas')
const ajv = new (Ajv2020 as any)({ strict: true, allErrors: true, allowUnionTypes: true })

/** a v0 file of each format, as Qat wrote it before schemas (from real builds, trimmed) */
const V0: Record<string, unknown> = {
  qat: { name: 'payments', framework: 'qat', exposes: { './routes': 'assets/routes-abc.js' }, shared: { '@qatjs/core': { version: '0.9.0-rc.1', imports: { '@qatjs/core': 'assets/shared/qat-1.js' }, trimmed: ['svg'] } }, uses: ['core'], env: ['PUBLIC_API_URL'] },
  env: { MODE: { source: 'qatjs compress --mode production', value: 'production' }, DEV: { source: 'qatjs compress --mode production', value: false }, PUBLIC_API_URL: { source: 'runtime' } },
  csp: { policy: "default-src 'self'", directives: { 'default-src': ["'self'"] }, inline: [{ type: 'script', sha256: 'sha256-abc=' }], nonce: { placeholder: 'QAT_NONCE', policy: "script-src 'nonce-QAT_NONCE'", how: 'replace' }, note: 'n' },
  audit: { packages: [{ name: 'qat', version: '0.9.0-rc.1', license: 'MIT', chunks: ['qat-1.js'], modules: 3 }] },
  core: { units: ['core'], removed: ['svg'], events: ['click'], uses: ['core'], gzip: 3650, full: 4060, note: null, why: { core: [] } },
  manifest: { 'src/main.js': { file: 'assets/main-1.js', imports: ['assets/qat-1.js'], dynamicImports: [] }, 'src/pages/home.qx': { file: 'assets/home-1.js', imports: [], dynamicImports: [], css: 'assets/home-1.css' } },
  routes: { modules: { 0: { file: '/assets/shell-1.js', imports: [], css: [] } }, mode: 'static', pages: ['/'] },
  cache: { '["hours"]': { data: { open: 9 }, time: 1761000000000 } },
  check: [{ file: 'app.qx', line: 4, col: 22, code: 'TS2322', severity: 'error', message: 'm' }, { file: 'app.qx', line: 1, col: 1, code: 'QX-ARROW-SOURCE', severity: 'error', message: 'm', fix: { message: 'f', edits: [{ line: 1, col: 1, endLine: 1, endCol: 2, text: 'x' }] } }],
  unused: { packages: [{ name: 'app', unused: [{ kind: 'component', name: 'Old', file: 'src/old.qx', line: 1, confidence: 'certain', reason: 'r' }] }] },
  explain: [{ name: 'App', line: 2, reactive: [{ name: 's', kind: 'state', readers: [{ kind: 'text' }] }] }],
  variables: [{ name: 'PUBLIC_TITLE', value: 'Shop', source: '.env', public: true }],
  // (hand-written by a library's author: one without $schema is v0, even with "version": 1)
  shake: { flags: { __TINY_DATE_NAMES__: 'names', __TINY_DATE_AZ__: 'az' }, calls: { format: [{ arg: 1, match: 'MMM|EEE', keep: ['__TINY_DATE_NAMES__'] }, { arg: 2, equals: ['az'], keep: ['__TINY_DATE_AZ__'] }], monthName: [{ keep: ['__TINY_DATE_NAMES__'] }] } },
}

/** the bundle files of compress (additions §6.2.1): stamped from their first release, so no v0 exists; their bodies */
const BODIES: Record<string, unknown> = {
  'shake-report': {
    libraries: [
      {
        name: 'tiny-date',
        calls: [
          { export: 'format', args: [null, { value: 'd MMMM yyyy' }, { value: 'az' }], at: { file: 'src/pages/about.qx', line: 9, col: 33 } },
          { export: 'format', args: [null, { undefined: true }], at: { file: 'src/pages/home.qx', line: 8, col: 55 } },
          { export: 'monthName', args: null, at: { file: 'src/a.js', line: 1, col: 1 } },
        ],
        flags: { __TINY_DATE_AZ__: { kept: true, gates: 'az', why: [{ at: { file: 'src/pages/about.qx', line: 9, col: 33 }, syntax: '`format` with "az"' }] }, __TINY_DATE_DE__: { kept: false, gates: 'de', why: [] } },
      },
    ],
  },
  budget: {
    window: { from: 1758500000000, to: 1760919200000 },
    source: 'https://shop.example/vitals',
    field: 'ok',
    targets: { LCP: 2500, INP: 200, CLS: 0.1 },
    routes: [
      { route: 'src/routes.js#/', path: '/', build: { gzip: 12280, limit: 15000, chunks: 7 }, field: { samples: 40, LCP: 1810, INP: 96, CLS: 0.02 }, status: { build: 'ok', field: 'ok', over: [] } },
      { route: 'src/routes.js#/checkout', path: '/checkout', build: { gzip: 12071, limit: 10000, chunks: 7 }, field: { samples: 0, LCP: null, INP: null, CLS: null }, status: { build: 'over', field: null, over: ['build'] } },
      { route: 'src/routes.js#/pay/**', path: '/pay/**', build: { gzip: null, limit: null, chunks: 0 }, field: { samples: 3, LCP: 3100, INP: null, CLS: 0 }, status: { build: null, field: 'over', over: ['LCP'] } },
    ],
    unmatched: [{ route: '/old', samples: 2 }],
    skipped: 1,
    failed: ['build'],
  },
  audience: { audience: 'officer', tables: [{ table: 'src/routes.js', routes: ['/', '/reports', '*'], removed: 1 }] },
  i18n: {
    locales: ['az', 'en'],
    chunks: { 'assets/home-1.js': { keys: 2, files: { az: 'assets/i18n/home.az-1.json', en: 'assets/i18n/home.en-1.json' } }, 'assets/x-1.js': { keys: 9, whole: 't() with a key that is not a literal in src/x.qx', files: { az: 'a', en: 'b' } } },
    routes: { '/': { az: ['assets/i18n/home.az-1.json'], en: ['assets/i18n/home.en-1.json'] } },
    missing: { az: ['home.today'] },
  },
  messages: { locale: 'az', messages: { 'home.title': 'Xoş gəlmisiniz', 'home.count': 3 } },
  static: {
    adapter: 'static',
    pages: [{ path: '/', file: 'index.html', status: 200 }, { path: '/blog/a', file: 'blog/a/index.html', status: 200 }, { path: '*', file: '404.html', status: 404 }],
    skipped: [{ pattern: '/account', why: 'a guard runs before it' }],
    shell: '200.html',
    sitemap: 'sitemap.xml',
  },
  graph: {
    counts: { nodes: 3, edges: 2 },
    nodes: [
      { id: 'src/cart.js#cart.items', kind: 'state', span: [9, 12, 9, 40], in: 'src/cart.js#cart', domain: 'opaque' },
      { id: 'src/a.qx#A.on:click<button>', kind: 'handler', span: [4, 20, 4, 44], in: 'src/a.qx#A', tag: 'button', writes: ['src/cart.js#cart.items'] },
      { id: 'chunk:a', kind: 'chunk', modules: ['src/a.qx'] },
    ],
    edges: [
      ['src/a.qx#A.on:click<button>', 'writes', 'src/cart.js#cart.items'],
      ['src/routes.js#/a', 'chunk', 'chunk:a'],
    ],
  },
  snapshot: {
    t: 1761123456789,
    url: '/products/1',
    signals: { 'src/stores/cart.js#cart.items': [{ id: '1', name: 'Kettle', price: 40, qty: 2 }] },
    instances: [{ component: 'src/pages/products/detail.qx#Detail', at: '/products/1', n: 0, signals: { 'src/pages/products/detail.qx#Detail.qty': 2 } }, { component: 'src/pages/checkout.qx#Checkout', at: '/checkout', n: 0, forms: { 'src/pages/checkout.qx#Checkout.f': { email: 'a@b.c' } } }],
    loads: [{ key: '["reviews","1"]', data: [{ text: 'Fast and quiet.' }], time: 1761123456000, ids: ['src/pages/products/detail.qx#Detail.reviews'] }],
    router: { url: '/products/1', path: '/products/:id', params: { id: '1' }, keep: ['/products/2'] },
    head: { title: 'Kettle · Qat Shop', meta: [{ name: 'description', content: 'Boils water, beautifully.' }], link: [] },
    redacted: ['src/stores/session.js#session.token'],
  },
  sequence: {
    start: null,
    url: '/products/1',
    steps: [
      { at: 0, kind: 'event', event: 'click', target: 'button.add', handler: 'src/pages/products/detail.qx#Detail.on:click<button>', writes: [{ signal: 'src/stores/cart.js#cart.items', value: [{ id: '1', qty: 1 }] }] },
      { at: 420, kind: 'navigate', url: '/products', via: 'history' },
      { at: 900, kind: 'response', load: 'src/pages/products/detail.qx#Detail.reviews', outcome: 'ok' },
    ],
    expect: { 'src/stores/cart.js#cart.items': [{ id: '1', qty: 1 }] },
  },
  fragment: { html: '<p>Gold</p><!---->', n: 1, l: { 0: [['Gold']] }, d: { 'account:1': [{ id: '7' }] }, m: [['account:1', 'assets/detail-1.js']], css: ['assets/detail-1.css'] },
  versions: {
    current: { id: '0123456789ab', chunks: ['assets/main-AAAAAAAA.js'], modules: { 'src/main.js': 'assets/main-AAAAAAAA.js' }, routes: ['/', '/products/:id'], components: { 'src/pages/home.qx#Home': 'aaaaaaaaaaaa' }, stores: { 'src/stores/cart.js#cart': { version: 1, fields: { items: { shape: 'array', start: [] } }, migrate: [] } }, api: null, added: { ba9876543210: '(?:^/products/[^/]+/?$)' } },
    previous: [],
  },
  upgrade: {
    from: '0.9.0-rc.1',
    to: '0.9.0-rc.2',
    codemods: ['0.9/ui-copies', '0.9/ui-moved-exports'],
    changed: [{ file: 'src/ui/date/date.qx', codemod: '0.9/ui-copies', what: 'updated: it was qat/ui phase-9’s' }],
    review: [{ file: 'src/ui/toggle', codemod: '0.9/ui-copies', what: 'nothing imports it' }],
    unchanged: ['src/ui/button/button.qx'],
    additions: [{ id: 'load-entries', changed: '@qatjs/load/pages, /optimistic, /retry', decision: 'D295' }],
  },
  'upgrade-ledger': {
    entries: [
      {
        id: 'check-json-envelope',
        from: '0.9.0-rc.1',
        to: '0.9.0',
        kind: 'breaking',
        packages: ['@qatjs/toolchain'],
        surface: 'qatjs check --json',
        changed: 'an object, not an array',
        adapt: 'read .diagnostics',
        compat: { how: 'qatjs check --json=0', until: '0.10.0' },
        codemod: { id: '0.9/check-json-envelope', status: 'reserved' },
        decision: 'D176',
      },
    ],
  },
}

describe('the schemas', () => {
  it('one directory per name, one file per version; RESERVED has none', () => {
    expect(readdirSync(dir).sort()).toEqual(Object.keys(SCHEMAS).sort())
    for (const name of Object.keys(SCHEMAS)) expect(readdirSync(join(dir, name)).sort()).toEqual(Object.keys(SCHEMAS[name as keyof typeof SCHEMAS]).map((v) => `v${v}.json`).sort())
    // (`snapshot`, reserved by D176, exists since Phase 8)
    expect(RESERVED).toEqual([])
    for (const r of RESERVED) expect(() => schemaOf(r)).toThrow(/reserved/)
  })

  for (const [name, versions] of Object.entries(SCHEMAS))
    for (const [v, schema] of Object.entries(versions))
      it(`${name} v${v}: valid 2020-12 (Ajv strict), $id is its URL, $schema and version are constants`, () => {
        expect(JSON.parse(readFileSync(join(dir, name, `v${v}.json`), 'utf8'))).toEqual(schema)
        expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema')
        expect(schema.$id).toBe(`${BASE}${name}/v${v}.json`)
        expect(schema.$id).toBe(schemaURL(name, Number(v)))
        expect(schema.properties.$schema).toEqual({ const: schema.$id })
        expect(schema.properties.version).toEqual({ const: Number(v) })
        expect(() => ajv.compile(schema)).not.toThrow()
      })
})

describe('the validator agrees with Ajv', () => {
  const samples: [string, unknown][] = []
  for (const [name, body] of Object.entries(V0)) {
    const good = stamp(name as any, body)
    samples.push([name, good])
    // broken copies: the wrong version, a missing or mistyped required field, a wrong $schema
    samples.push([name, { ...good, version: 2 }])
    samples.push([name, { ...good, $schema: schemaURL('qat') }])
    const first = schemaOf(name).required.find((k: string) => k !== '$schema' && k !== 'version')
    if (first) {
      const rest = { ...(good as any) }
      delete rest[first]
      samples.push([name, rest])
      samples.push([name, { ...good, [first]: 42 }])
    }
  }
  for (const [name, body] of Object.entries(BODIES)) {
    const good = stamp(name as any, body) as any
    samples.push([name, good])
    samples.push([name, { ...good, version: 2 }])
    samples.push([name, { ...good, extra: 1 }])
    for (const k of schemaOf(name).required.filter((k: string) => k !== '$schema' && k !== 'version')) {
      const rest = { ...good }
      delete rest[k]
      samples.push([name, rest])
      samples.push([name, { ...good, [k]: 42 }])
    }
  }
  const shake = stamp('shake', V0.shake) as any
  samples.push(['shake', { ...shake, flags: { tinyDate: 'x' } }])
  samples.push(['shake', { ...shake, calls: { format: [{ arg: 1 }] } }])
  samples.push(['shake', { ...shake, calls: { format: [{ arg: -1, keep: ['__A__'] }] } }])
  samples.push(['shake', { ...shake, calls: { format: [{ keep: [] }] } }])
  samples.push(['shake', { ...shake, calls: { format: [{ keep: ['__A__'], equals: [1] }] } }])
  samples.push(['shake', { ...shake, calls: { format: [{ keep: ['__A__'], typo: 1 }] } }])
  const report = stamp('shake-report', BODIES['shake-report']) as any
  const lib = report.libraries[0]
  samples.push(['shake-report', { ...report, libraries: [{ ...lib, calls: [{ ...lib.calls[0], args: [{ value: 1, undefined: true }] }] }] }])
  samples.push(['shake-report', { ...report, libraries: [{ ...lib, calls: [{ ...lib.calls[0], args: [{ undefined: false }] }] }] }])
  samples.push(['shake-report', { ...report, libraries: [{ ...lib, calls: [{ ...lib.calls[0], at: { file: 'a', line: 0, col: 1 } }] }] }])
  samples.push(['shake-report', { ...report, libraries: [{ ...lib, flags: { __A__: { kept: 'yes', gates: 'a', why: [] } } }] }])
  samples.push(['shake-report', { ...report, libraries: [{ ...lib, flags: { a: { kept: true, gates: 'a', why: [] } } }] }])
  const aud = stamp('audience', BODIES.audience) as any
  samples.push(['audience', { ...aud, audience: 'not a name' }])
  samples.push(['audience', { ...aud, tables: [{ ...aud.tables[0], removed: -1 }] }])
  samples.push(['audience', { ...aud, tables: [{ ...aud.tables[0], removedPaths: ['/admin'] }] }])
  const i18n = stamp('i18n', BODIES.i18n) as any
  samples.push(['i18n', { ...i18n, locales: [] }])
  samples.push(['i18n', { ...i18n, locales: ['english'] }])
  samples.push(['i18n', { ...i18n, missing: { az: [] } }])
  samples.push(['i18n', { ...i18n, routes: { '/': { 'not a locale': [] } } }])
  samples.push(['i18n', { ...i18n, chunks: { 'assets/a.js': { keys: 1.5, files: {} } } }])
  const st = stamp('static', BODIES.static) as any
  samples.push(['static', { ...st, adapter: 'vercel' }])
  samples.push(['static', { ...st, pages: [{ path: 'blog', file: 'blog/index.html', status: 200 }] }])
  samples.push(['static', { ...st, shell: null, sitemap: null }])
  samples.push(['static', { ...st, skipped: [{ pattern: '/x' }] }])
  const frag = stamp('fragment', BODIES.fragment) as any
  samples.push(['fragment', stamp('fragment', { redirect: '/login' })])
  samples.push(['fragment', { ...frag, redirect: '/login' }])
  samples.push(['fragment', { ...frag, l: { a: [1] } }])
  samples.push(['fragment', { ...frag, n: -1 }])
  samples.push(['fragment', { ...frag, m: [['x']] }])
  const ledger = stamp('upgrade-ledger', BODIES['upgrade-ledger']) as any
  const entry = ledger.entries[0]
  samples.push(['upgrade-ledger', { ...ledger, entries: [{ ...entry, from: '0.9' }] }])
  samples.push(['upgrade-ledger', { ...ledger, entries: [{ ...entry, kind: 'minor' }] }])
  samples.push(['upgrade-ledger', { ...ledger, entries: [{ ...entry, packages: [] }] }])
  samples.push(['upgrade-ledger', { ...ledger, entries: [{ ...entry, codemod: { id: 'check-json-envelope', status: 'reserved' } }] }])
  samples.push(['upgrade-ledger', { ...ledger, entries: [{ ...entry, codemod: { ...entry.codemod, status: 'later' } }] }])
  samples.push(['upgrade-ledger', { ...ledger, entries: [{ ...entry, compat: { how: 'x' } }] }])
  samples.push(['upgrade-ledger', { ...ledger, entries: [{ ...entry, decision: '176' }] }])
  samples.push(['upgrade-ledger', { ...ledger, entries: [{ ...entry, typo: 1 }] }])
  const vs = stamp('versions', BODIES.versions) as any
  samples.push(['versions', { ...vs, current: { ...vs.current, id: 'short' } }])
  samples.push(['versions', { ...vs, previous: undefined }])
  const up = stamp('upgrade', BODIES.upgrade) as any
  samples.push(['upgrade', { ...up, changed: [{ file: 'x' }] }])
  samples.push(['upgrade', { ...up, additions: undefined }])
  const bare = { ...entry }
  delete bare.compat
  delete bare.decision
  samples.push(['upgrade-ledger', { ...ledger, entries: [bare] }])
  const messages = stamp('messages', BODIES.messages) as any
  samples.push(['messages', { ...messages, locale: 'az_AZ' }])
  samples.push(['messages', { ...messages, messages: { nested: { key: 'x' } } }])
  samples.push(['messages', { ...messages, messages: { list: ['a', 'b'], none: null, yes: true } }])
  samples.push(['env', { ...stamp('env', V0.env), 'bad name': { source: 'x' } }])
  samples.push(['cache', { ...stamp('cache', V0.cache), extra: 1 }])
  samples.push(['qat', { ...stamp('qat', V0.qat), exposes: { routes: 'x.js' } }])
  samples.push(['qat', { ...stamp('qat', V0.qat), signature: { alg: 'rsa', key: 'k', value: 'v' } }])
  samples.push(['vitals', { v: 1, route: '/products/:id', LCP: 1200, CLS: 0.01 }])
  samples.push(['vitals', { v: 1, route: '/', id: 'user-1' }])
  samples.push(['vitals', { v: 1, route: '/', INP: -1 }])
  samples.push(['routes', { ...stamp('routes', V0.routes), mode: 'edge' }])
  samples.push(['check', stamp('check', [{ file: 'a', line: 1.5, col: 1, code: 'X', severity: 'error', message: '' }])])

  it.each(samples.map((s, i) => [i, ...s] as const))('sample %i (%s)', (_, name, json) => {
    const schema = schemaOf(name)
    const ajvValid = ajv.validate(schema, json)
    expect(validateSchema(schema, json).length === 0).toBe(ajvValid)
  })

  it('names where and what', () => {
    expect(validateSchema(schemaOf('audit'), { $schema: schemaURL('audit'), version: 1, packages: [{ name: 'x', version: '1', license: null, chunks: [], modules: -1 }] })).toEqual([{ path: '/packages/0/modules', message: 'less than 0' }])
  })

  it('refuses a keyword it does not implement, so a schema never means less than it says', () => {
    expect(() => validateSchema({ type: 'object', maxProperties: 1 }, {})).toThrow(/unsupported keyword maxProperties/)
  })
})

describe('stamp(): what emitters write', () => {
  it('$schema and version first, the data as it was', () => {
    const csp = stamp('csp', V0.csp)
    expect(Object.keys(csp).slice(0, 2)).toEqual(['$schema', 'version'])
    expect(csp).toEqual({ $schema: 'https://qat.dev/schema/csp/v1.json', version: 1, ...(V0.csp as object) })
  })
  it('a bare array or map goes under its key, so $schema and version never mix with data', () => {
    expect(stamp('check', V0.check)).toEqual({ $schema: schemaURL('check'), version: 1, diagnostics: V0.check })
    expect(stamp('cache', V0.cache)).toEqual({ $schema: schemaURL('cache'), version: 1, entries: V0.cache })
    expect(stamp('explain', V0.explain)).toMatchObject({ components: V0.explain })
    expect(stamp('variables', V0.variables)).toMatchObject({ variables: V0.variables })
  })
  it('every v0 sample, stamped, is valid', () => {
    for (const [name, body] of Object.entries(V0)) expect([name, validate(stamp(name as any, body))]).toEqual([name, []])
  })
  it('the bundle files, stamped, are valid, $schema and version first', () => {
    for (const [name, body] of Object.entries(BODIES)) {
      const json = stamp(name as any, body)
      expect([name, validate(json)]).toEqual([name, []])
      expect(Object.keys(json).slice(0, 2)).toEqual(['$schema', 'version'])
    }
  })
})

describe('readManifest(): older versions are always readable', () => {
  for (const [name, body] of Object.entries(V0)) {
    it(`${name}: v0 (unversioned) → v${CURRENT[name as keyof typeof CURRENT]}, the same data`, () => {
      const out = readManifest(structuredClone(body), name)
      expect(out).toEqual(stamp(name as any, body))
      expect(out.version).toBe(CURRENT[name as keyof typeof CURRENT])
    })
    it(`${name}: v1 → current is the file itself`, () => {
      const v1 = stamp(name as any, body)
      expect(readManifest(structuredClone(v1))).toEqual(v1)
      expect(readManifest(JSON.stringify(v1), name)).toEqual(v1)
    })
  }

  for (const [name, body] of Object.entries(BODIES))
    it(`${name}: v1 is the file itself; an unversioned one is refused (it was stamped from its first release)`, () => {
      const v1 = stamp(name as any, body)
      expect(readManifest(structuredClone(v1))).toEqual(v1)
      expect(readManifest(JSON.stringify(v1), name)).toEqual(v1)
      expect(() => readManifest(structuredClone(body), name)).toThrow(new RegExp(`${name} has carried \\$schema since v1`))
    })

  it('shake (hand-written): a declaration without $schema is v0 even when it says "version": 1; a newer version is refused', () => {
    const v1 = stamp('shake', V0.shake)
    expect(identify({ version: 1, ...(V0.shake as object) }, 'shake')).toEqual({ name: 'shake', version: 0 })
    expect(readManifest({ version: 1, ...(V0.shake as object) })).toEqual(v1)
    expect(() => readManifest({ version: 2, ...(V0.shake as object) }, 'shake')).toThrow(/shake v2 is newer/)
    expect(() => readManifest({ flags: { __A__: 'a' }, calls: { f: [{ keep: ['__A__'], arg: 'x' }] } })).toThrow(/shake v0: not valid/)
  })

  it('a v0 file of a distinct shape needs no name: its shape says which', () => {
    for (const [name, body] of Object.entries(V0)) expect([name, identify(body)]).toEqual([name, { name, version: 0 }])
    expect(() => identify([])).toThrow(QatSchemaError)
  })

  it('graph v1 → v2 (D207) is the same data: graph.json, a v1 route slice (its chunk nodes keep their files) and a v1 index', () => {
    expect(CURRENT.graph).toBe(2)
    const v1 = (body: object) => ({ $schema: `${BASE}graph/v1.json`, version: 1, ...body })
    const full = v1(BODIES.graph as object)
    expect(validate(full)).toEqual([])
    expect(readManifest(structuredClone(full))).toEqual({ ...(full as object), $schema: `${BASE}graph/v2.json`, version: 2 })
    const slice = v1({ slice: 'src/routes.js#/a', nodes: [{ id: 'src/routes.js#/a', kind: 'route' }, { id: 'chunk:a', kind: 'chunk', file: 'graph/chunks/a-AAAAAAAA.json' }], edges: [] })
    const up = readManifest(structuredClone(slice))
    expect(up).toMatchObject({ $schema: `${BASE}graph/v2.json`, version: 2, slice: 'src/routes.js#/a' })
    expect(up.nodes[1].file).toBe('graph/chunks/a-AAAAAAAA.json')
    const index = v1({ slice: 'index', nodes: [{ id: 'src/routes.js#/a', kind: 'route', path: '/a', file: 'graph/routes/a-BBBBBBBB.json' }], edges: [] })
    expect(readManifest(structuredClone(index)).nodes).toEqual((index as any).nodes)
    // (v2's index: the chunk → part map beside the routes; its slices name chunks only)
    const v2 = stamp('graph', { slice: 'index', nodes: [{ id: 'src/routes.js#/a', kind: 'route', path: '/a', file: 'graph/routes/a-BBBBBBBB.json' }, { id: 'chunk:a', kind: 'chunk', file: 'graph/chunks/a-AAAAAAAA.json' }], edges: [] })
    expect(v2.$schema).toBe(`${BASE}graph/v2.json`)
    expect(validate(v2)).toEqual([])
    expect(() => readManifest({ ...v2, $schema: `${BASE}graph/v3.json`, version: 3 })).toThrow(/graph v3 is newer/)
  })

  it('the vitals beacon is v1 by its `v`; readManifest adds $schema and version', () => {
    const beacon = { v: 1, route: '/products/:id', TTFB: 80, LCP: 1200 }
    expect(identify(beacon)).toEqual({ name: 'vitals', version: 1 })
    expect(readManifest(beacon, 'vitals')).toEqual({ $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, ...beacon })
    expect(validate(beacon, 'vitals')).toEqual([])
    expect(() => readManifest({ v: 1, route: '/', user: 'x' }, 'vitals')).toThrow(/not valid/)
  })

  it('refuses a file from a newer Qat, a reserved or unknown format, a foreign $schema, invalid data', () => {
    expect(() => readManifest({ ...stamp('qat', V0.qat), $schema: `${BASE}qat/v2.json`, version: 2 })).toThrow(/qat v2 is newer than this @qatjs\/schemas reads \(v1\)/)
    // (snapshot was reserved until Phase 8: now an empty one is merely invalid)
    expect(() => readManifest({ $schema: `${BASE}snapshot/v1.json`, version: 1 })).toThrow(/snapshot v1: not valid/)
    expect(() => readManifest({ $schema: `${BASE}nope/v1.json`, version: 1 })).toThrow(/no schema nope/)
    expect(() => readManifest({ $schema: 'https://json.schemastore.org/package.json', name: 'x' })).toThrow(/not a Qat schema/)
    expect(() => readManifest(stamp('csp', V0.csp), 'qat')).toThrow(/expected qat, got csp/)
    expect(() => readManifest({ name: 'x', exposes: { './a': 1 }, shared: {} }, 'qat')).toThrow(/qat v0: not valid:\n {2}\/exposes\/.~1a: matches none of the allowed forms/)
  })

  it('validate() checks a file as it is: an unversioned one has no $schema', () => {
    expect(validate(V0.csp)).toEqual([{ path: '', message: 'no $schema' }])
    expect(validate(stamp('csp', V0.csp))).toEqual([])
  })
})
