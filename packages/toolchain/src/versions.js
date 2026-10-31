// The live version transition's build side (11b B2, D300). `qat compress` writes dist/versions.json:
// this build (its id, chunks, which chunk each module is in, its routes, each component's state
// signature, each store's fields and version, the `qat api` operations) and the previous builds,
// newest first, up to `package.json#qat.retain` (3). Their chunks stay in dist/assets: a session
// opened on an older build keeps loading its own (level 0). The client (`qat/version`) reads the
// file at navigation and on `visibilitychange`; the rest of it is what a live switch compares.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'oxc-parser'
import { stamp } from '@qat/schemas'

/** how many earlier builds a deploy keeps (their chunks and their entries) */
export const retainOf = (/** @type {string} */ root) => {
  const n = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).qat?.retain
  return Number.isInteger(n) && n >= 0 ? n : 3
}

/** the versions.json an earlier build left, or null */
export function readVersions(/** @type {string} */ outDir) {
  try {
    const v = JSON.parse(readFileSync(join(outDir, 'versions.json'), 'utf8'))
    return v?.current?.id ? v : null
  } catch {
    return null
  }
}

/** the chunks of the earlier builds to keep (paths in dist), newest first */
export const retained = (/** @type {any} */ prev, /** @type {number} */ n) => (prev ? [prev.current, ...(prev.previous ?? [])].slice(0, n).flatMap((v) => v.chunks) : [])

/** each component's state signature, from the program graph: its state, derived, load and form names, with their kinds and domains */
export function signatures(/** @type {{ nodes: any[] }} */ graph) {
  /** @type {Record<string, string[]>} */ const own = {}
  for (const n of graph.nodes) if (['state', 'load', 'form', 'derived', 'prop'].includes(n.kind) && n.in?.includes('#')) (own[n.in] ??= []).push(`${n.kind}:${n.id.slice(n.in.length + 1)}${n.domain ? ':' + [...n.domain].sort().join('|') : ''}`)
  /** @type {Record<string, string>} */ const out = {}
  for (const n of graph.nodes) if (n.kind === 'component') out[n.id] = createHash('sha256').update((own[n.id] ?? []).sort().join('\n')).digest('hex').slice(0, 12)
  return out
}

/** an initializer without its parentheses and type casts (a JSDoc cast in parentheses, `[] as T[]`) */
const bare = (/** @type {any} */ v) => {
  while (v && (v.type === 'ParenthesizedExpression' || v.type === 'TSAsExpression' || v.type === 'TSSatisfiesExpression')) v = v.expression
  return v
}
/** a value's shape, from its initializer: what a migration compares */
const shapeOf = (/** @type {any} */ v) => {
  v = bare(v)
  if (!v) return 'unknown'
  if (v.type === 'Literal') return v.value === null ? 'null' : typeof v.value
  if (v.type === 'TemplateLiteral') return 'string'
  if (v.type === 'ArrayExpression') return 'array'
  if (v.type === 'ObjectExpression') return 'object'
  if (v.type === 'UnaryExpression' && v.operator === '-') return 'number'
  return 'unknown'
}
/** a value a missing field can start as (a migration fills it in): null, [], 0, '', false, {} */
const defaultable = (/** @type {any} */ v) => ((v = bare(v)), v?.type === 'Literal' && (v.value === null || v.value === 0 || v.value === '' || v.value === false)) || (v?.type === 'ArrayExpression' && !v.elements.length) || (v?.type === 'ObjectExpression' && !v.properties.length)

/**
 * Each store of the program graph: its `state` fields (shape, and the initializer when a missing one
 * can start as it), its `version` and the versions its `migrate` handles. Read from its module.
 * @param {string} root @param {{ nodes: any[] }} graph
 */
export function storeShapes(root, graph) {
  /** @type {Record<string, { version: number, fields: Record<string, { shape: string, start?: unknown }>, migrate: number[] }>} */ const out = {}
  for (const n of graph.nodes.filter((x) => x.kind === 'store')) {
    const [file, name] = n.id.split('#')
    const path = join(root, file)
    if (!existsSync(path)) continue
    const code = readFileSync(path, 'utf8')
    const { program } = parseSync(path, code)
    /** @type {any} */ let def = null
    const visit = (/** @type {any} */ x) => {
      if (!x || typeof x !== 'object' || def) return
      if (x.type === 'VariableDeclarator' && x.id?.name === name && x.init?.type === 'CallExpression' && x.init.arguments[0]?.type === 'ObjectExpression') def = x.init.arguments[0]
      for (const k in x) if (k !== 'parent') Array.isArray(x[k]) ? x[k].forEach(visit) : x[k] && typeof x[k] === 'object' && visit(x[k])
    }
    visit(program)
    if (!def) continue
    const prop = (/** @type {string} */ k) => def.properties.find((/** @type {any} */ p) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === k)?.value
    const state = prop('state')
    /** @type {Record<string, { shape: string, start?: unknown }>} */ const fields = {}
    if (state?.type === 'ObjectExpression')
      for (const p of state.properties) {
        if (p.type !== 'Property' || p.computed) continue
        const v = bare(p.value)
        fields[p.key.name ?? p.key.value] = { shape: shapeOf(v), ...(defaultable(v) && { start: v.type === 'Literal' ? v.value : v.type === 'ArrayExpression' ? [] : {} }) }
      }
    const version = prop('version')
    const migrate = prop('migrate')
    out[n.id] = {
      version: version?.type === 'Literal' && typeof version.value === 'number' ? version.value : 1,
      fields,
      migrate: migrate?.type === 'ObjectExpression' ? migrate.properties.map((/** @type {any} */ p) => Number(p.key.value ?? p.key.name)).filter(Number.isInteger) : [],
    }
  }
  return out
}

/** the `qat api` operations the build calls (package.json#qat.api's generated index.ts): id → hash of its method, path and spec */
export function apiOperations(/** @type {string} */ root) {
  const api = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).qat?.api
  const out = api?.out ?? 'src/api'
  const file = [join(root, out, 'index.ts'), join(root, 'src/contract/index.ts')].find((f) => existsSync(f) && readFileSync(f, 'utf8').startsWith('// Generated by `qat api`'))
  if (!file) return null
  /** @type {Record<string, string>} */ const ops = {}
  for (const m of readFileSync(file, 'utf8').matchAll(/operation<[^>]*>\(("[^"]+"), ("[A-Z]+"), ("[^"]*"), (\{[^\n]*?\}), (true|false)\)/g)) ops[JSON.parse(m[1])] = createHash('sha256').update(m.slice(2).join(' ')).digest('hex').slice(0, 12)
  return ops
}

/** a route's path as the pattern the client tests a URL's path with (`:id` one segment, a trailing `*`/`**` the rest) */
export const routePattern = (/** @type {string} */ p) => '^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*?$/, '.*').replace(/:\w+/g, '[^/]+') + '/?$'

/**
 * This build's entry: its chunks, which chunk each module is in (the manifest), its routes (paths;
 * the `*` 404 left out), signatures, stores and api operations
 * @param {{ root: string, manifest: Record<string, any>, graph: { nodes: any[] }, chunks: string[] }} o
 */
export function entryOf({ root, manifest, graph, chunks }) {
  /** @type {Record<string, string>} */ const modules = {}
  for (const [k, v] of Object.entries(manifest)) if (v && typeof v === 'object' && typeof v.file === 'string' && !k.startsWith('$')) modules[k] = v.file
  const routes = [...new Set(graph.nodes.filter((n) => n.kind === 'route' && n.path && n.path !== '*').map((n) => n.path))].sort()
  return { chunks: [...chunks].sort(), modules, routes, components: signatures(graph), stores: storeShapes(root, graph), api: apiOperations(root) }
}

/** a build's id: its chunks' names (each carries its content's hash) — a build that changed nothing keeps its id */
export const idOf = (/** @type {string[]} */ chunks) => createHash('sha256').update([...chunks].sort().join('\n')).digest('hex').slice(0, 12)

/**
 * versions.json: this build as `current`, the earlier ones after it (up to `n`). For each earlier
 * build, `current.added` holds one pattern of the paths only this build routes: a session on it that
 * navigates there loads this build (qat/version)
 * @param {ReturnType<typeof entryOf>} entry @param {any} prev @param {number} n
 */
export function versionsOf(entry, prev, n) {
  const id = idOf(entry.chunks)
  const earlier = (prev && prev.current.id !== id ? [prev.current, ...(prev.previous ?? [])] : (prev?.previous ?? [])).filter((/** @type {any} */ v) => v.id !== id).slice(0, n)
  /** @type {Record<string, string>} */ const added = {}
  for (const e of earlier) {
    const had = new Set(e.routes ?? [])
    const only = entry.routes.filter((r) => !had.has(r))
    if (only.length) added[e.id] = only.map((r) => `(?:${routePattern(r)})`).join('|')
  }
  return stamp('versions', { current: { id, ...entry, added }, previous: earlier })
}
/**
 * QX-DEPLOY-NO-RETENTION (`qat preview`): a build versions.json keeps has lost chunks, so a session
 * open on it fails at its next lazy chunk (a deploy from an empty dist/ keeps none, and says so by
 * listing none: docs/compress.md, "Deploying")
 * @param {string} dir the build (dist/)
 */
export function retentionNotes(dir) {
  const v = readVersions(dir)
  /** @type {[string, number][]} */ const lost = (v?.previous ?? []).map((/** @type {any} */ e) => /** @type {[string, number]} */ ([e.id, e.chunks.filter((/** @type {string} */ c) => !existsSync(join(dir, c))).length])).filter((/** @type {[string, number]} */ [, n]) => n > 0)
  return lost.length ? [{ code: 'QX-DEPLOY-NO-RETENTION', severity: 'warning', message: `${lost.map(([id, n]) => `build ${id}: ${n} chunks missing`).join('; ')} — a session open on it fails at its next lazy chunk. Deploy dist/ with the files of the builds versions.json keeps (docs: compress, "Deploying")` }] : []
}
