// SPDX-License-Identifier: MIT
// The panel's tables, from the program graph (`@qatjs/graph`) and what the agent reports. Pure
// functions: no DOM, no fetch — the tests call them with a graph.json and the agent's JSON.
import { merge, readGraph } from '@qatjs/graph'

/** @typedef {import('@qatjs/graph').Graph} Graph */
/** @typedef {import('@qatjs/graph').GraphNode} GraphNode */

/** a node's place in the source: `src/cart.qx:12:3` */
export function spanOf(/** @type {Graph | null} */ g, /** @type {string | null | undefined} */ id) {
  const n = id && g ? g.node(id) : null
  if (!n?.span) return null
  // (a remote's ids keep their `name:` prefix: `payments:src/routes.js`)
  const file = n.id.startsWith('chunk:') ? null : n.id.split('#')[0]
  return file ? `${file}:${n.span[0]}:${n.span[1]}` : null
}

/** the chunks of a route's set: its own chunks and what they import, transitively */
export function chunkSet(/** @type {Graph} */ g, /** @type {string} */ route) {
  const own = g.out(route, 'chunk').map((e) => e[2])
  const seen = new Set(own)
  for (const c of seen) for (const e of g.out(c, 'imports')) if (e[2].startsWith('chunk:')) seen.add(e[2])
  return { own: own.map(name), set: [...seen].map(name).sort() }
}
const name = (/** @type {string} */ id) => id.replace(/^chunk:/, '')

/**
 * The Routes tab's route table, from the graph alone: each route's path, mode, what it renders,
 * and its chunks (own and set). `sizes` (chunk name → gzip bytes), when known, fills the sizes:
 * a build's report.json, or the dev server's production view.
 * @param {Graph} g @param {Record<string, number>} [sizes]
 */
export function routeTable(g, sizes = {}) {
  return g.nodes
    .filter((n) => n.kind === 'route')
    .map((r) => {
      const { own, set } = chunkSet(g, r.id)
      const known = set.filter((c) => c in sizes)
      return {
        id: r.id,
        path: /** @type {string} */ (r.path ?? r.id.split('#')[1]),
        mode: /** @type {string | null} */ (r.mode ?? null),
        renders: g.out(r.id, 'renders').map((e) => e[2]),
        own,
        set,
        gzip: known.length && known.length === set.length ? known.reduce((s, c) => s + sizes[c], 0) : null,
        span: spanOf(g, r.id),
      }
    })
}

/** The chunk table: each chunk's modules, what it imports, its size and the routes that load it. */
export function chunkTable(/** @type {Graph} */ g, /** @type {Record<string, number>} */ sizes = {}) {
  const routes = routeTable(g, sizes)
  return g.nodes
    .filter((n) => n.kind === 'chunk')
    .map((c) => ({
      name: name(c.id),
      modules: /** @type {string[]} */ (c.modules ?? []),
      imports: g.out(c.id, 'imports').map((e) => name(e[2])),
      gzip: sizes[name(c.id)] ?? null,
      routes: routes.filter((r) => r.set.includes(name(c.id))).map((r) => r.path),
    }))
    .sort((a, b) => (b.gzip ?? 0) - (a.gzip ?? 0) || a.name.localeCompare(b.name))
}

/** chunk sizes from a build's report.json (`{ chunks: [{ name: 'home.js', gzip }] }`) */
export const reportSizes = (/** @type {any} */ report) => Object.fromEntries((report?.chunks ?? []).map((/** @type {any} */ c) => [String(c.name).replace(/\.js$/, ''), c.gzip]))

/**
 * The budget table (additions §6.3 `qatjs budget`: route · build kB · limit · p75 LCP · p75 INP ·
 * target · status). `qatjs budget` provides the rows when it is installed (the seam: `rows`);
 * until then the build numbers come from report.json or the dev production view, the field
 * columns stay empty.
 * @param {{ rows?: any[] | null, report?: any, views?: Record<string, any> }} o
 */
export function budgetTable({ rows = null, report = null, views = {} }) {
  if (rows) return { source: 'qatjs budget', rows }
  /** @type {any[]} */ const out = []
  if (report?.routes)
    for (const r of report.routes) out.push({ route: r.path, build: r.gzip, limit: r.budget ?? null, lcp: null, inp: null, target: null, status: r.over ? 'over' : r.budget != null ? 'ok' : 'no budget' })
  else
    for (const [path, v] of Object.entries(views))
      if (v && !v.error) out.push({ route: path, build: v.gzip, limit: v.budget ?? null, lcp: null, inp: null, target: null, status: v.budget != null ? (v.gzip > v.budget ? 'over' : 'ok') : 'no budget' })
  return { source: report ? 'report.json' : 'dev production view', rows: out }
}

/** a concrete URL for a route pattern, to ask the dev server's production view about it */
export const samplePath = (/** @type {string} */ p) => (p === '*' ? '/__qat-404' : p.replace(/:\w+/g, '1').replace(/\/\*\*?$/, '') || '/')

/**
 * The Federation tab: each remote (the agent's view of the boot), and from the graph which shell
 * nodes import each remote's exposes; the import map's scopes per remote.
 * @param {Graph | null} g @param {{ remotes: any[], imports: Record<string, string>, scopes: Record<string, Record<string, string>> }} fed
 */
export function federationMap(g, fed) {
  const remoteNodes = g ? g.nodes.filter((n) => n.kind === 'remote') : []
  return {
    remotes: fed.remotes.map((r) => {
      const origin = safeOrigin(r.url)
      const scopes = Object.entries(fed.scopes ?? {}).filter(([s]) => origin && safeOrigin(s) === origin)
      return {
        ...r,
        scopes: scopes.map(([scope, map]) => ({ scope, entries: Object.entries(map).map(([k, v]) => ({ from: k, to: v })) })),
        imports: Object.entries(fed.imports ?? {}).filter(([k, v]) => k.startsWith(r.name + '/') || (origin && safeOrigin(v) === origin)).map(([k, v]) => ({ from: k, to: v })),
        usedBy: remoteNodes
          .filter((n) => n.remote === r.name)
          .flatMap((n) => (g ? g.in(n.id, 'imports').map((e) => ({ expose: n.id.split('#')[1], from: e[0], span: spanOf(g, e[0]) })) : [])),
      }
    }),
    unknown: remoteNodes.filter((n) => !fed.remotes.some((r) => r.name === n.remote)).map((n) => n.id),
  }
}
const safeOrigin = (/** @type {string} */ u) => {
  try {
    return new URL(u, 'http://localhost').origin
  } catch {
    return null
  }
}

/** a form the agent knows by its order in a component (`…#Signup.form#0`), by the graph's name for it (`…#Signup.f`) */
function formId(/** @type {Graph} */ g, /** @type {string} */ id) {
  const m = /^(.*)\.form#(\d+)((?:\..*)?)$/.exec(id)
  if (!m) return null
  const forms = g
    .children(m[1])
    .filter((n) => n.kind === 'form')
    .sort((a, b) => (a.span?.[0] ?? 0) - (b.span?.[0] ?? 0) || (a.span?.[1] ?? 0) - (b.span?.[1] ?? 0))
  const f = forms[Number(m[2])]
  return f ? { form: f.id, id: f.id + m[3], label: f.id.split('#').pop() + m[3] } : null
}

/** The Signals tab's rows joined to the graph: forms by their names in the source. */
export function joinSignals(/** @type {Graph | null} */ g, /** @type {any[]} */ list) {
  if (!g) return list
  return list.map((s) => {
    const f = formId(g, s.id)
    return f ? { ...s, id: f.id, name: f.label } : s
  })
}

/**
 * Join an explain tree (the agent's) to the graph: each node by id gets its span, a form found
 * by its order in the component gets the graph's form id, a last writer its handler's span, and a
 * value with no recorded writer the handlers that may write it.
 * @param {Graph | null} g @param {any} tree the agent's explain result
 */
export function joinExplain(g, tree) {
  if (!tree || !g) return tree
  const fix = (/** @type {any} */ n) => {
    if (n.id) {
      const f = formId(g, n.id)
      // (the form by its name in the source: `Signup.f.errors.zip`)
      if (f) (n.id = f.id), (n.label = f.label), (n.formId = f.form), (n.span = spanOf(g, f.form))
      else n.span = spanOf(g, n.id)
      if (n.lastWriter?.handler) n.lastWriter.span = spanOf(g, n.lastWriter.handler)
      // (no write recorded: the handlers and actions the compiler says assign it)
      if (!n.lastWriter && g.node(n.id)) n.writers = g.writers(n.id).map((w) => ({ id: w, span: spanOf(g, w) }))
    }
    for (const c of n.children ?? []) fix(c)
  }
  for (const t of tree.touched ?? []) {
    const comp = t.effect?.id
    if (comp) {
      const what = String(t.what).replace(/^(attr|prop):/, '')
      const tag = /^<([\w-]+)/.exec(tree.element?.label ?? '')?.[1]
      const dom = g.children(comp).filter((n) => n.kind === 'dom' && (!tag || n.tag === tag))
      const bound = dom.filter((n) => /** @type {string[]} */ (n.binds ?? []).includes(what))
      const pick = bound.length ? bound : dom
      if (pick.length) t.binding = { id: pick[0].id, span: spanOf(g, pick[0].id), candidates: pick.length }
      t.effect.span = spanOf(g, comp)
    }
    for (const r of t.reads ?? []) fix(r)
  }
  return tree
}

/**
 * The last link of an explain tree: the failing constraint ("why is this disabled" bottoms out
 * in a form field's validationMessage), or null.
 */
export function failingConstraint(/** @type {any} */ tree) {
  /** @type {any} */ let found = null
  const walk = (/** @type {any} */ n) => {
    if (found) return
    if (n.kind === 'constraint' && n.failing) found = n.constraint
    for (const c of n.children ?? []) walk(c)
  }
  for (const t of tree?.touched ?? []) for (const r of t.reads ?? []) walk(r)
  return found
}

/**
 * The Signals tab's graph: sources (state, store state, form and load values), derived values,
 * and readers (DOM bindings, effects), with an edge from each signal to what reads it.
 * @param {any[]} signals the agent's `signals()`
 */
export function signalGraph(signals) {
  const derivedKinds = new Set(['derived', 'store derived', 'computed'])
  /** @type {{ id: string, label: string, column: number, kind: string, cold?: boolean, large?: boolean, subscribers?: number, name?: string, sub?: string }[]} */ const nodes = []
  /** @type {[string, string][]} */ const edges = []
  const readers = new Map()
  for (const s of signals) nodes.push({ id: s.id, label: s.name, column: derivedKinds.has(s.kind) ? 1 : 0, kind: s.kind, cold: s.cold, large: s.large, subscribers: s.subscribers })
  for (const s of signals)
    for (const r of s.readers ?? []) {
      if (r.kind === 'derived') edges.push([s.id, r.id])
      else {
        const key = `${r.kind}:${r.name}:${r.component?.id ?? ''}`
        if (!readers.has(key)) readers.set(key, { id: key, label: `${r.component ? r.component.component + ' ' : ''}${r.name}`, column: 2, kind: r.kind, name: r.name, sub: r.component?.component ?? '' })
        edges.push([s.id, key])
      }
    }
  return { nodes: [...nodes, ...readers.values()], edges }
}

/**
 * Load the graph the panel reads: the full graph when the server has it (`qatjs dev`:
 * .qat/graph.json; a build: graph.json), else the current route's slice and the parts of the
 * chunks it names, by the index's chunk → part map (D207; D198: the devtools load parts when they
 * open, never before).
 * @param {(path: string) => Promise<any | null>} get JSON by path from the page's origin
 * @param {{ dev: boolean, route?: string | null }} o
 */
export async function loadGraph(get, { dev, route = null }) {
  const full = await get(dev ? '/.qat/graph.json' : '/graph.json')
  if (full) return { graph: readGraph(full), from: dev ? '.qat/graph.json' : 'graph.json' }
  if (!route) return { graph: null, from: null }
  // (the slices and parts are named by their content, docs/graph.md: the index names each route's
  // slice and each chunk's part, D207; a slice names its chunks. A v1 index has no chunk nodes: its
  // slices' chunk nodes carry their parts' files)
  const index = await get('/' + INDEX_FILE)
  const file = index?.nodes?.find((/** @type {any} */ n) => n.kind === 'route' && n.path === route)?.file
  const slice = file ? await get('/' + file) : null
  if (!slice) return { graph: null, from: null }
  /** @type {Map<string, string>} chunk id → its part's file */ const partOf = new Map()
  for (const n of index.nodes) if (n.kind === 'chunk' && typeof n.file === 'string') partOf.set(n.id, n.file)
  const s = readGraph(slice)
  const files = s.nodes.filter((n) => n.kind === 'chunk').map((n) => partOf.get(n.id) ?? (typeof n.file === 'string' ? n.file : null))
  const parts = await Promise.all(files.filter((f) => f !== null).map((f) => get('/' + f)))
  return { graph: merge(s, ...parts.filter(Boolean).map((p) => readGraph(p))), from: `route slice ${file} + ${parts.filter(Boolean).length} parts` }
}

/** the slices' index under dist/ (as the toolchain names it: program-graph.js INDEX_FILE) */
export const INDEX_FILE = 'graph/index.json'
