// `qatjs graph [dir] [--route /checkout | --signal checkout.items | --component Cart] [--mermaid]
// [--json] [--from dist/graph.json]` (additions §6.3): a neighborhood of the program graph — the
// node, what it declares, and the edges in and out of them — as a table or a Mermaid graph. The
// graph is the build's (dist/graph.json), else dev's (.qat/graph.json), else made from the files
// now (the same compile; nothing is written).
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readGraph } from '@qatjs/graph'

const SIGNALS = new Set(['state', 'derived', 'load', 'form', 'prop', 'store'])

/**
 * The graph `qatjs graph` reads, and where from.
 * @param {string} root @param {string | undefined} from
 */
export async function loadGraph(root, from) {
  const files = from ? [resolve(from)] : [join(root, 'dist/graph.json'), join(root, '.qat/graph.json')]
  for (const f of files) if (existsSync(f)) return { graph: readGraph(readFileSync(f, 'utf8')), source: f }
  if (from) throw new Error(`qatjs graph: no ${from}`)
  const { buildGraph } = await import('./program-graph.js')
  return { graph: readGraph((await buildGraph(root)).text()), source: '(made from the source)' }
}

/**
 * The nodes in focus and their neighborhood: the nodes, what they declare (a component's signals,
 * a store's fields), and every edge touching one of them.
 * @param {import('@qatjs/graph').Graph} g
 * @param {{ route?: string, signal?: string, component?: string }} q
 */
export function neighborhood(g, q) {
  /** @type {import('@qatjs/graph').GraphNode[]} */ let focus = []
  if (q.route) focus = g.find(q.route, 'route')
  else if (q.component) focus = g.find(q.component, 'component')
  else if (q.signal) focus = g.find(q.signal).filter((n) => SIGNALS.has(n.kind))
  const what = q.route ? `route ${q.route}` : q.component ? `component ${q.component}` : `signal ${q.signal}`
  if (!focus.length) throw new Error(`qatjs graph: no ${what} in the graph`)
  const ids = new Set(focus.flatMap((n) => (n.kind === 'component' || n.kind === 'store' ? g.within(n.id) : [n.id])))
  /** @type {import('@qatjs/graph').GraphEdge[]} */ const edges = []
  const seen = new Set()
  for (const id of ids)
    for (const e of [...g.out(id), ...g.in(id)]) {
      const k = e.join('\0')
      if (!seen.has(k)) seen.add(k), edges.push(e)
    }
  return { focus, nodes: [...ids].map((id) => /** @type {any} */ (g.node(id))).filter(Boolean), edges }
}

/** the table: each node in focus, then each edge `kind  from → to` */
export function formatTable(/** @type {ReturnType<typeof neighborhood>} */ n, /** @type {import('@qatjs/graph').Graph} */ g) {
  const where = (/** @type {any} */ x) => (x?.span ? `:${x.span[0]}:${x.span[1]}` : '')
  const lines = []
  for (const x of n.nodes) lines.push(`${x.kind.padEnd(10)} ${x.id}${where(x)}${x.domain && x.domain !== 'opaque' ? `  ∈ ${x.domain.join(' | ')}` : ''}`)
  lines.push('')
  const w = Math.max(8, ...n.edges.map((e) => e[0].length))
  for (const e of n.edges) lines.push(`${e[1].padEnd(9)} ${e[0].padEnd(w)} → ${e[2]}  (${g.node(e[2])?.kind ?? '?'})`)
  if (!n.edges.length) lines.push('(no edges)')
  return lines.join('\n')
}

/** the Mermaid graph of a neighborhood (`graph LR`; ids shortened to the declaration) */
export function formatMermaid(/** @type {ReturnType<typeof neighborhood>} */ n, /** @type {import('@qatjs/graph').Graph} */ g) {
  /** @type {Map<string, string>} */ const short = new Map()
  const ref = (/** @type {string} */ id) => {
    let s = short.get(id)
    if (!s) short.set(id, (s = `n${short.size}`))
    return s
  }
  const label = (/** @type {string} */ id) => {
    const node = g.node(id)
    const text = id.includes('#') ? id.slice(id.indexOf('#') + 1) : id
    return `${text}${node ? ` (${node.kind})` : ''}`.replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;')
  }
  const lines = ['graph LR']
  for (const x of n.nodes) ref(x.id)
  for (const e of n.edges) ref(e[0]), ref(e[2])
  for (const [id, s] of short) lines.push(`  ${s}["${label(id)}"]`)
  for (const e of n.edges) lines.push(`  ${ref(e[0])} -->|${e[1]}| ${ref(e[2])}`)
  return lines.join('\n')
}

/** counts by kind: what `qatjs graph` prints with no focus */
export function formatSummary(/** @type {import('@qatjs/graph').Graph} */ g, /** @type {string} */ source) {
  /** @type {Record<string, number>} */ const kinds = {}
  for (const n of g.nodes) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1
  /** @type {Record<string, number>} */ const edges = {}
  for (const e of g.edges) edges[e[1]] = (edges[e[1]] ?? 0) + 1
  return [`${source}: ${g.nodes.length} nodes, ${g.edges.length} edges`, `  nodes: ${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(', ')}`, `  edges: ${Object.entries(edges).map(([k, v]) => `${k} ${v}`).join(', ')}`].join('\n')
}
