// @qat/schemas: every schema is valid JSON Schema 2020-12 (Ajv, strict), the small validator agrees
// with Ajv, and readManifest() reads every version ever written (v0: the unversioned files from
// before schemas) into the current shape.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import { describe, expect, it } from 'vitest'
import { BASE, CURRENT, QatSchemaError, RESERVED, SCHEMAS, identify, readManifest, schemaOf, schemaURL, stamp, validate, validateSchema } from '@qat/schemas'

const dir = join(import.meta.dirname, '../schemas')
const ajv = new (Ajv2020 as any)({ strict: true, allErrors: true, allowUnionTypes: true })

/** a v0 file of each format, as Qat wrote it before schemas (from real builds, trimmed) */
const V0: Record<string, unknown> = {
  qat: { name: 'payments', framework: 'qat', exposes: { './routes': 'assets/routes-abc.js' }, shared: { qat: { version: '0.9.0-rc.1', imports: { qat: 'assets/shared/qat-1.js' }, trimmed: ['svg'] } }, uses: ['core'], env: ['PUBLIC_API_URL'] },
  env: { MODE: { source: 'qat compress --mode production', value: 'production' }, DEV: { source: 'qat compress --mode production', value: false }, PUBLIC_API_URL: { source: 'runtime' } },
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
}

describe('the schemas', () => {
  it('one directory per name, one file per version; RESERVED has none', () => {
    expect(readdirSync(dir).sort()).toEqual(Object.keys(SCHEMAS).sort())
    for (const name of Object.keys(SCHEMAS)) expect(readdirSync(join(dir, name)).sort()).toEqual(Object.keys(SCHEMAS[name as keyof typeof SCHEMAS]).map((v) => `v${v}.json`).sort())
    expect(RESERVED).toEqual(['snapshot'])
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

  it('a v0 file of a distinct shape needs no name: its shape says which', () => {
    for (const [name, body] of Object.entries(V0)) expect([name, identify(body)]).toEqual([name, { name, version: 0 }])
    expect(() => identify([])).toThrow(QatSchemaError)
  })

  it('the vitals beacon is v1 by its `v`; readManifest adds $schema and version', () => {
    const beacon = { v: 1, route: '/products/:id', TTFB: 80, LCP: 1200 }
    expect(identify(beacon)).toEqual({ name: 'vitals', version: 1 })
    expect(readManifest(beacon, 'vitals')).toEqual({ $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, ...beacon })
    expect(validate(beacon, 'vitals')).toEqual([])
    expect(() => readManifest({ v: 1, route: '/', user: 'x' }, 'vitals')).toThrow(/not valid/)
  })

  it('refuses a file from a newer Qat, a reserved or unknown format, a foreign $schema, invalid data', () => {
    expect(() => readManifest({ ...stamp('qat', V0.qat), $schema: `${BASE}qat/v2.json`, version: 2 })).toThrow(/qat v2 is newer than this @qat\/schemas reads \(v1\)/)
    expect(() => readManifest({ $schema: `${BASE}snapshot/v1.json`, version: 1 })).toThrow(/snapshot is reserved/)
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
