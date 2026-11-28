// `qatjs api` (Phase 9a B1, additions §6.4): a typed client from an OpenAPI document. The source is a
// file or a URL (OpenAPI 3.x, or Swagger 2.0 converted with a warning; JSON or YAML); the output is
// committed TypeScript under `out` (default src/api/): one namespace per tag, one function per
// operation with typed params, body, response and error union, `AbortSignal` threaded through,
// `fetch` only. `package.json#qat.api = { source, out }` records where it came from, so `qatjs api`
// with no arguments regenerates. A token for the source (`--header`, `QAT_API_TOKEN`) is used for
// the request only and never written anywhere.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/** the generated code's format: bumped when its shape changes */
export const API_SCHEMA = 1
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']

/**
 * @typedef {{ doc: any, text: string, warnings: string[] }} Loaded
 * @typedef {{ source?: string, out?: string, headers?: Record<string, string>, validate?: boolean, root?: string, fetch?: typeof fetch, graph?: { nodes: any[], edges: [string, string, string][] } | null }} ApiOptions
 */

/** the request headers for a URL source: `--header "Name: value"` and `QAT_API_TOKEN` (a bearer token) */
export function sourceHeaders(/** @type {string[]} */ flags = [], env = process.env) {
  /** @type {Record<string, string>} */ const h = {}
  if (env.QAT_API_TOKEN) h.authorization = `Bearer ${env.QAT_API_TOKEN}`
  for (const f of flags) {
    const i = f.indexOf(':')
    if (i > 0) h[f.slice(0, i).trim().toLowerCase()] = f.slice(i + 1).trim()
  }
  return h
}

/** read the document: a URL (with the headers, never stored) or a file; JSON or YAML */
export async function loadSource(/** @type {string} */ source, /** @type {{ root?: string, headers?: Record<string, string>, fetch?: typeof fetch }} */ o = {}) {
  let text
  if (/^https?:\/\//.test(source)) {
    const res = await (o.fetch ?? fetch)(source, { headers: { accept: 'application/json, application/yaml;q=0.9, */*;q=0.5', ...o.headers } })
    if (!res.ok) throw new Error(`qatjs api: ${source} answered ${res.status} ${res.statusText}${res.status === 401 || res.status === 403 ? ' (pass --header "Authorization: Bearer …" or set QAT_API_TOKEN)' : ''}`)
    text = await res.text()
  } else text = readFileSync(resolve(o.root ?? process.cwd(), source), 'utf8')
  // (the YAML parser is loaded for a YAML document: every build reads this module for its versions, 12 ms of it the parser's — D360)
  const doc = /^\s*[{[]/.test(text) ? JSON.parse(text) : (await import('yaml')).parse(text, { maxAliasCount: -1 })
  return normalize(doc)
}

/** OpenAPI 3.x as it is; Swagger 2.0 converted (with a warning); anything else refused */
export function normalize(/** @type {any} */ doc) {
  /** @type {string[]} */ const warnings = []
  if (!doc || typeof doc !== 'object') throw new Error('qatjs api: not an OpenAPI document')
  if (typeof doc.openapi === 'string' && /^3\./.test(doc.openapi)) return { doc, warnings }
  if (doc.swagger === '2.0') {
    warnings.push('QX-API-SWAGGER2: a Swagger 2.0 document, converted to OpenAPI 3.0 (definitions → components.schemas, body and formData parameters → requestBody); regenerate from an OpenAPI 3 document when the backend can emit one')
    return { doc: fromSwagger2(doc), warnings }
  }
  throw new Error(`qatjs api: not OpenAPI 3.x or Swagger 2.0 (openapi: ${doc.openapi ?? '—'}, swagger: ${doc.swagger ?? '—'})`)
}

/** Swagger 2.0 → OpenAPI 3.0: what the generator reads (paths, schemas, params, bodies, responses, security) */
export function fromSwagger2(/** @type {any} */ s) {
  const ref = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v ?? null).replaceAll('"#/definitions/', '"#/components/schemas/').replaceAll('"#/parameters/', '"#/components/parameters/').replaceAll('"#/responses/', '"#/components/responses/'))
  const consumes = s.consumes ?? ['application/json']
  const produces = s.produces ?? ['application/json']
  const fileType = (/** @type {any} */ p) => (p.type === 'file' ? { type: 'string', format: 'binary' } : schemaOfParam(p))
  const schemaOfParam = (/** @type {any} */ p) => {
    const { name, in: _in, required, description, collectionFormat, allowEmptyValue, ...rest } = p
    void name, void _in, void required, void description, void collectionFormat, void allowEmptyValue
    return ref(rest)
  }
  /** @type {any} */ const paths = {}
  for (const [path, item] of Object.entries(s.paths ?? {})) {
    /** @type {any} */ const out = {}
    const shared = /** @type {any} */ (item).parameters ?? []
    for (const [k, op] of Object.entries(/** @type {any} */ (item))) {
      if (!METHODS.includes(k)) continue
      const o = /** @type {any} */ (op)
      const params = [...shared, ...(o.parameters ?? [])].map((p) => (p.$ref ? resolveRef(s, p.$ref.replace('#/parameters/', '#/parameters/')) ?? p : p))
      /** @type {any} */ const next = { ...o, parameters: [], responses: {} }
      const body = params.find((p) => p.in === 'body')
      const form = params.filter((p) => p.in === 'formData')
      for (const p of params) if (p.in !== 'body' && p.in !== 'formData') next.parameters.push({ name: p.name, in: p.in, required: !!p.required || p.in === 'path', ...(p.description ? { description: p.description } : {}), schema: schemaOfParam(p) })
      const types = o.consumes ?? consumes
      if (body) next.requestBody = { required: !!body.required, content: Object.fromEntries(types.filter((/** @type {string} */ t) => !/form/.test(t)).map((/** @type {string} */ t) => [t, { schema: ref(body.schema) }])) }
      else if (form.length) {
        const multipart = form.some((p) => p.type === 'file') || types.includes('multipart/form-data')
        next.requestBody = { required: form.some((p) => p.required), content: { [multipart ? 'multipart/form-data' : 'application/x-www-form-urlencoded']: { schema: { type: 'object', properties: Object.fromEntries(form.map((p) => [p.name, fileType(p)])), required: form.filter((p) => p.required).map((p) => p.name) } } } }
      }
      for (const [code, r] of Object.entries(o.responses ?? {})) {
        const rr = /** @type {any} */ (r)
        const real = rr.$ref ? (resolveRef(s, rr.$ref) ?? {}) : rr
        next.responses[code] = { description: real.description ?? '', ...(real.schema ? { content: Object.fromEntries((o.produces ?? produces).map((/** @type {string} */ t) => [t, { schema: ref(real.schema) }])) } : {}) }
      }
      delete next.consumes, delete next.produces
      if (!next.parameters.length) delete next.parameters
      out[k] = next
    }
    paths[path] = out
  }
  const securitySchemes = Object.fromEntries(
    Object.entries(s.securityDefinitions ?? {}).map(([k, v]) => {
      const d = /** @type {any} */ (v)
      if (d.type === 'basic') return [k, { type: 'http', scheme: 'basic' }]
      if (d.type === 'apiKey') return [k, { type: 'apiKey', name: d.name, in: d.in }]
      return [k, { type: 'oauth2', flows: { [d.flow === 'accessCode' ? 'authorizationCode' : d.flow ?? 'implicit']: { authorizationUrl: d.authorizationUrl, tokenUrl: d.tokenUrl, scopes: d.scopes ?? {} } } }]
    }),
  )
  return {
    openapi: '3.0.3',
    info: s.info ?? { title: 'API', version: '0' },
    servers: s.host ? [{ url: `${(s.schemes ?? ['https'])[0]}://${s.host}${s.basePath ?? ''}` }] : s.basePath ? [{ url: s.basePath }] : [],
    paths,
    components: { schemas: ref(s.definitions ?? {}), ...(Object.keys(securitySchemes).length ? { securitySchemes } : {}) },
    ...(s.security ? { security: s.security } : {}),
    ...(s.tags ? { tags: s.tags } : {}),
  }
}

/** a local `$ref` (`#/a/b`) */
function resolveRef(/** @type {any} */ doc, /** @type {string} */ ref) {
  if (!ref.startsWith('#/')) return null
  let x = doc
  for (const k of ref.slice(2).split('/')) x = x?.[k.replaceAll('~1', '/').replaceAll('~0', '~')]
  return x ?? null
}

/** a document's identity: sha256 of its JSON with object keys sorted */
export function hashOf(/** @type {any} */ doc) {
  /** @type {(v: any) => any} */
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v)
  return createHash('sha256').update(JSON.stringify(canon(doc))).digest('hex')
}

// ---------------------------------------------------------------- the model

const words = (/** @type {string} */ s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean)
/** a property name (a namespace, an operation): any word, reserved ones too (`api.default.list`) */
const camel = (/** @type {string} */ s) => {
  const w = words(s)
  const c = w.map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x[0].toLowerCase() + x.slice(1))).join('')
  return /^[0-9]/.test(c) ? '_' + c : c || 'op'
}
const pascal = (/** @type {string} */ s) => {
  const c = words(s).map((x) => x[0].toUpperCase() + x.slice(1)).join('')
  return /^[0-9]/.test(c) ? '_' + c : c || 'Type'
}
const prop = (/** @type {string} */ k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k))
const doc1 = (/** @type {string | undefined} */ s) => (s ? s.replace(/\*\//g, '* /').split('\n')[0].trim() : '')

/**
 * @typedef {{ name: string, in: 'path' | 'query' | 'header' | 'cookie', required: boolean, schema: any, description?: string }} Param
 * @typedef {{
 *   id: string, ns: string, name: string, method: string, path: string, summary: string, deprecated: boolean,
 *   params: Param[], body: { kind: 'json' | 'form' | 'urlencoded' | 'binary' | 'text', schema: any, required: boolean } | null,
 *   response: { kind: 'json' | 'binary' | 'text' | 'none', schema: any }, errors: { status: string, schema: any, kind: string }[],
 *   security: string[], typeBase: string, idempotent?: boolean,
 * }} Operation
 */

/** the operations of a document: namespace (first tag), a unique name per namespace, and their parts */
export function operations(/** @type {any} */ doc) {
  /** @type {Operation[]} */ const ops = []
  const used = new Map()
  for (const [path, item] of Object.entries(doc.paths ?? {})) {
    const it = /** @type {any} */ (item)
    const shared = it.parameters ?? []
    for (const method of METHODS) {
      const o = it[method]
      if (!o) continue
      const ns = camel(o.tags?.[0] ?? 'default')
      // (an operationId as frameworks write it: `UsersController_findOne`, `users-get`, `getUserById`)
      const raw = o.operationId ? String(o.operationId).replace(/^[A-Za-z0-9]+Controller[_.]/, '') : `${method} ${path.replace(/\{([^}]+)\}/g, 'by $1')}`
      let name = camel(raw)
      const taken = used.get(ns) ?? new Set()
      for (let i = 2; taken.has(name); i++) name = camel(raw) + i
      taken.add(name)
      used.set(ns, taken)
      const params = [...shared, ...(o.parameters ?? [])].map((p) => (p.$ref ? resolveRef(doc, p.$ref) : p)).filter(Boolean)
      // (a later parameter of the same name and place wins: the operation's over the path item's)
      /** @type {Map<string, Param>} */ const byKey = new Map()
      for (const p of params) byKey.set(`${p.in}:${p.name}`, { name: p.name, in: p.in, required: !!p.required || p.in === 'path', schema: p.schema ?? (p.content ? Object.values(p.content)[0]?.schema : {}) ?? {}, description: p.description })
      const rb = o.requestBody?.$ref ? resolveRef(doc, o.requestBody.$ref) : o.requestBody
      const content = rb?.content ?? {}
      const pick = (/** @type {Record<string, any>} */ c) => {
        const types = Object.keys(c)
        const json = types.find((t) => /json/i.test(t))
        if (json) return { kind: /** @type {const} */ ('json'), schema: c[json].schema ?? {} }
        if (types.includes('multipart/form-data')) return { kind: /** @type {const} */ ('form'), schema: c['multipart/form-data'].schema ?? {} }
        if (types.includes('application/x-www-form-urlencoded')) return { kind: /** @type {const} */ ('urlencoded'), schema: c['application/x-www-form-urlencoded'].schema ?? {} }
        const text = types.find((t) => /^text\//.test(t))
        if (text) return { kind: /** @type {const} */ ('text'), schema: { type: 'string' } }
        if (types.length) return { kind: /** @type {const} */ ('binary'), schema: { type: 'string', format: 'binary' } }
        return null
      }
      const b = pick(content)
      const responses = Object.entries(o.responses ?? {}).map(([status, r]) => {
        const rr = /** @type {any} */ (r)
        const real = rr?.$ref ? resolveRef(doc, rr.$ref) : rr
        return { status, real: real ?? {} }
      })
      const ok = responses.find((r) => /^2/.test(r.status))
      const okBody = ok ? pick(ok.real.content ?? {}) : null
      ops.push({
        id: `${ns}.${name}`,
        ns,
        name,
        method: method.toUpperCase(),
        path,
        summary: doc1(o.summary ?? o.description),
        deprecated: !!o.deprecated,
        params: [...byKey.values()].filter((p) => p.in !== 'cookie'),
        body: b ? { ...b, required: !!rb?.required } : null,
        response: okBody ? { kind: okBody.kind === 'form' || okBody.kind === 'urlencoded' ? 'json' : okBody.kind, schema: okBody.schema } : { kind: 'none', schema: null },
        errors: responses.filter((r) => !/^2/.test(r.status)).map((r) => {
          const p = pick(r.real.content ?? {})
          return { status: r.status, schema: p?.schema ?? null, kind: p?.kind ?? 'none' }
        }),
        security: [...new Set((o.security ?? doc.security ?? []).flatMap((/** @type {any} */ s) => Object.keys(s)))],
        typeBase: pascal(`${ns} ${name}`),
        // (declared: `x-idempotent` — a POST with an idempotency key, say; else its method's, at run time)
        ...(typeof o['x-idempotent'] == 'boolean' && { idempotent: o['x-idempotent'] }),
      })
    }
  }
  return ops
}

// ---------------------------------------------------------------- TypeScript

/**
 * a schema as a TypeScript type (named schemas by their names; circular references are named, so fine)
 * @param {any} s @param {Map<string, string>} names @returns {string}
 */
function typeOf(s, names, depth = 0) {
  if (!s || typeof s !== 'object' || depth > 40) return 'unknown'
  if (s.$ref) return names.get(s.$ref) ?? 'unknown'
  const nullable = s.nullable === true || (Array.isArray(s.type) && s.type.includes('null'))
  const or = (/** @type {string} */ t) => (nullable && t !== 'unknown' && t !== 'null' ? `${t} | null` : t)
  if (s.const !== undefined) return or(JSON.stringify(s.const))
  if (Array.isArray(s.enum)) return or(s.enum.map((/** @type {any} */ v) => (v === null ? 'null' : JSON.stringify(v))).join(' | ') || 'never')
  if (s.oneOf || s.anyOf) return or([...new Set((s.oneOf ?? s.anyOf).map((/** @type {any} */ x) => paren(typeOf(x, names, depth + 1))))].join(' | '))
  if (s.allOf) {
    /** @type {string[]} */ const own = s.properties ? [objectOf(s, names, depth)] : []
    return or([...s.allOf.map((/** @type {any} */ x) => paren(typeOf(x, names, depth + 1))), ...own].join(' & '))
  }
  const t = Array.isArray(s.type) ? s.type.filter((/** @type {string} */ x) => x !== 'null') : s.type ? [s.type] : s.properties || s.additionalProperties ? ['object'] : s.items ? ['array'] : []
  if (!t.length) return nullable ? 'unknown' : 'unknown'
  const one = (/** @type {string} */ k) => {
    if (k === 'string') return s.format === 'binary' ? 'Blob' : 'string'
    if (k === 'integer' || k === 'number') return 'number'
    if (k === 'boolean') return 'boolean'
    if (k === 'array') return `${paren(typeOf(s.items, names, depth + 1))}[]`
    if (k === 'object') return objectOf(s, names, depth)
    if (k === 'null') return 'null'
    return 'unknown'
  }
  return or(t.map(one).join(' | '))
}
const paren = (/** @type {string} */ t) => (/[|&]/.test(t) && !/^\{[\s\S]*\}$/.test(t) ? `(${t})` : t)
/** @param {any} s @param {Map<string, string>} names @returns {string} */
function objectOf(s, names, depth = 0) {
  const req = new Set(s.required ?? [])
  /** @type {string[]} */ const lines = Object.entries(s.properties ?? {}).map(([k, v]) => {
    const d = doc1(/** @type {any} */ (v)?.description)
    return `${d ? `/** ${d} */ ` : ''}${prop(k)}${req.has(k) ? '' : '?'}: ${typeOf(v, names, depth + 1)}`
  })
  const extra = s.additionalProperties
  if (extra === true || (extra && typeof extra === 'object')) lines.push(`[key: string]: ${extra === true ? 'unknown' : typeOf(extra, names, depth + 1)}`)
  return lines.length ? `{ ${lines.join('; ')} }` : extra === false ? '{}' : 'Record<string, unknown>'
}

/**
 * A request body's form fields (`form(api.users.create)`): each primitive property a field, nested
 * objects flattened (`address.city`), with what native constraint validation can check — required,
 * type (email, url, date, number, checkbox), length, range, step, pattern (uuid) — and enums. Arrays
 * and what has no input are left out (`skipped`), for the submit to add.
 * @param {any} doc @param {any} schema
 */
export function formFields(doc, schema) {
  /** @type {Record<string, Record<string, any>>} */ const fields = {}
  /** @type {string[]} */ const skipped = []
  const real = (/** @type {any} */ s, depth = 0) => {
    let x = s
    for (let i = 0; x?.$ref && i < 20; i++) x = resolveRef(doc, x.$ref)
    if (!x || depth > 8) return {}
    // (a nullable union, `anyOf: [T, { type: 'null' }]`: T)
    const alts = x.anyOf ?? x.oneOf
    if (alts) {
      const nonNull = alts.filter((/** @type {any} */ a) => a?.type !== 'null')
      if (nonNull.length === 1) return real(nonNull[0], depth + 1)
    }
    if (x.allOf) {
      /** @type {any} */ const merged = { type: 'object', properties: {}, required: [] }
      for (const part of [...x.allOf, { ...x, allOf: undefined }]) {
        const r = real(part, depth + 1)
        Object.assign(merged.properties, r.properties ?? {})
        merged.required.push(...(r.required ?? []))
      }
      return merged
    }
    return x
  }
  const walk = (/** @type {any} */ s, /** @type {string} */ prefix, /** @type {boolean} */ parentRequired, depth = 0) => {
    const o = real(s)
    const req = new Set(o.required ?? [])
    for (const [k, v] of Object.entries(o.properties ?? {})) {
      const p = real(v)
      const name = prefix + k
      const required = parentRequired && req.has(k)
      if (p.readOnly) continue
      const t = Array.isArray(p.type) ? p.type.find((/** @type {string} */ x) => x !== 'null') : p.type ?? (p.properties ? 'object' : p.enum ? typeof p.enum[0] : undefined)
      if (t === 'object' && p.properties && depth < 4) {
        walk(p, name + '.', required, depth + 1)
        continue
      }
      /** @type {Record<string, any>} */ const rule = {}
      if (required) rule.required = true
      if (Array.isArray(p.enum)) rule.enum = p.enum.filter((/** @type {any} */ x) => x !== null)
      else if (t === 'string') {
        const f = p.format
        if (f === 'binary') {
          skipped.push(name)
          continue
        }
        const type = f === 'email' ? 'email' : f === 'date' ? 'date' : f === 'uri' || f === 'url' ? 'url' : f === 'password' || /password/i.test(k) ? 'password' : /phone|tel/i.test(k) ? 'tel' : null
        if (type) rule.type = type
        if (p.minLength !== undefined) rule.minLength = p.minLength
        if (p.maxLength !== undefined) rule.maxLength = p.maxLength
        if (p.pattern) rule.pattern = p.pattern
        else if (f === 'uuid') rule.pattern = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
      } else if (t === 'integer' || t === 'number') {
        rule.type = 'number'
        const min = typeof p.exclusiveMinimum === 'number' ? p.exclusiveMinimum : p.minimum
        const max = typeof p.exclusiveMaximum === 'number' ? p.exclusiveMaximum : p.maximum
        if (min !== undefined) rule.min = min
        if (max !== undefined) rule.max = max
        if (t === 'integer') rule.step = 1
        else if (p.multipleOf) rule.step = p.multipleOf
      } else if (t === 'boolean') rule.type = 'checkbox'
      else {
        skipped.push(name)
        continue
      }
      fields[name] = rule
    }
  }
  walk(schema, '', true)
  return { fields, skipped }
}

/**
 * Generate the client: `index.ts` (types, the operations, a small `fetch` caller), and with
 * `validate`, `validate.ts` (each response checked against its schema in dev, QX-API-CONTRACT;
 * loaded only behind `import.meta.env.DEV`, so `compress` drops it).
 * @param {any} doc a normalized OpenAPI 3 document @param {{ source: string, hash: string, validate?: boolean }} o
 */
export function generate(doc, o) {
  const schemas = doc.components?.schemas ?? {}
  /** @type {Map<string, string>} */ const names = new Map()
  const usedNames = new Set()
  for (const k of Object.keys(schemas)) {
    let n = pascal(k)
    for (let i = 2; usedNames.has(n); i++) n = pascal(k) + i
    usedNames.add(n)
    names.set(`#/components/schemas/${k.replaceAll('~', '~0').replaceAll('/', '~1')}`, n)
  }
  const ops = operations(doc)
  const out = []
  out.push(`// Generated by \`qatjs api\` from ${o.source}. Do not edit: run \`qatjs api\` to regenerate.`)
  out.push(`// schema: ${API_SCHEMA} · source sha256: ${o.hash}`)
  out.push(`// ${doc.info?.title ?? 'API'} ${doc.info?.version ?? ''} (OpenAPI ${doc.openapi})`.trimEnd())
  out.push('/* eslint-disable */')
  out.push('')
  out.push(`/** what generated this file: \`qatjs check --api-drift\` compares \`hash\` with the source's */`)
  out.push(`export const meta = { schema: ${API_SCHEMA}, source: ${JSON.stringify(o.source)}, hash: ${JSON.stringify(o.hash)} } as const`)
  out.push('')
  out.push('// ---------------------------------------------------------------- schemas')
  out.push('')
  for (const [k, v] of Object.entries(schemas)) {
    const n = /** @type {string} */ (names.get(`#/components/schemas/${k.replaceAll('~', '~0').replaceAll('/', '~1')}`))
    const d = doc1(/** @type {any} */ (v)?.description)
    const t = typeOf(v, names)
    if (d) out.push(`/** ${d} */`)
    out.push(t.startsWith('{ ') && !/^\{[^}]*\}\s*[|&]/.test(t) && t.endsWith('}') ? `export interface ${n} ${t}` : `export type ${n} = ${t}`)
  }
  out.push('')
  out.push('// ---------------------------------------------------------------- operations')
  out.push('')
  /** @type {Record<string, any>} */ const specs = {}
  for (const op of ops) {
    const fields = op.params.map((p) => `${prop(p.name)}${p.required ? '' : '?'}: ${typeOf(p.schema, names)}`)
    if (op.body) fields.push(`body${op.body.required ? '' : '?'}: ${op.body.kind === 'binary' ? 'Blob' : op.body.kind === 'text' ? 'string' : typeOf(op.body.schema, names)}`)
    out.push(`/** ${op.method} ${op.path} */`)
    out.push(`export type ${op.typeBase}Params = ${fields.length ? `{ ${fields.join('; ')} }` : 'Record<string, never>'}`)
    out.push(`export type ${op.typeBase}Response = ${op.response.kind === 'none' ? 'void' : op.response.kind === 'binary' ? 'Blob' : op.response.kind === 'text' ? 'string' : typeOf(op.response.schema, names)}`)
    const errs = op.errors.map((e) => `{ status: ${e.status === 'default' || /X/i.test(e.status) ? 'number' : Number(e.status)}; body: ${e.schema ? typeOf(e.schema, names) : 'unknown'} }`)
    out.push(`export type ${op.typeBase}Error = ${errs.length ? errs.join(' | ') : '{ status: number; body: unknown }'}`)
    specs[op.id] = op
  }
  out.push('')
  out.push('// ---------------------------------------------------------------- the client')
  out.push('')
  out.push(RUNTIME(doc.servers?.[0]?.url ?? '', !!o.validate))
  out.push('')
  /** @type {Map<string, Operation[]>} */ const byNs = new Map()
  for (const op of ops) byNs.set(op.ns, [...(byNs.get(op.ns) ?? []), op])
  out.push('/**')
  out.push(' * The operations, one namespace per tag: `api.users.get({ id }, { signal })`. In a load, the')
  out.push(" * compiler keys it by operation and params (`['users.get', { id }]`) unless `key` is given.")
  out.push(' */')
  out.push('export const api = {')
  for (const [ns, list] of byNs) {
    out.push(`  ${prop(ns)}: {`)
    for (const op of list) {
      const spec = { path: op.params.filter((p) => p.in === 'path').map((p) => p.name), query: op.params.filter((p) => p.in === 'query').map((p) => p.name), header: op.params.filter((p) => p.in === 'header').map((p) => p.name), body: op.body?.kind ?? null, response: op.response.kind, ...(op.idempotent !== undefined && { idempotent: op.idempotent }) }
      const optional = !op.params.some((p) => p.required) && !op.body?.required
      if (op.summary || op.deprecated) out.push(`    /** ${op.deprecated ? '@deprecated ' : ''}${op.method} ${op.path}${op.summary ? ` — ${op.summary}` : ''} */`)
      else out.push(`    /** ${op.method} ${op.path} */`)
      out.push(`    ${prop(op.name)}: operation<${op.typeBase}Params, ${op.typeBase}Response, ${op.typeBase}Error, ${optional}>(${JSON.stringify(op.id)}, ${JSON.stringify(op.method)}, ${JSON.stringify(op.path)}, ${JSON.stringify(spec)}, ${optional}),`)
    }
    out.push('  },')
  }
  out.push('}')
  out.push('')
  // each operation with an object body: its form (`form(api.users.create)`: the compiler passes it)
  const forms = []
  for (const op of ops) {
    if (!op.body || !['json', 'form', 'urlencoded'].includes(op.body.kind)) continue
    const { fields, skipped } = formFields(doc, op.body.schema)
    if (!Object.keys(fields).length) continue
    forms.push(`/** ${op.method} ${op.path}: the body's form fields (\`form(api.${op.ns}.${op.name})\`)${skipped.length ? `; not fields: ${skipped.join(', ')}` : ''} */`)
    forms.push(`export const ${op.typeBase}Form = { op: ${JSON.stringify(op.id)}, body: ${JSON.stringify(op.body.kind)}, fields: ${JSON.stringify(fields)}, skipped: ${JSON.stringify(skipped)} } as const`)
  }
  if (forms.length) out.push('// ---------------------------------------------------------------- forms', '', ...forms, '')
  out.push('/** the error an operation throws: `catch (e) { if (e instanceof ApiError) (e as ErrorOf<\'users.get\'>).body }` */')
  out.push('export type ErrorOf<K extends keyof Operations> = ApiError<Operations[K][\'error\']>')
  out.push('')
  out.push('/** an operation by its id (`users.get`): its params, response and error types */')
  out.push('export interface Operations {')
  for (const op of ops) out.push(`  ${JSON.stringify(op.id)}: { params: ${op.typeBase}Params; response: ${op.typeBase}Response; error: ${op.typeBase}Error; method: ${JSON.stringify(op.method)}; path: ${JSON.stringify(op.path)} }`)
  out.push('}')
  out.push('')
  /** @type {Record<string, string>} */ const files = { 'index.ts': out.join('\n') }
  if (o.validate) files['validate.ts'] = validator(doc, ops, o)
  return { files, operations: ops }
}

/** the caller every operation shares (inlined: the client has no runtime dependency but `fetch`) */
const RUNTIME = (/** @type {string} */ base, /** @type {boolean} */ validate) => `/** per call: the load's \`{ signal }\` (pass it on), extra headers */
export interface CallInit { signal?: AbortSignal; headers?: Record<string, string> }

/** a response outside 2xx: \`status\` and the parsed \`body\` (typed by the operation's declared responses) */
export class ApiError<E extends { status: number; body: unknown } = { status: number; body: unknown }> extends Error {
  readonly status: E['status']
  readonly body: E['body']
  constructor(
    readonly operation: string,
    error: E,
  ) {
    super(\`\${operation}: HTTP \${error.status}\`)
    this.status = error.status
    this.body = error.body
  }
}

const config: { base: string; headers: Record<string, string> | (() => Record<string, string>); fetch: typeof fetch } = { base: ${JSON.stringify(base)}, headers: {}, fetch: (input, init) => fetch(input, init) }
/** where requests go and with what: \`configure({ base: '/api', headers: () => ({ authorization: … }) })\` */
export function configure(c: Partial<typeof config>) {
  Object.assign(config, c)
}

type Spec = { path: string[]; query: string[]; header: string[]; body: string | null; response: string; idempotent?: boolean }
/** an operation's function: \`params\` may be left out when none is required */
type Call<P, R, O extends boolean> = (O extends true ? (params?: P, init?: CallInit) => Promise<R> : (params: P, init?: CallInit) => Promise<R>) & {
  /** may run twice with one effect (its method's, or the document's \`x-idempotent\`): \`@qatjs/load/retry\` retries it */
  idempotent: boolean
}
function operation<P, R, E extends { status: number; body: unknown }, O extends boolean>(id: string, method: string, path: string, spec: Spec, optional: O): Call<P, R, O> {
  void optional
  const call = async (params: P = {} as P, init: CallInit = {}): Promise<R> => {
    const p = params as Record<string, any>
    let url = path.replace(/\\{([^}]+)\\}/g, (_, k) => encodeURIComponent(String(p[k])))
    const q = new URLSearchParams()
    for (const k of spec.query) {
      const v = p[k]
      if (v === undefined || v === null) continue
      for (const x of Array.isArray(v) ? v : [v]) q.append(k, typeof x === 'object' ? JSON.stringify(x) : String(x))
    }
    if (q.size) url += '?' + q
    const headers: Record<string, string> = { ...(typeof config.headers === 'function' ? config.headers() : config.headers), ...init.headers }
    for (const k of spec.header) if (p[k] !== undefined) headers[k] = String(p[k])
    let body: BodyInit | undefined
    if (spec.body === 'json' && p.body !== undefined) (body = JSON.stringify(p.body)), (headers['content-type'] ??= 'application/json')
    else if (spec.body === 'form' && p.body !== undefined) body = p.body instanceof FormData ? p.body : formData(p.body)
    else if (spec.body === 'urlencoded' && p.body !== undefined) body = new URLSearchParams(p.body)
    else if (p.body !== undefined) body = p.body
    const res = await config.fetch(config.base + url, { method, headers, body, signal: init.signal })
    const type = res.headers.get('content-type') ?? ''
    const data = res.status === 204 || method === 'HEAD' ? undefined : /json/.test(type) ? await res.json() : spec.response === 'binary' || /octet|image|pdf|zip/.test(type) ? await res.blob() : await res.text()
${validate ? `    // @ts-ignore: import.meta.env is typed by the app's env.d.ts (qatjs dev and qatjs check write it)\n    if (import.meta.env?.DEV) (await import('./validate.ts')).check(id, res.status, data)\n` : ''}    if (!res.ok) throw new ApiError<E>(id, { status: res.status, body: data } as E)
    return data as R
  }
  return Object.assign(call, { idempotent: spec.idempotent ?? /^(GET|HEAD|OPTIONS|PUT|DELETE)$/.test(method) }) as Call<P, R, O>
}
function formData(o: Record<string, any>) {
  const f = new FormData()
  for (const [k, v] of Object.entries(o)) if (v !== undefined) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x instanceof Blob ? x : typeof x === 'object' ? JSON.stringify(x) : String(x))
  return f
}`

/** validate.ts: each operation's response schemas, and a small checker (dev only) */
function validator(/** @type {any} */ doc, /** @type {Operation[]} */ ops, /** @type {{ source: string, hash: string }} */ o) {
  /** @type {Record<string, Record<string, any>>} */ const table = {}
  for (const op of ops) {
    /** @type {Record<string, any>} */ const by = {}
    if (op.response.kind === 'json') by['2xx'] = op.response.schema
    for (const e of op.errors) if (e.kind === 'json' && e.schema) by[e.status] = e.schema
    table[op.id] = by
  }
  return `// Generated by \`qatjs api --validate\` from ${o.source}. Do not edit.
// schema: ${API_SCHEMA} · source sha256: ${o.hash}
// Dev only: index.ts loads it behind \`import.meta.env.DEV\`, so \`qatjs compress\` leaves it out.
/* eslint-disable */
const schemas: Record<string, any> = ${JSON.stringify(doc.components?.schemas ?? {})}
const responses: Record<string, Record<string, any>> = ${JSON.stringify(table)}

/** QX-API-CONTRACT: a response that does not match its declared schema, with the JSON path */
export function check(op: string, status: number, body: unknown) {
  const by = responses[op]
  if (!by) return
  const s = by[String(status)] ?? (status >= 200 && status < 300 ? by['2xx'] : by[\`\${String(status)[0]}XX\`] ?? by.default)
  if (!s) return
  const problems: string[] = []
  walk(s, body, '$', problems, 0)
  if (problems.length) console.warn(\`QX-API-CONTRACT \${op} (\${status}): \${problems.slice(0, 5).join('; ')}\${problems.length > 5 ? \` (+\${problems.length - 5} more)\` : ''}\`)
}
function walk(s: any, v: any, path: string, out: string[], depth: number): void {
  if (!s || depth > 32) return
  if (s.$ref) return walk(schemas[decodeURIComponent(s.$ref.split('/').pop())], v, path, out, depth + 1)
  if (v === null && (s.nullable || (Array.isArray(s.type) && s.type.includes('null')))) return
  if (s.allOf) return s.allOf.forEach((x: any) => walk(x, v, path, out, depth + 1))
  if (s.oneOf || s.anyOf) {
    const ok = (s.oneOf ?? s.anyOf).some((x: any) => { const p: string[] = []; walk(x, v, path, p, depth + 1); return !p.length })
    if (!ok) out.push(\`\${path}: matches none of \${(s.oneOf ?? s.anyOf).length} alternatives\`)
    return
  }
  if (s.enum && !s.enum.includes(v)) return void out.push(\`\${path}: \${JSON.stringify(v)} is not one of \${JSON.stringify(s.enum)}\`)
  const t = Array.isArray(s.type) ? s.type : s.type ? [s.type] : s.properties ? ['object'] : []
  if (!t.length) return
  const is = (k: string) => k === 'integer' ? Number.isInteger(v) : k === 'number' ? typeof v === 'number' : k === 'array' ? Array.isArray(v) : k === 'object' ? !!v && typeof v === 'object' && !Array.isArray(v) : k === 'null' ? v === null : typeof v === k
  if (!t.some(is)) return void out.push(\`\${path}: expected \${t.join(' | ')}, got \${v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v}\`)
  if (Array.isArray(v) && s.items) v.forEach((x, i) => walk(s.items, x, \`\${path}[\${i}]\`, out, depth + 1))
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of s.required ?? []) if (!(k in v)) out.push(\`\${path}.\${k}: required, missing\`)
    for (const [k, x] of Object.entries(s.properties ?? {})) if (k in v) walk(x, v[k], \`\${path}.\${k}\`, out, depth + 1)
  }
}
`
}

// ---------------------------------------------------------------- the command

/** where the generated client lives and what it was generated from (`package.json#qat.api`) */
export function apiConfig(/** @type {string} */ root) {
  const file = join(root, 'package.json')
  const pkg = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  return /** @type {{ source?: string, out?: string, validate?: boolean } | undefined} */ (pkg.qat?.api)
}

/**
 * `qatjs api [source] [--out dir] [--header "Name: value"] [--validate]`: generate the client, record
 * `{ source, out }` in package.json (never a header or token), write `out/index.ts` (and
 * `validate.ts`). Returns what was written.
 * @param {ApiOptions} o
 */
export async function api(o = {}) {
  const root = o.root ?? process.cwd()
  const saved = apiConfig(root)
  const source = o.source ?? saved?.source
  if (!source) throw new Error('qatjs api: no source — `qatjs api ./openapi.json` or `qatjs api https://host/openapi.json` (then `qatjs api` alone regenerates)')
  const out = o.out ?? saved?.out ?? 'src/api'
  const validate = o.validate ?? saved?.validate ?? false
  const { doc, warnings } = await loadSource(source, { root, headers: o.headers, fetch: o.fetch })
  const hash = hashOf(doc)
  const { files, operations: ops } = generate(doc, { source, hash, validate })
  const dir = resolve(root, out)
  // (the forms bound to the client as it was: what this regeneration changes under them)
  /** @type {any[]} */ let drift = []
  if (o.graph) drift = formDrift(o.graph, contracts(doc))
  mkdirSync(dir, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  // (the security schemes' scopes: the permissions @qatjs/policy reads when the app has no policy.json)
  const scopes = (await import('./policy.js')).scopesOf(doc)
  if (Object.keys(scopes).length) writeFileSync(join(dir, 'permissions.json'), JSON.stringify({ $comment: `the OAuth scopes of ${source}'s security schemes (qatjs api): @qatjs/policy's permissions without a policy.json`, permissions: scopes }, null, 2) + '\n')
  else if (existsSync(join(dir, 'permissions.json'))) rmSync(join(dir, 'permissions.json'))
  if (!validate && existsSync(join(dir, 'validate.ts'))) rmSync(join(dir, 'validate.ts'))
  // (package.json#qat.api: the source and where the client is; a token or header never)
  const pkgFile = join(root, 'package.json')
  if (existsSync(pkgFile)) {
    const text = readFileSync(pkgFile, 'utf8')
    const pkg = JSON.parse(text)
    const next = { source, out: relative(root, dir).split('\\').join('/') || '.', ...(validate ? { validate: true } : {}) }
    if (JSON.stringify(pkg.qat?.api) !== JSON.stringify(next)) {
      pkg.qat = { ...(pkg.qat ?? {}), api: next }
      writeFileSync(pkgFile, JSON.stringify(pkg, null, /^\{\n(\t| +)/.exec(text)?.[1] ?? 2) + '\n')
    }
  }
  return { out: dir, files: Object.keys(files).map((f) => join(dir, f)), operations: ops.length, hash, warnings, drift }
}

// ---------------------------------------------------------------- forms on the contract

/** each operation's form contract as `qatjs api` would generate it now (id → field → rule) */
export function contracts(/** @type {any} */ doc) {
  /** @type {Record<string, Record<string, { type: string, required: boolean, enum?: unknown[] }>>} */ const out = {}
  for (const op of operations(doc)) {
    if (!op.body || !['json', 'form', 'urlencoded'].includes(op.body.kind)) continue
    const { fields } = formFields(doc, op.body.schema)
    if (Object.keys(fields).length) out[op.id] = Object.fromEntries(Object.entries(fields).map(([k, r]) => [k, { type: r.type ?? (r.enum ? 'enum' : 'text'), required: !!r.required, ...(r.enum ? { enum: r.enum } : {}) }]))
  }
  return out
}

/** where a node is in its file, for a diagnostic */
const at = (/** @type {any} */ n) => ({ file: String(n.id).split('#')[0], line: n.span?.[0] ?? 1, col: n.span?.[1] ?? 1 })

/** the forms bound to operations: [form node, operation node] (graph `calls` from a form to an operation) */
function boundForms(/** @type {{ nodes: any[], edges: [string, string, string][] }} */ g) {
  const byId = new Map(g.nodes.map((n) => [n.id, n]))
  return g.edges.filter(([a, k, b]) => k === 'calls' && byId.get(a)?.kind === 'form' && byId.get(b)?.kind === 'operation').map(([a, , b]) => [byId.get(a), byId.get(b)])
}

/** QX-FORM-UNKNOWN-FIELD: a form binds a field its operation's body does not have */
export function unknownFields(/** @type {{ nodes: any[], edges: [string, string, string][] }} */ g) {
  const out = []
  for (const [form, op] of boundForms(g))
    for (const f of form.fields ?? [])
      if (op.fields && !op.fields.includes(f)) out.push({ ...at(form), code: 'QX-FORM-UNKNOWN-FIELD', severity: 'error', message: `${form.id} binds the field '${f}', which ${op.id.split('#')[1]?.replace(/^api\./, '') ?? op.id} (${op.name ?? ''}) has no counterpart for in its request body; its fields: ${op.fields.join(', ')}` })
  return out
}

/**
 * QX-FORM-SCHEMA-DRIFT: the contract as it is now (`next`, from the source) against the one the
 * client was generated from (the graph's operation nodes), for each field a bound form uses —
 * required added, type changed, removed, an enum member removed.
 * @param {{ nodes: any[], edges: [string, string, string][] }} g @param {ReturnType<typeof contracts>} next
 */
export function formDrift(g, next) {
  const out = []
  for (const [form, op] of boundForms(g)) {
    const id = String(op.id).split('#')[1]?.replace(/^api\./, '') ?? ''
    const before = op.contract ?? {}
    const after = next[id] ?? {}
    for (const f of form.fields ?? Object.keys(before)) {
      const a = before[f]
      const b = after[f]
      if (!a) continue
      /** @type {string[]} */ const what = []
      if (!b) what.push('removed')
      else {
        if (b.required && !a.required) what.push('now required')
        if (b.type !== a.type) what.push(`type ${a.type} → ${b.type}`)
        const gone = (a.enum ?? []).filter((/** @type {unknown} */ x) => !(b.enum ?? []).includes(x))
        if (a.enum && gone.length) what.push(`enum member${gone.length > 1 ? 's' : ''} ${gone.map((/** @type {unknown} */ x) => JSON.stringify(x)).join(', ')} removed`)
      }
      for (const w of what) out.push({ ...at(form), code: 'QX-FORM-SCHEMA-DRIFT', severity: 'warning', message: `${form.id}: the field '${f}' of ${id}: ${w} — run \`qatjs api\` and update the form`, field: f, change: w })
    }
  }
  return out
}

// ---------------------------------------------------------------- drift

/** the hash a generated client records (its header), or null */
export function generatedHash(/** @type {string} */ dir) {
  const f = join(dir, 'index.ts')
  if (!existsSync(f)) return null
  return /source sha256: ([0-9a-f]{64})/.exec(readFileSync(f, 'utf8').slice(0, 600))?.[1] ?? null
}

/**
 * `qatjs check --api-drift`: the source fetched (or read) again; when its hash differs from the
 * generated client's, which operations changed (added, removed, changed) and, from the program
 * graph, the components and modules that call each.
 * @param {{ root: string, headers?: Record<string, string>, fetch?: typeof fetch, graph?: { nodes: any[], edges: [string, string, string][] } | null }} o
 */
export async function apiDrift(o) {
  const cfg = apiConfig(o.root)
  if (!cfg?.source) return { configured: false, drift: false, diagnostics: [] }
  const dir = resolve(o.root, cfg.out ?? 'src/api')
  const recorded = generatedHash(dir)
  const { doc } = await loadSource(cfg.source, { root: o.root, headers: o.headers, fetch: o.fetch })
  const hash = hashOf(doc)
  if (recorded === hash) return { configured: true, drift: false, hash, diagnostics: [] }
  // the operations as generated (from the client's Operations table) and as the source has them now
  const text = existsSync(join(dir, 'index.ts')) ? readFileSync(join(dir, 'index.ts'), 'utf8') : ''
  /** @type {Map<string, string>} */ const before = new Map()
  for (const m of text.matchAll(/^  "([^"]+)": (\{ params: .*\})$/gm)) before.set(m[1], m[2])
  const now = generate(doc, { source: cfg.source, hash })
  /** @type {Map<string, string>} */ const after = new Map()
  for (const m of now.files['index.ts'].matchAll(/^  "([^"]+)": (\{ params: .*\})$/gm)) after.set(m[1], m[2])
  // (the types an operation names changed too when a schema it uses did: compare the expanded types)
  const expand = (/** @type {string} */ src, /** @type {string} */ sig) => {
    const types = new Map([...src.matchAll(/^export (?:type|interface) (\w+)(?: =)? (.*)$/gm)].map((m) => [m[1], m[2]]))
    const seen = new Set()
    /** @type {(s: string, d?: number) => string} */
    const go = (s, d = 0) => (d > 6 ? s : s.replace(/\b[A-Z]\w*\b/g, (n) => (types.has(n) && !seen.has(n) ? (seen.add(n), go(/** @type {string} */ (types.get(n)), d + 1)) : n)))
    return go(sig)
  }
  /** @type {{ op: string, change: 'added' | 'removed' | 'changed' }[]} */ const changed = []
  for (const id of after.keys()) if (!before.has(id)) changed.push({ op: id, change: 'added' })
  for (const [id, sig] of before) {
    if (!after.has(id)) changed.push({ op: id, change: 'removed' })
    else if (expand(text, sig) !== expand(now.files['index.ts'], /** @type {string} */ (after.get(id)))) changed.push({ op: id, change: 'changed' })
  }
  // callers from the graph: what `calls` each operation's node (`<out>/index.ts#api.<ns>.<op>`)
  const rel = relative(o.root, join(dir, 'index.ts')).split('\\').join('/')
  /** @type {Map<string, string[]>} */ const callers = new Map()
  for (const [from, kind, to] of o.graph?.edges ?? []) {
    if (kind !== 'calls' || !to.startsWith(rel + '#api.')) continue
    const op = to.slice(rel.length + 5)
    const comp = from.includes('#') ? from.slice(0, from.indexOf('#')) + '#' + from.slice(from.indexOf('#') + 1).split('.')[0] : from
    callers.set(op, [...new Set([...(callers.get(op) ?? []), comp])])
  }
  const diagnostics = changed.map((c) => ({
    file: rel,
    line: 1,
    col: 1,
    code: 'QX-API-DRIFT',
    severity: 'warning',
    message: `${c.op} ${c.change} in ${cfg.source}${(callers.get(c.op) ?? []).length ? `; called by ${(callers.get(c.op) ?? []).join(', ')}` : ''} — run \`qatjs api\` to regenerate`,
    op: c.op,
    change: c.change,
    callers: callers.get(c.op) ?? [],
  }))
  if (o.graph) diagnostics.push(.../** @type {any[]} */ (formDrift(o.graph, contracts(doc))))
  if (!diagnostics.length) diagnostics.push({ file: rel, line: 1, col: 1, code: 'QX-API-DRIFT', severity: 'warning', message: `${cfg.source} changed (sha256 ${hash.slice(0, 12)}, the client has ${recorded?.slice(0, 12) ?? 'none'}), with no operation signature changed — run \`qatjs api\` to regenerate`, op: '', change: 'changed', callers: [] })
  return { configured: true, drift: true, hash, recorded, diagnostics }
}

