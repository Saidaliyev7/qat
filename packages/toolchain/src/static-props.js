// Phase 10a (f), D280: cross-component constancy. Every component call site the program graph sees
// says, per prop, whether the value it passes can change: a literal or a constant cannot, and
// `label={props.label + '.1'}` cannot when its own component's `label` cannot (so constancy runs
// down the tree: a fixpoint). A prop no site passes a changing value to compiles as static in the
// child — read once, no effect (`staticProps`, the compiler's option). And (10b B1, D284) an import
// a file renders only where nothing is open yet — a closed {if}, a component only such places
// render — is loaded on first render (`deferred`): its module and its CSS leave the page's first load.
//
// Only components every use of which the graph sees: off for a component a route renders, a module
// imported dynamically (lazy), a federation expose, a module a plain .js/.ts file imports (it may
// render it imperatively, or re-export it), a component used as a value (<Dynamic>, define()),
// one in a .tsx file (compiled on its own terms), one with a bridge, and one no site renders.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile, moduleEdges } from '@qatjs/compiler'
import { modules, resolveFile } from './unused.js'

const COMPONENT = /\.(qx|tsx|jsx)$/

/**
 * @param {string} root the app
 * @param {{ exposes?: string[], info?: (file: string, compute: (text: string) => any) => any, graphOf?: (file: string) => Promise<any> }} [o]
 *   federation exposes (files); `info`, what `compute` makes of a file's text (compress's goes
 *   through its incremental cache: an unchanged file is not read again); `graphOf`, a component's
 *   program graph (compress's: the build's own compile, which the build then reuses)
 * @returns {Promise<{ plan: Map<string, Record<string, { dynamic: string[] }>>, deferred: Map<string, string[]>, dataOmit: Map<string, string[]>, stats: { components: number, eligible: number, staticProps: number, sites: number, closedOnly: number, deferred: number } }>}
 */
export async function staticPropsPlan(root, o = {}) {
  root = resolve(root)
  /** @type {Map<string, import('@qatjs/compiler').FileGraph>} */ const graphs = new Map()
  /** files that must keep every prop dynamic, with what imports them */
  /** @type {Set<string>} */ const off = new Set((o.exposes ?? []).map((f) => resolve(root, f)))
  const files = modules(root)
  const info =
    o.info ??
    ((/** @type {string} */ f, /** @type {(text: string) => any} */ compute) => {
      try {
        return compute(readFileSync(f, 'utf8'))
      } catch {
        return null
      }
    })
  for (const f of files) {
    if (COMPONENT.test(f)) {
      // (its graph, and whether it is a .qx without a bridge or a define(): only those take a plan)
      const v = info(f, (text) => ({ own: /\.qx$/.test(f) && !/\bbridge|define\s*\(/.test(text) }))
      if (!v) continue
      const graph = o.graphOf ? await o.graphOf(f) : info(f, (text) => compile(text, { filename: f, program: true }).meta.program ?? null)
      if (graph) graphs.set(f, graph)
      if (!v.own) off.add(f)
      for (const i of graph?.imports ?? []) if (i.dynamic) markOff(f, i.spec)
    } else {
      // (a plain module may render or re-export what it imports; a route table names its pages as
      // strings, page('./home.qx'), as may anything that loads a module by name: every relative one)
      const v = info(f, (text) => ({ specs: [...new Set([...moduleEdges(f, text).map((e) => e.spec), ...[...text.matchAll(/(['"`])(\.{1,2}\/[^'"`\n]+)\1/g)].map((m) => m[2])])] }))
      for (const spec of v?.specs ?? []) markOff(f, spec)
    }
  }
  /** @param {string} from @param {string} spec */
  function markOff(from, spec) {
    const t = resolveFile(from, spec)
    if (t) off.add(t)
  }
  /** a site's or a value's component: `file#id`, or null when it is not one of the app's */
  const target = (/** @type {string} */ from, /** @type {any} */ to) => {
    if (typeof to === 'string') return `${from}#${to}`
    const file = resolveFile(from, to.spec)
    const g = file && graphs.get(file)
    const id = g && g.exports[to.name]
    return id && g.nodes.some((n) => n.id === id && n.kind === 'component') ? `${file}#${id}` : null
  }
  /** @type {Map<string, { file: string, id: string, sites: { from: string | null, props: Record<string, string[] | null>, open?: true, closed?: true }[], used: boolean }>} */
  const comps = new Map()
  for (const [file, g] of graphs) for (const n of g.nodes) if (n.kind === 'component') comps.set(`${file}#${n.id}`, { file, id: n.id, sites: [], used: false })
  let siteCount = 0
  for (const [file, g] of graphs) {
    for (const v of g.values ?? []) {
      const t = target(file, v)
      if (t) /** @type {any} */ (comps.get(t)).used = true
    }
    for (const s of g.sites ?? []) {
      const t = target(file, s.to)
      if (!t || !comps.has(t)) continue
      siteCount++
      // (the semicolon: Bun reads `siteCount++` then a parenthesis as a call, 14)
      ;/** @type {any} */ (comps.get(t)).sites.push({ from: s.in ? `${file}#${s.in}` : null, props: s.props, ...(s.open ? { open: true } : {}), ...(s.closed ? { closed: true } : {}) })
    }
  }
  const eligible = (/** @type {any} */ c) => !!c && !off.has(c.file) && !c.used && c.sites.length > 0 && !c.sites.some((/** @type {any} */ s) => s.open)
  /** each eligible component's props some site passes a changing value: grown to the fixpoint */
  /** @type {Map<string, Set<string>>} */ const dynamic = new Map()
  for (const [k, c] of comps) if (eligible(c)) dynamic.set(k, new Set())
  for (let changed = true; changed; ) {
    changed = false
    for (const [k, set] of dynamic)
      for (const s of /** @type {any} */ (comps.get(k)).sites)
        for (const [prop, deps] of Object.entries(s.props)) {
          if (set.has(prop)) continue
          const from = s.from ? dynamic.get(s.from) : undefined
          const changes = deps === null || (deps.length > 0 && (!from || deps.some((/** @type {string} */ d) => from.has(d))))
          if (changes) set.add(prop), (changed = true)
        }
  }
  /** @type {Map<string, Record<string, { dynamic: string[] }>>} */ const plan = new Map()
  let staticProps = 0
  for (const [k, set] of dynamic) {
    const c = /** @type {any} */ (comps.get(k))
    const passed = new Set(c.sites.flatMap((/** @type {any} */ s) => Object.keys(s.props)))
    staticProps += [...passed].filter((p) => !set.has(p)).length
    const entry = plan.get(c.file) ?? {}
    entry[c.id] = { dynamic: [...set].sort() }
    plan.set(c.file, entry)
  }
  // ---- 10b B1, D284: what renders only where nothing is open yet, loaded on first render
  // a component is closed-only when every site of it is in a closed {if} or in a closed-only
  // component (the greatest fixpoint: a cycle of such components stays closed-only)
  const closedOnly = new Set([...comps].filter(([, c]) => !off.has(c.file) && !c.used && c.sites.length > 0).map(([k]) => k))
  for (let changed = true; changed; ) {
    changed = false
    for (const k of closedOnly)
      if (/** @type {any} */ (comps.get(k)).sites.some((/** @type {any} */ s) => !s.closed && !(s.from && closedOnly.has(s.from)))) closedOnly.delete(k), (changed = true)
  }
  // a file's import is deferred when every tag of it there is such a site
  /** @type {Map<string, string[]>} */ const deferred = new Map()
  for (const [file, g] of graphs) {
    /** @type {Map<string, boolean>} */ const tags = new Map()
    for (const s of g.sites ?? []) {
      if (!s.tag || typeof s.to === 'string') continue
      const ok = !!s.closed || (!!s.in && closedOnly.has(`${file}#${s.in}`))
      tags.set(s.tag, (tags.get(s.tag) ?? true) && ok)
    }
    const names = [...tags].filter(([, ok]) => ok).map(([t]) => t).sort()
    if (names.length) deferred.set(file, names)
  }
  // ---- 10b B1, D286: each page's (or layout's) route data that only its elements' innerHTML/textContent read
  /** @type {Map<string, string[]>} */ const dataOmit = new Map()
  for (const [file, g] of graphs) if (g.dataOmit?.length) dataOmit.set(file, g.dataOmit)
  return { plan, deferred, dataOmit, stats: { components: comps.size, eligible: dynamic.size, staticProps, sites: siteCount, closedOnly: closedOnly.size, deferred: [...deferred.values()].reduce((a, n) => a + n.length, 0) } }
}
