// The live version transition's build side (11b B2, D300). `qatjs compress` writes dist/versions.json:
// this build (its id, chunks, which chunk each module is in, its routes, each component's state
// signature, each store's fields and version, the `qatjs api` operations) and the previous builds,
// newest first, up to `package.json#qat.retain` (3). Their chunks stay in dist/assets: a session
// opened on an older build keeps loading its own (level 0). The client (`@qatjs/core/version`) reads the
// file at navigation and on `visibilitychange`; the rest of it is what a live switch compares.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseSync } from 'oxc-parser'
import { stamp } from '@qatjs/schemas'
import { normalize, operations } from './api.js'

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
export const retained = (/** @type {any} */ prev, /** @type {number} */ n) => (prev ? [prev.current, ...(prev.previous ?? [])].slice(0, n).flatMap((v) => [...v.chunks, ...Object.values(v.live ?? {}).flat()]) : [])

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

/** the source modules under src/ (where stores are written) */
const sourcesUnder = (/** @type {string} */ dir) => {
  /** @type {string[]} */ const out = []
  const walk = (/** @type {string} */ d) => {
    if (!existsSync(d)) return
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(m?js|ts)$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p)
    }
  }
  walk(dir)
  return out.sort()
}

/**
 * Each store the app exports (`export const x = store({ … })`, in src/): its `state` fields (shape,
 * and the start a missing one can take), its `version` and the versions its `migrate` handles. Read
 * from the sources, before the build: QX-STORE-MIGRATION-NEEDED stops it before anything is written.
 * @param {string} root
 */
export function storeShapes(root) {
  /** @type {Record<string, { version: number, persist?: boolean, fields: Record<string, { shape: string, start?: unknown }>, migrate: number[] }>} */ const out = {}
  for (const path of sourcesUnder(join(root, 'src'))) {
    const code = readFileSync(path, 'utf8')
    if (!code.includes('@qatjs/store')) continue
    const file = relative(root, path).replaceAll('\\', '/')
    const { program } = parseSync(path, code)
    for (const st of program.body) {
      const decl = /** @type {any} */ (st.type === 'ExportNamedDeclaration' ? st.declaration : st)
      if (decl?.type !== 'VariableDeclaration') continue
      for (const d of decl.declarations) {
        const init = d.init
        if (d.id.type !== 'Identifier' || init?.type !== 'CallExpression' || init.callee.type !== 'Identifier' || init.callee.name !== 'store' || init.arguments[0]?.type !== 'ObjectExpression') continue
        const def = /** @type {any} */ (init.arguments[0])
        const prop = (/** @type {string} */ k) => def.properties.find((/** @type {any} */ p) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === k)?.value
        const state = bare(prop('state'))
        /** @type {Record<string, { shape: string, start?: unknown }>} */ const fields = {}
        if (state?.type === 'ObjectExpression')
          for (const p of state.properties) {
            if (p.type !== 'Property' || p.computed) continue
            const v = bare(p.value)
            fields[p.key.name ?? p.key.value] = { shape: shapeOf(v), ...(defaultable(v) && { start: v.type === 'Literal' ? v.value : v.type === 'ArrayExpression' ? [] : {} }) }
          }
        const version = prop('version')
        const migrate = bare(prop('migrate'))
        out[`${file}#${d.id.name}`] = {
          version: version?.type === 'Literal' && typeof version.value === 'number' ? version.value : 1,
          // (its state outlives a build: saved by `persist`)
          ...(prop('persist') && { persist: true }),
          fields,
          migrate: migrate?.type === 'ObjectExpression' ? migrate.properties.map((/** @type {any} */ p) => Number(p.key.value ?? p.key.name)).filter(Number.isInteger) : [],
        }
      }
    }
  }
  return out
}

/**
 * QX-STORE-MIGRATION-NEEDED: a store whose state the earlier builds kept cannot become this one's
 * by itself. An added field with a defaultable start, or a removed one, migrates by itself; a shape
 * change, a removed field alongside an added one (a rename, a split), or an added field with another
 * start needs `version` raised and a written `migrate` for it. Nothing is guessed. Only for a state
 * that outlives a build: a persisted store's, or every store's in a live build (a switch hands it
 * over); a store in memory in an ordinary build starts anew with each page.
 * @param {ReturnType<typeof storeShapes>} now @param {any[]} earlier the kept builds' entries @param {boolean} [live] a live build
 */
export function migrationsNeeded(now, earlier, live = false) {
  /** @type {{ store: string, message: string }[]} */ const out = []
  for (const [id, s] of Object.entries(now)) {
    if (!live && !s.persist && !earlier.some((e) => e.stores?.[id]?.persist)) continue
    /** @type {Set<string>} */ const seen = new Set()
    for (const e of earlier) {
      const b = e.stores?.[id]
      if (!b) continue
      const added = Object.keys(s.fields).filter((k) => !(k in b.fields))
      const removed = Object.keys(b.fields).filter((k) => !(k in s.fields))
      // (a shape this build or the other could not read — a field given a variable — is no evidence of a
      // change: only two known shapes that differ are, Phase 14 C)
      const changed = Object.keys(s.fields).filter((k) => k in b.fields && b.fields[k].shape !== s.fields[k].shape && b.fields[k].shape !== 'unknown' && s.fields[k].shape !== 'unknown')
      const why = [
        ...changed.map((k) => `\`${k}\` ${b.fields[k].shape} → ${s.fields[k].shape}`),
        ...(removed.length && added.length ? [`${removed.map((k) => `\`${k}\``).join(', ')} removed and ${added.map((k) => `\`${k}\``).join(', ')} added (a rename or a split?)`] : []),
        ...added.filter((k) => !('start' in s.fields[k])).map((k) => `\`${k}\` added with a start a state without it cannot take (null, 0, '', false, [] or {} can)`),
      ]
      const written = s.version > b.version && s.migrate.some((v) => v > b.version && v <= s.version)
      if (why.length && !written && !seen.has(why.join())) {
        seen.add(why.join())
        out.push({ store: id, message: `${id} (version ${b.version} in build ${e.id}): ${why.join('; ')} — raise its version to ${b.version + 1} and write migrate[${b.version + 1}]: (state) => … the state as version ${b.version + 1} has it` })
      }
    }
  }
  return out
}

/**
 * The `qatjs api` operations (package.json#qat.api's document): id → a hash of everything a call
 * depends on — its method, path, parameters, request body and responses, each schema they reference
 * written out. A changed body schema changes its operation; a new operation is an addition.
 * Null without `qatjs api` (or with a YAML document: not read here)
 * @param {string} root
 */
export function apiOperations(root) {
  const api = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).qat?.api
  const source = api?.source && join(root, api.source)
  if (!source || !existsSync(source) || !/\.json$/.test(source)) return null
  const { doc } = normalize(JSON.parse(readFileSync(source, 'utf8')))
  /** a value with each `$ref` replaced by what it names (a cycle left as the reference) */
  /** @type {(v: any, seen?: Set<string>) => any} */
  const deref = (v, seen = new Set()) => {
    if (Array.isArray(v)) return v.map((x) => deref(x, seen))
    if (!v || typeof v !== 'object') return v
    if (typeof v.$ref === 'string' && v.$ref.startsWith('#/') && !seen.has(v.$ref)) {
      const target = v.$ref.slice(2).split('/').reduce((/** @type {any} */ o, /** @type {string} */ k) => o?.[k.replaceAll('~1', '/').replaceAll('~0', '~')], doc)
      return deref(target, new Set([...seen, v.$ref]))
    }
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, deref(v[k], seen)]))
  }
  /** @type {Record<string, string>} */ const ops = {}
  for (const op of operations(doc)) ops[op.id] = createHash('sha256').update(JSON.stringify(deref({ method: op.method, path: op.path, params: op.params, body: op.body, response: op.response, errors: op.errors }))).digest('hex').slice(0, 12)
  return ops
}

/** a route's path as the pattern the client tests a URL's path with (`:id` one segment, a trailing `*`/`**` the rest) */
export const routePattern = (/** @type {string} */ p) => '^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*\*?$/, '.*').replace(/:\w+/g, '[^/]+') + '/?$'

/**
 * This build's entry: its chunks, which chunk each module is in (the manifest), its routes (paths;
 * the `*` 404 left out), signatures, stores and api operations
 * @param {{ root: string, manifest: Record<string, any>, graph: { nodes: any[] }, chunks: string[], holds?: { modules: Set<string>, routes: Set<string> } }} o
 * `holds`: what the build has (an audience build leaves routes out): only those are listed
 */
export function entryOf({ root, manifest, graph, chunks, holds }) {
  /** @type {Record<string, string>} */ const modules = {}
  for (const [k, v] of Object.entries(manifest)) if (v && typeof v === 'object' && typeof v.file === 'string' && !k.startsWith('$')) modules[k] = v.file
  const inBuild = (/** @type {string} */ id) => !holds || holds.modules.has(id.split('#')[0])
  const routes = [...new Set(graph.nodes.filter((n) => n.kind === 'route' && n.path && n.path !== '*' && (!holds || holds.routes.has(n.path))).map((n) => n.path))].sort()
  const pick = (/** @type {Record<string, any>} */ o) => Object.fromEntries(Object.entries(o).filter(([k]) => inBuild(k)))
  return { chunks: [...chunks].sort(), modules, routes, components: pick(signatures(graph)), stores: pick(storeShapes(root)), api: apiOperations(root) }
}

/** a build's id: its chunks' names (each carries its content's hash) — a build that changed nothing keeps its id */
export const idOf = (/** @type {string[]} */ chunks) => createHash('sha256').update([...chunks].sort().join('\n')).digest('hex').slice(0, 12)

/**
 * versions.json: this build as `current`, the earlier ones after it (up to `n`). For each earlier
 * build, `current.added` holds one pattern of the paths only this build routes: a session on it that
 * navigates there loads this build (@qatjs/core/version)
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
 * QX-DEPLOY-NO-RETENTION (`qatjs preview`): a build versions.json keeps has lost chunks, so a session
 * open on it fails at its next lazy chunk (a deploy from an empty dist/ keeps none, and says so by
 * listing none: docs/compress.md, "Deploying")
 * @param {string} dir the build (dist/)
 */
export function retentionNotes(dir) {
  const v = readVersions(dir)
  /** @type {[string, number][]} */ const lost = (v?.previous ?? []).map((/** @type {any} */ e) => /** @type {[string, number]} */ ([e.id, e.chunks.filter((/** @type {string} */ c) => !existsSync(join(dir, c))).length])).filter((/** @type {[string, number]} */ [, n]) => n > 0)
  return lost.length ? [{ code: 'QX-DEPLOY-NO-RETENTION', severity: 'warning', message: `${lost.map(([id, n]) => `build ${id}: ${n} chunks missing`).join('; ')} — a session open on it fails at its next lazy chunk. Deploy dist/ with the files of the builds versions.json keeps (docs: compress, "Deploying")` }] : []
}

/**
 * does the app want a live build (D302)? It imports @qatjs/core/version/live, or a store literal of it says
 * `version:` (`versionStores`: the compiler's router to @qatjs/store/version)
 * @param {string} root @param {(code: string, file: string) => string | null} versionStores
 */
export function liveWanted(root, versionStores) {
  const walk = (/** @type {string} */ d) => {
    if (!existsSync(d)) return false
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue
      const p = join(d, e.name)
      if (e.isDirectory() ? walk(p) : /\.(qx|tsx|jsx|m?js|ts)$/.test(e.name) && wants(p)) return true
    }
    return false
  }
  const wants = (/** @type {string} */ p) => {
    const code = readFileSync(p, 'utf8')
    return /['"]@qatjs\/core\/version\/live['"]/.test(code) || (/\bversion\s*:/.test(code) && code.includes('@qatjs/store') && versionStores(code, p.replace(/\.(qx|tsx|jsx)$/, '.js')) !== null)
  }
  return walk(join(root, 'src'))
}

/** a hashed chunk's stable name (`assets/checkout-AGKW0ltQ.js` → `checkout.js`): what chunks import each other by, through the page's import map */
const stableOf = (/** @type {string} */ chunk) => chunk.replace(/^assets\//, '').replace(/-[\w-]{8}(\.js)$/, '$1')

/**
 * The live variants (D302): a page runs with its build's import map, which cannot change, and
 * chunks import each other by stable names through it — so a newer chunk imported into an older
 * page would get the older page's files for what it imports. For each build this one keeps, the
 * chunks that differ from it are written again under `assets/live/<its id>/`, each import pointing
 * at the file itself: a chunk that build has too, by its hashed name (the very module the page
 * loaded: one runtime, one store), a changed one, by its variant here. Same-origin files: a strict
 * CSP (`script-src 'self'`) allows them, as it would not a blob.
 * @param {{ outDir: string, own: string[], earlier: any[], write: (path: string, data: string) => void }} o
 * @returns {Record<string, string[]>} each kept build's id → the variants written for it (paths in dist)
 */
export function liveVariants({ outDir, own, earlier, write }) {
  const js = own.filter((c) => c.endsWith('.js'))
  const now = new Map(js.map((c) => [stableOf(c), c]))
  const hashed = new Set(js.map((c) => c.slice('assets/'.length)))
  /** @type {Record<string, string[]>} */ const out = {}
  for (const e of earlier) {
    const had = new Map(e.chunks.filter((/** @type {string} */ c) => c.endsWith('.js')).map((/** @type {string} */ c) => [stableOf(c), c]))
    const changed = js.filter((c) => had.get(stableOf(c)) !== c)
    const ran = new Set([...had.values()].map((c) => c.slice('assets/'.length)))
    if (!changed.length) continue
    const dir = `assets/live/${e.id}`
    const files = []
    for (const c of changed) {
      const code = readFileSync(join(outDir, c), 'utf8').replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(["'])\.\/([\w.-]+\.js)\2/g, (m, kw, q, name) => {
        // (by its hashed name, as a federation remote's chunks import each other — 12 A2: the running
        // build's file when it has it, else this one's variant)
        if (hashed.has(name)) return `${kw}${q}${ran.has(name) ? '../../' : './'}${name}${q}`
        const target = now.get(name)
        if (!target) return m
        // (the same file in the running build: that module; else its variant beside this one)
        return `${kw}${q}${had.get(name) === target ? '../../' + target.slice('assets/'.length) : './' + target.slice('assets/'.length)}${q}`
      })
        // (what the chunk finds beside itself — its messages, its assets — is found where the chunk is)
        .replaceAll('import.meta.url', `new URL(${JSON.stringify('../../' + c.slice('assets/'.length))},import.meta.url).href`)
      const path = `${dir}/${c.slice('assets/'.length)}`
      write(path, code)
      files.push(path)
    }
    out[e.id] = files.sort()
  }
  return out
}
