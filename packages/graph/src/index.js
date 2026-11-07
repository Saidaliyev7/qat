// SPDX-License-Identifier: MIT
/**
 * `@qatjs/graph`: the reader of the program graph (additions §6.3) — dist/graph.json from
 * `qatjs compress`, .qat/graph.json from `qatjs dev`, and the route slices. Every tool that needs the
 * app's structure (devtools, `explain`, `check --impact`, `--explore`, `qatjs budget`, `qatjs mcp`, …)
 * reads it through this package instead of reading the source.
 *
 *   import { readGraph, diff } from '@qatjs/graph'
 *   const g = readGraph(readFileSync('dist/graph.json', 'utf8'))
 *   g.readers('src/stores/cart.js#cart.items')   // what reads the field: nodes, derived, effects, props
 *   g.writers('src/stores/cart.js#cart.items')   // the handlers, effects and actions that assign it
 *   g.reach('src/routes.js#/checkout')           // what the route renders, reads and calls
 *   diff(before, after)                           // nodes and edges added, removed, changed
 *
 * Ids: `<path from the app>#<declaration>` (`src/cart.qx#Cart.count`), the module itself by its
 * path. Edges: `[from, kind, to]`, kind one of reads, writes, calls, renders, catches, imports, emits,
 * provides, chunk. Containment (a component's signals, a store's fields) is a node's `in`.
 * No dependencies: Node, browsers and bundlers alike.
 */
import { readManifest } from '@qatjs/schemas'

/** the graph's schema, v2 (D207: the slices' index maps chunk → part); v1 is read as the same data */
const SCHEMA = 'https://qat.dev/schema/graph/v2.json'

/** @typedef {'reads' | 'writes' | 'calls' | 'renders' | 'catches' | 'imports' | 'emits' | 'provides' | 'chunk'} EdgeKind */
/** @typedef {{ id: string, kind: string, in?: string, span?: number[], [k: string]: any }} GraphNode */
/** @typedef {[string, EdgeKind, string]} GraphEdge */

export class Graph {
  /**
   * @param {{ name?: string, slice?: string, counts?: { nodes: number, edges: number }, modules?: string[], nodes: GraphNode[], edges: GraphEdge[] }} data
   */
  constructor(data) {
    /** a federation remote's name (absent: an app or a shell) */
    this.name = data.name
    /** a slice: the route's id (a route slice) or `chunk:<name>` (a chunk's part) */
    this.slice = data.slice
    /** graph.json: how many nodes and edges */
    this.counts = data.counts
    /** a chunk's part: its modules */
    this.modules = data.modules
    /** @type {GraphNode[]} */ this.nodes = data.nodes
    /** @type {GraphEdge[]} */ this.edges = data.edges
    /** @type {Map<string, GraphNode>} */ this.byId = new Map(this.nodes.map((n) => [n.id, n]))
    /** @type {Map<string, GraphEdge[]>} */ this.outs = new Map()
    /** @type {Map<string, GraphEdge[]>} */ this.ins = new Map()
    /** @type {Map<string, GraphNode[]>} */ this.kids = new Map()
    for (const e of this.edges) {
      push(this.outs, e[0], e)
      push(this.ins, e[2], e)
    }
    for (const n of this.nodes) if (n.in !== undefined) push(this.kids, n.in, n)
  }

  /** a node by its id */
  node(/** @type {string} */ id) {
    return this.byId.get(id)
  }

  /**
   * Nodes a short name may mean: the id itself; an id ending in `#q`, `.q` or `/q`
   * (`checkout.items` → `src/stores/checkout.js#checkout.items`); a component or route named q.
   * @param {string} q @param {string} [kind] only nodes of this kind
   * @returns {GraphNode[]}
   */
  find(q, kind) {
    const ok = (/** @type {GraphNode} */ n) => !kind || n.kind === kind
    const exact = this.byId.get(q)
    if (exact && ok(exact)) return [exact]
    return this.nodes.filter((n) => ok(n) && (n.id.endsWith('#' + q) || n.id.endsWith('.' + q) || n.id.endsWith('/' + q) || (n.kind === 'route' && n.path === q)))
  }

  /** what `id` declares or holds, directly (a component's signals, a store's fields) */
  children(/** @type {string} */ id) {
    return this.kids.get(id) ?? []
  }

  /** `id` and everything declared below it */
  within(/** @type {string} */ id) {
    /** @type {string[]} */ const out = [id]
    for (let i = 0; i < out.length; i++) for (const c of this.children(out[i])) out.push(c.id)
    return out
  }

  /** edges from `id` (of one kind) */
  out(/** @type {string} */ id, /** @type {EdgeKind | undefined} */ kind = undefined) {
    const l = this.outs.get(id) ?? []
    return kind ? l.filter((e) => e[1] === kind) : l
  }

  /** edges to `id` (of one kind) */
  in(/** @type {string} */ id, /** @type {EdgeKind | undefined} */ kind = undefined) {
    const l = this.ins.get(id) ?? []
    return kind ? l.filter((e) => e[1] === kind) : l
  }

  /**
   * What reads `id` — DOM nodes, blocks, derived values, loads, effects, watches, child props —
   * and, for a store or a component, what reads anything declared in it. Ids, in graph order.
   * @param {string} id
   * @returns {string[]}
   */
  readers(id) {
    return this.#from(id, 'reads')
  }

  /** What writes `id` (or anything declared in it): handlers, effects, mounts, store actions. */
  writers(/** @type {string} */ id) {
    return this.#from(id, 'writes')
  }

  /** @param {string} id @param {EdgeKind} kind */
  #from(id, kind) {
    const targets = new Set(this.within(id))
    const out = []
    const seen = new Set()
    for (const t of targets) for (const e of this.in(t, kind)) if (!seen.has(e[0])) seen.add(e[0]), out.push(e[0])
    return out
  }

  /**
   * Everything reachable from `id`: along the edges (out, or in with `direction: 'in'`) and down
   * into what each node declares. `kinds` limits the edges followed.
   * @param {string} id
   * @param {{ kinds?: EdgeKind[], direction?: 'out' | 'in', depth?: number }} [o]
   * @returns {Set<string>}
   */
  reach(id, { kinds, direction = 'out', depth = Infinity } = {}) {
    const ks = kinds && new Set(kinds)
    const seen = new Set([id])
    /** @type {[string, number][]} */ let frontier = [[id, 0]]
    while (frontier.length) {
      /** @type {[string, number][]} */ const next = []
      for (const [n, d] of frontier) {
        if (d >= depth) continue
        const step = []
        for (const e of direction === 'out' ? this.out(n) : this.in(n)) if (!ks || ks.has(e[1])) step.push(direction === 'out' ? e[2] : e[0])
        if (direction === 'out') for (const c of this.children(n)) step.push(c.id)
        for (const s of step) if (!seen.has(s)) seen.add(s), next.push([s, d + 1])
      }
      frontier = next
    }
    return seen
  }

  /** the graph as graph.json holds it */
  toJSON() {
    return { $schema: SCHEMA, version: 2, ...(this.name ? { name: this.name } : {}), ...(this.slice ? { slice: this.slice } : {}), ...(this.counts ? { counts: this.counts } : {}), nodes: this.nodes, edges: this.edges, ...(this.modules ? { modules: this.modules } : {}) }
  }
}

/** @template T @param {Map<string, T[]>} m @param {string} k @param {T} v */
function push(m, k, v) {
  const l = m.get(k)
  if (l) l.push(v)
  else m.set(k, [v])
}

/**
 * Read a graph.json (its text or the parsed object). `validate: true` checks it against the
 * schema (@qatjs/schemas `graph`) first; otherwise only its `$schema` and version. v1 and v2 are
 * read alike (v1 → v2 is the same data).
 * @param {string | object} json
 * @param {{ validate?: boolean }} [o]
 * @returns {Graph}
 */
export function readGraph(json, { validate = false } = {}) {
  const o = /** @type {any} */ (typeof json === 'string' ? JSON.parse(json) : json)
  if (validate) readManifest(o, 'graph')
  else if (o?.$schema !== SCHEMA && o?.$schema !== 'https://qat.dev/schema/graph/v1.json') throw new Error(`not a Qat program graph (v1 or v2): ${o?.$schema ?? 'no $schema'}`)
  return new Graph(o)
}

/**
 * What changed between two graphs, by id: nodes added, removed, and changed (which fields; a
 * moved span alone counts as `span`), edges added and removed. Ids are names, so an edit shows as
 * what it changed, not as everything after it.
 * @param {Graph} a @param {Graph} b
 */
export function diff(a, b) {
  const added = b.nodes.filter((n) => !a.byId.has(n.id)).map((n) => n.id)
  const removed = a.nodes.filter((n) => !b.byId.has(n.id)).map((n) => n.id)
  /** @type {{ id: string, fields: string[] }[]} */ const changed = []
  for (const n of b.nodes) {
    const m = a.byId.get(n.id)
    if (!m) continue
    const fields = [...new Set([...Object.keys(n), ...Object.keys(m)])].filter((k) => JSON.stringify(n[k]) !== JSON.stringify(m[k]))
    if (fields.length) changed.push({ id: n.id, fields })
  }
  const key = (/** @type {GraphEdge} */ e) => e.join('\0')
  const ea = new Set(a.edges.map(key))
  const eb = new Set(b.edges.map(key))
  return {
    nodes: { added, removed, changed },
    edges: { added: b.edges.filter((e) => !ea.has(key(e))), removed: a.edges.filter((e) => !eb.has(key(e))) },
  }
}

/**
 * One graph from a shell's and its remotes' (federation): a remote's ids get its name
 * (`payments:src/routes.js#/`), so its exposes meet the shell's `remote` nodes, which they replace.
 * @param {Graph[]} graphs the shell's first
 */
export function merge(...graphs) {
  /** @type {Map<string, GraphNode>} */ const nodes = new Map()
  /** @type {GraphEdge[]} */ const edges = []
  graphs.forEach((g, i) => {
    const p = i > 0 && g.name ? `${g.name}:` : ''
    const at = (/** @type {string} */ id) => (p && !/^[\w-]+:/.test(id) ? p + id : id)
    for (const n of g.nodes) {
      const id = at(n.id)
      /** @type {any} */ const m = { ...n, id, ...(n.in !== undefined ? { in: at(n.in) } : {}) }
      for (const k of ['writes', 'calls', 'modules']) if (Array.isArray(m[k])) m[k] = m[k].map(at)
      const old = nodes.get(id)
      if (!old || old.kind === 'remote') nodes.set(id, m)
    }
    for (const e of g.edges) edges.push([at(e[0]), e[1], at(e[2])])
  })
  return new Graph({ nodes: [...nodes.values()], edges })
}
