// The program graph (additions §6.3, Phase 8 B1): the files' graphs, made by the compiler in the
// compile it does anyway (`meta.program`, `moduleGraph`, `compileRoutes(…, { program })`), joined
// into one: each file's ids get its path from the app (`src/cart.qx#Cart.count`), and what one file
// says about another (an import, a store field read, a child's event, a route's page) is resolved
// to the other file's node. `compress` writes it as dist/graph.json with a slice per route; `dev`
// keeps it in .qat/graph.json, updated on every transform.
//
// Incremental by file, never a full rebuild: a file's part of the graph (its segment: its nodes
// and the edges its syntax makes, serialized) is kept until the file changes or the interface of a
// file it resolved into does (that file's exports and its node ids and kinds: an edit to a
// component's markup changes neither for its importers). `build()` joins the segments. Across
// processes (compress), `state()` is what the next build needs to reuse them: per file its key,
// interface, dependencies and where its segment sits in the graph.json written — an unchanged
// file's graph is not even parsed, and its segment is read back from that graph.json.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import * as nodePath from 'node:path'
import { gzipSync } from 'node:zlib'
import { moduleCandidates } from '@qatjs/compiler'
import { CURRENT, schemaURL } from '@qatjs/schemas'
import { relativeUnder } from './paths.js'

const posix = nodePath.posix
const SCHEMA = schemaURL('graph')
/** graph v2 (D207): the slices' index maps chunk → part, the route slices name chunks only */
const VERSION = CURRENT.graph

/** an id: the file's path from the app, `#`, the declaration's local id ('' for the module) */
export const graphId = (/** @type {string} */ file, /** @type {string} */ local) => (local ? `${file}#${local}` : file)

/**
 * A file's path in the graph: from `root`, with `/` (never the platform's separator, never
 * absolute), or null outside it or in a package. The same on Windows (`path.win32`) as on Linux.
 * @param {string} root @param {string} file
 */
export const graphPath = (root, file, path = nodePath) => {
  // (the common case without path.relative: a file under root, written with root's own spelling)
  const fast = file.length > root.length + 1 && file.startsWith(root) && file[root.length] === path.sep && !file.includes('..') ? file.slice(root.length + 1) : null
  const rel = fast !== null ? (path.sep === '\\' ? fast.replaceAll('\\', '/') : fast) : relativeUnder(root, file, path)
  return rel && !/(^|\/)node_modules\//.test(rel) ? rel : null
}

/** what a call set may hold: what can be called */
const CALLABLE = new Set(['load', 'form', 'action', 'event', 'handler', 'operation'])
/** what a write set may hold: what can be assigned */
const WRITABLE = new Set(['state', 'store', 'prop'])
const ATTRS = ['domain', 'exported', 'tag', 'binds', 'path', 'scoped', 'remote', 'mode', 'budget', 'fields', 'contract', 'permissions']

/** a content digest (not a security one: identity of a text across builds) */
const digest = (/** @type {string} */ s) => createHash('md5').update(s).digest('base64url')

/**
 * A file's shape from its graph's JSON text (as the compiler's `JSON.stringify` writes it): the text
 * without the nodes' spans, digested — what `JSON.stringify` with spans left out gives, without
 * parsing. (`"span"` is never a node's first key; in a string its quote is escaped.)
 * @param {string} text
 */
export const shapeText = (text) => digest(text.replace(/,"span":\[[\d,]*\]/g, ''))

/**
 * @typedef {import('@qatjs/compiler').FileGraph} FileGraph
 * @typedef {import('@qatjs/compiler').Endpoint} Endpoint
 * @typedef {{
 *   key: string, iface: string, deps: [string, string][], nodeCount: number, edgeCount: number,
 *   tokens: { id: string, kind: string, token: string, value?: string }[], remotes: string[],
 *   at?: [number, number, number, number], shape?: string,
 * }} SegRecord
 *   what outlives a build: `deps` [file, its interface when the segment was made]; `at`: where its
 *   nodes and its edges sit in the graph.json written (offsets and lengths); `shape`: its graph
 *   without the nodes' spans (a digest: an edit that moves text and changes nothing else keeps it)
 * @typedef {SegRecord & { nodes?: string, edges?: string, sliceNodes?: string, sliceEdges?: string, made: boolean, respanned?: boolean }} Segment
 *   (`made`: by this build; else read back: its texts come from the last graph.json; `respanned`:
 *   made from the last one's texts with new spans, `respan`)
 * @typedef {{ key: string, iface: string | null, frag: FileGraph | null, load: (() => FileGraph | null) | null, kinds?: Map<string, string>, shape?: string | (() => string) }} Entry
 * @typedef {{ chunks: { name: string, entry?: true, imports: string[], modules: string[] }[], routes: { route: string, path: string, own: string[], set?: string[] }[] }} Chunks
 *   compress's chunks (by name, the files' hashes left out) and each route's: the chunks of what it
 *   renders (`own`) and its whole set (`set`: those and what they import statically, the entry's too;
 *   absent: its slice is the last build's)
 */

/**
 * @param {{
 *   root: string,
 *   name?: string | null,
 *   remotes?: string[],
 *   exists?: (file: string) => boolean,
 *   previous?: { files: Record<string, SegRecord>, order: string[], shared: string, text: () => string | null, range?: ((at: number, n: number) => string) | null } | null,
 * }} o
 *   `name`: a federation remote's name (graph.json's `name`); `remotes`: a shell's remote names
 *   (their exposes are nodes `<remote>:qat.federate.js#<expose>`); `exists`: is there a file at this
 *   path from the app (default: the disk); `previous`: the last build's `state()` and its graph.json
 */
export function graphBuilder({ root, name = null, remotes = [], exists, previous = null }) {
  root = nodePath.resolve(root)
  /** @type {Map<string, Entry>} */ const files = new Map()
  /** @type {Map<string, Segment>} */ const segments = new Map()
  /** @type {Map<string, string | null>} */ const resolved = new Map()
  let version = 0
  const remoteSet = new Set(remotes)
  /** @type {Record<string, string>} expose key → the exposed file (a remote's qat.federate.js) */
  let exposes = {}
  /** @type {Chunks} */ let chunks = { chunks: [], routes: [] }
  /** @type {Record<string, string> | null} package.json `imports` */ let aliases = null
  const fileExists =
    exists ??
    ((/** @type {string} */ f) => {
      const st = statSync(nodePath.join(root, f), { throwIfNoEntry: false })
      return !!st?.isFile()
    })

  const aliasOf = (/** @type {string} */ spec) => {
    if (aliases === null) {
      aliases = {}
      try {
        const imp = JSON.parse(readFileSync(nodePath.join(root, 'package.json'), 'utf8')).imports ?? {}
        for (const [k, v] of Object.entries(imp)) {
          const t = typeof v === 'string' ? v : (v?.browser ?? v?.import ?? v?.default)
          if (typeof t === 'string') aliases[k] = t
        }
      } catch {}
    }
    for (const [k, v] of Object.entries(aliases)) {
      if (k === spec) return v
      const star = k.indexOf('*')
      if (star >= 0 && spec.startsWith(k.slice(0, star)) && spec.endsWith(k.slice(star + 1))) return v.replace('*', spec.slice(star, spec.length - (k.length - star - 1)))
    }
    return null
  }

  /** the file `spec` names from `from` (paths from the app), or null (a package, outside the app) */
  function resolve(/** @type {string} */ from, /** @type {string} */ spec) {
    const k = posix.dirname(from) + '\0' + spec
    const hit = resolved.get(k)
    if (hit !== undefined) return hit
    let base = null
    const clean = spec.split('?')[0]
    if (clean.startsWith('.')) base = posix.normalize(posix.join(posix.dirname(from), clean))
    else if (clean.startsWith('/')) base = posix.normalize(clean.slice(1))
    else if (clean.startsWith('#')) {
      const t = aliasOf(clean)
      if (t) base = posix.normalize(t.replace(/^\.\//, ''))
    }
    let out = null
    if (base !== null && !base.startsWith('..') && !posix.isAbsolute(base))
      for (const c of moduleCandidates(base))
        if (files.has(c) || fileExists(c)) {
          out = c
          break
        }
    resolved.set(k, out)
    return out
  }

  /** the remote expose a bare specifier names (`payments/routes` → its node), or null */
  const remoteOf = (/** @type {string} */ spec) => {
    const [r, ...rest] = spec.split('/')
    return remoteSet.has(r) ? `${r}:qat.federate.js#./${rest.join('/')}` : null
  }

  /** a file's graph, parsed when first needed */
  const fragOf = (/** @type {string} */ file) => {
    const e = files.get(file)
    if (!e) return null
    if (!e.frag && e.load) (e.frag = e.load()), (e.load = null)
    return e.frag
  }
  const kindsOf = (/** @type {string} */ file) => {
    const e = files.get(file)
    if (!e) return null
    if (!e.kinds) {
      /** @type {Map<string, string>} */ const kinds = new Map()
      for (const n of fragOf(file)?.nodes ?? []) kinds.set(n.id, n.kind)
      e.kinds = kinds
    }
    return e.kinds
  }
  /** what other files' segments depend on: exports, re-exports, node ids and kinds */
  const ifaceOf = (/** @type {string} */ file) => {
    const e = files.get(file)
    if (!e) return ''
    if (e.iface === null) {
      const f = fragOf(file)
      e.iface = f ? digest(JSON.stringify([f.exports, f.reexports, f.nodes.map((n) => n.id + ' ' + n.kind)])) : '-'
    }
    return e.iface
  }

  /**
   * A file's graph without its nodes' spans (a digest): the same shape and the same dependencies'
   * interfaces make the same edges and the same nodes but for their spans (`segment` reads nothing
   * else of the file's graph), so a segment of that shape is the last one with the spans replaced.
   */
  const shapeOf = (/** @type {string} */ file) => {
    const e = /** @type {Entry} */ (files.get(file))
    if (typeof e.shape === 'function') e.shape = e.shape()
    else if (e.shape === undefined) {
      const f = fragOf(file)
      e.shape = f ? digest(JSON.stringify(f, (k, v) => (k === 'span' ? undefined : v))) : '-'
    }
    return e.shape
  }

  /**
   * An export of `file`: the file that declares it and its local name (re-exports followed).
   * @returns {{ file: string, local: string } | null}
   */
  function exportOf(/** @type {string} */ file, /** @type {string} */ name, /** @type {Set<string>} */ deps, depth = 0) {
    const f = fragOf(file)
    if (!f || depth > 8) return null
    if (name === '*') return { file, local: '' }
    const local = f.exports[name]
    if (local !== undefined) return { file, local }
    for (const r of f.reexports) {
      if (r.name !== name && r.name !== '*') continue
      const t = resolve(file, r.spec)
      if (!t) continue
      deps.add(t)
      /** @type {{ file: string, local: string } | null} */ const found = exportOf(t, r.name === '*' ? name : r.imported, deps, depth + 1)
      if (found) return found
    }
    return null
  }

  /** a node of `file` named by `local`, or the nearest above it (`cart.items.push` → `cart.items`) */
  function valid(/** @type {string} */ file, /** @type {string} */ local) {
    const kinds = kindsOf(file)
    if (!kinds) return null
    for (let l = local; ; ) {
      if (kinds.has(l)) return graphId(file, l)
      const i = l.lastIndexOf('.')
      if (i <= 0) return null
      l = l.slice(0, i)
    }
  }
  const kindOf = (/** @type {string} */ id) => {
    const i = id.indexOf('#')
    return kindsOf(i < 0 ? id : id.slice(0, i))?.get(i < 0 ? '' : id.slice(i + 1))
  }

  /** an endpoint of `file`'s graph as an id (null: not a node of the app) */
  function endpoint(/** @type {string} */ file, /** @type {Endpoint} */ e, /** @type {Set<string>} */ deps) {
    if (typeof e === 'string') return valid(file, e)
    if (e.spec.startsWith('remote:')) return `${e.spec.slice(7)}:qat.federate.js#${e.name}`
    const target = resolve(file, e.spec)
    if (!target) return null
    deps.add(target)
    const x = exportOf(target, e.name, deps)
    if (!x) return null
    const path = e.path?.join('.') ?? ''
    return valid(x.file, x.local && path ? `${x.local}.${path}` : x.local || path)
  }

  /** a context key as an id (not a node: a `provide` and an `inject` meet when their keys are equal) */
  function tokenId(/** @type {string} */ file, /** @type {any} */ t, /** @type {Set<string>} */ deps) {
    if (typeof t === 'string') return graphId(file, t)
    if ('symbol' in t) return `symbol:${t.symbol}`
    const target = resolve(file, t.spec)
    if (!target) return null
    deps.add(target)
    const x = exportOf(target, t.name, deps)
    if (!x) return null
    const path = t.path?.join('.') ?? ''
    return graphId(x.file, x.local && path ? `${x.local}.${path}` : x.local || path)
  }

  /** one file's part of the graph */
  function segment(/** @type {string} */ file) {
    const f = /** @type {FileGraph} */ (fragOf(file))
    /** @type {Set<string>} */ const deps = new Set()
    const nodeLines = []
    const sliceNodes = []
    /** @type {[string, string, string][]} */ const edgeList = []
    /** @type {Segment['tokens']} */ const tokens = []
    const seen = new Set()
    const edge = (/** @type {string} */ a, /** @type {string} */ k, /** @type {string} */ b) => {
      if (a === b) return
      const key = a + '\0' + k + '\0' + b
      if (seen.has(key)) return
      seen.add(key)
      edgeList.push([a, k, b])
    }
    for (const n of f.nodes) {
      const id = graphId(file, n.id)
      /** @type {any} */ const out = { id, kind: n.kind }
      if (n.name) out.name = n.name
      out.span = n.span
      if (n.in !== undefined) out.in = graphId(file, n.in)
      for (const k of ATTRS) if (/** @type {any} */ (n)[k] !== undefined) out[k] = /** @type {any} */ (n)[k]
      // (a compile knows the types written in the file; qatjs check --explore's checker writes 'checker')
      if (n.domain !== undefined) out.domainSource = 'file'
      if (n.writes) {
        const w = [...new Set(n.writes.map((e) => endpoint(file, e, deps)).filter((x) => x !== null && WRITABLE.has(/** @type {string} */ (kindOf(x)))))]
        if (w.length) out.writes = w
        for (const x of w) edge(id, 'writes', /** @type {string} */ (x))
      }
      if (n.calls) {
        const c = [...new Set(n.calls.map((e) => endpoint(file, e, deps)).filter((x) => x !== null && CALLABLE.has(/** @type {string} */ (kindOf(x)))))]
        if (c.length) out.calls = c
        for (const x of c) edge(id, 'calls', /** @type {string} */ (x))
      }
      if (n.token) {
        const t = tokenId(file, n.token, deps)
        // (a provide's value: what an inject of the same token reads, 9c B1)
        const v = n.kind === 'provide' && n.value ? endpoint(file, n.value, deps) : null
        if (t) (out.token = t), tokens.push({ id, kind: n.kind, token: t, ...(v ? { value: v } : {}) })
      }
      nodeLines.push(JSON.stringify(out))
      sliceNodes.push(`{"id":${JSON.stringify(id)},"kind":"${n.kind}"}`)
    }
    for (const [a, k, b] of f.edges) {
      const x = endpoint(file, a, deps)
      const y = x && endpoint(file, b, deps)
      if (!x || !y) continue
      if (k === 'calls' && !CALLABLE.has(/** @type {string} */ (kindOf(y)))) continue
      edge(x, k, y)
    }
    /** @type {string[]} */ const remotes = []
    for (const i of f.imports) {
      const r = remoteOf(i.spec)
      if (r) {
        edge(file, 'imports', r), remotes.push(r)
        continue
      }
      const t = resolve(file, i.spec)
      if (!t) continue
      deps.add(t)
      if (files.has(t)) edge(file, 'imports', t)
    }
    for (const [, k, b] of edgeList) if (k === 'imports' && /^[^/#]+:qat\.federate\.js#/.test(b) && !remotes.includes(b)) remotes.push(b)
    deps.delete(file)
    const edgeLines = edgeList.map((e) => JSON.stringify(e))
    const nodes = nodeLines.join(',\n')
    const edges = edgeLines.join(',\n')
    const sliceEdges = edgeLines.join(',')
    const sliceText = sliceNodes.join(',')
    return {
      key: /** @type {Entry} */ (files.get(file)).key,
      iface: ifaceOf(file),
      nodes,
      edges,
      nodeCount: nodeLines.length,
      edgeCount: edgeLines.length,
      deps: /** @type {[string, string][]} */ ([...deps].sort().map((d) => [d, ifaceOf(d)])),
      tokens,
      remotes,
      sliceNodes: sliceText,
      sliceEdges,
      made: true,
    }
  }

  /**
   * The segment of a file whose shape is the last build's (`rec`): its edges and its nodes read back
   * from the last graph.json, the nodes' spans replaced from this graph — no other file is read (no
   * cross-file join), byte for byte what `segment` makes. Null when the texts do not line up.
   * @param {string} file @param {SegRecord} rec @returns {Segment | null}
   */
  function respan(file, rec) {
    const f = fragOf(file)
    const at = rec.at
    if (!f || !at || f.nodes.length !== rec.nodeCount) return null
    const read = previous?.range ?? ((/** @type {number} */ a, /** @type {number} */ n) => ((prevText ??= previous?.text() ?? ''), prevText.slice(a, a + n)))
    const old = at[1] ? read(at[0], at[1]).split(',\n') : []
    if (old.length !== f.nodes.length) return null
    const nodes = []
    for (let i = 0; i < old.length; i++) {
      const n = JSON.parse(old[i])
      if (n.id !== graphId(file, f.nodes[i].id) || !('span' in n)) return null
      n.span = f.nodes[i].span
      nodes.push(JSON.stringify(n))
    }
    const edges = at[3] ? read(at[2], at[3]) : ''
    return { ...rec, key: /** @type {Entry} */ (files.get(file)).key, nodes: nodes.join(',\n'), edges, made: true, respanned: true }
  }

  /** is a segment made from these dependencies still right? */
  const fresh = (/** @type {SegRecord} */ s) => s.deps.every(([d, i]) => ifaceOf(d) === i)
  /** @type {boolean | null} are the files the last build's (what a specifier resolves to is then the same) */ let sameFiles = null
  const filesAsBefore = () => (sameFiles ??= !!previous && previous.order.length === files.size && previous.order.every((f) => files.has(f)))
  /** may `file`'s segment be the last one with new spans (`respan`)? */
  const respannable = (/** @type {string} */ file, /** @type {SegRecord | undefined} */ rec) => !!rec?.shape && !!rec.at && filesAsBefore() && fresh(rec) && shapeOf(file) === rec.shape

  /** the segment of `file`: this process's, the last build's (read back), or made */
  function segmentOf(/** @type {string} */ file, force = false) {
    const e = /** @type {Entry} */ (files.get(file))
    const kept = segments.get(file)
    if (kept && kept.key === e.key && (!force || kept.made) && fresh(kept)) return kept
    const rec = previous?.files[file]
    /** @type {Segment | null} */ let s = null
    if (!force && rec && rec.key === e.key && rec.at && fresh(rec)) s = { ...rec, made: false }
    // (an edit that changed only spans — a store's value, a component's text — of the same
    // interface and dependencies: the last edges, no cross-file join)
    else if (!force && rec && respannable(file, rec)) s = respan(file, /** @type {SegRecord} */ (rec))
    s ??= segment(file)
    segments.set(file, s)
    return s
  }
  /** a segment's texts (read back from the last graph.json when it was not made by this build) */
  let prevText = /** @type {string | null | undefined} */ (undefined)
  /** the digest of the last `build()`'s shared part (for `state()`) */
  let sharedLast = ''
  const textsOf = (/** @type {Segment} */ s) => {
    if (s.nodes !== undefined) return /** @type {{ nodes: string, edges: string }} */ (s)
    prevText ??= previous?.text() ?? null
    const at = /** @type {[number, number, number, number]} */ (s.at)
    if (prevText === null) throw new Error('qatjs compress: the last graph.json is gone (the graph cache is stale)')
    s.nodes = prevText.slice(at[0], at[0] + at[1])
    s.edges = prevText.slice(at[2], at[2] + at[3])
    return /** @type {{ nodes: string, edges: string }} */ (s)
  }
  /**
   * A segment's part texts (ids and kinds; edges on one line): made with it, or derived from its
   * graph.json texts — read back by range when the last text is not in memory (a one-file build
   * reads only the segments of the parts that changed).
   */
  const sliceTexts = (/** @type {Segment} */ s) => {
    if (s.sliceNodes !== undefined) return /** @type {{ sliceNodes: string, sliceEdges: string }} */ (s)
    let nodes = s.nodes
    let edges = s.edges
    if (nodes === undefined || edges === undefined) {
      const at = /** @type {[number, number, number, number]} */ (s.at)
      if (prevText === undefined && previous?.range) (nodes = previous.range(at[0], at[1])), (edges = previous.range(at[2], at[3]))
      else ({ nodes, edges } = textsOf(s))
    }
    s.sliceNodes = nodes ? /** @type {{ id: string, kind: string }[]} */ (JSON.parse(`[${nodes}]`)).map((n) => `{"id":${JSON.stringify(n.id)},"kind":"${n.kind}"}`).join(',') : ''
    // (an edge's line holds no newline: JSON escapes it)
    s.sliceEdges = edges.replaceAll(',\n', ',')
    return /** @type {{ sliceNodes: string, sliceEdges: string }} */ (s)
  }

  const sortedFiles = () => [...files.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

  /** the parts that are no one file's: a remote's exposes, the remotes a shell uses, chunks, provide → inject */
  function shared(/** @type {Segment[]} */ parts) {
    const nodes = []
    /** @type {[string, string, string][]} */ const edges = []
    for (const [key, target] of Object.entries(exposes).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const id = `qat.federate.js#${key}`
      nodes.push({ id, kind: 'expose', span: [1, 1, 1, 1], name: key })
      if (files.has(target)) edges.push([id, 'imports', target])
    }
    for (const id of [...new Set(parts.flatMap((p) => p.remotes))].sort()) nodes.push({ id, kind: 'remote', span: [1, 1, 1, 1], remote: id.slice(0, id.indexOf(':')) })
    // chunks: what each holds, what it imports; a route's own chunks (its set is their reach)
    for (const c of chunks.chunks) {
      nodes.push({ id: `chunk:${c.name}`, kind: 'chunk', span: [1, 1, 1, 1], ...(c.entry ? { entry: true } : {}), modules: c.modules.filter((m) => files.has(m)) })
      for (const i of c.imports) edges.push([`chunk:${c.name}`, 'imports', `chunk:${i}`])
    }
    for (const r of chunks.routes) for (const c of r.own) edges.push([r.route, 'chunk', `chunk:${c}`])
    /** @type {Map<string, { id: string, value?: string }[]>} */ const provides = new Map()
    /** @type {{ id: string, token: string }[]} */ const injects = []
    for (const p of parts)
      for (const t of p.tokens) {
        if (t.kind === 'provide') provides.set(t.token, [...(provides.get(t.token) ?? []), t])
        else injects.push(t)
      }
    // a provide reaches each inject of its token; the inject reads the value provided (9c B1)
    for (const i of injects)
      for (const p of provides.get(i.token) ?? []) {
        edges.push([p.id, 'provides', i.id])
        if (p.value) edges.push([i.id, 'reads', p.value])
      }
    return { nodes, edges }
  }

  return {
    /** the files in the graph (path from the app → entry) */
    files,
    /** the file `spec` names from `from` (paths from the app) */
    resolve,
    /**
     * A file's graph (the compiler's), by its path from the app: the graph, or a function that
     * returns it (called only if a segment must be made). `key` names its content (a compile key,
     * a digest) for the cache; without one it is this process's. `iface`: its interface, when known.
     * `shape`: its shape (`shapeText` of its graph's JSON text), or a function that makes it.
     * @param {string} file @param {FileGraph | (() => FileGraph | null)} frag @param {string} [key] @param {string} [iface] @param {() => string} [shape]
     */
    set(file, frag, key, iface, shape) {
      const old = files.get(file)
      if (old && key && old.key === key) return
      const k = key ?? `v${++version}`
      // (the last build's interface of the same content)
      const rec = previous?.files[file]
      const known = iface ?? (rec && rec.key === k ? rec.iface : undefined)
      files.set(file, { key: k, iface: known ?? null, frag: typeof frag === 'function' ? null : frag, load: typeof frag === 'function' ? frag : null, ...(shape ? { shape } : {}) })
      // (a new file can be what a specifier resolved to nothing before)
      if (!old) resolved.clear(), (sameFiles = null)
    },
    /** a file's interface (what other files' segments read of it: a digest) */
    iface(/** @type {string} */ file) {
      return ifaceOf(file)
    },
    /**
     * Will `file`'s segment be the last one with new spans (`respan`: no other file's graph read)?
     * Its graph's shape and every dependency's interface are the last build's.
     */
    respans(/** @type {string} */ file) {
      return files.has(file) && respannable(file, previous?.files[file])
    },
    /** the segments this process has: how each was had (`made`, `respanned`) */
    segments,
    /** a file left the app */
    remove(/** @type {string} */ file) {
      if (!files.delete(file)) return
      segments.delete(file)
      resolved.clear()
      sameFiles = null
    },
    /** a remote's exposes: key → the exposed file (from the app) */
    setExposes(/** @type {Record<string, string>} */ e) {
      exposes = e
    },
    /** compress's chunks and each route's (see Chunks) */
    setChunks(/** @type {Chunks} */ c) {
      chunks = c
    },
    /** the graph as data (what `text()` writes) */
    graph() {
      return JSON.parse(this.text())
    },
    /**
     * graph.json: one node or edge per line, files in path order, then what is no one file's.
     * `changed()`: does its text differ from the last build's (a segment made by this build is
     * compared with the one it replaces); `text()` makes it and records where each segment sits,
     * for `state()`.
     */
    build() {
      const order = sortedFiles()
      const parts = order.map((f) => segmentOf(f))
      const s = shared(parts)
      const counts = { nodes: parts.reduce((n, p) => n + p.nodeCount, 0) + s.nodes.length, edges: parts.reduce((n, p) => n + p.edgeCount, 0) + s.edges.length }
      const head = { $schema: SCHEMA, version: VERSION, ...(name ? { name } : {}), counts }
      const sharedNodes = s.nodes.map((n) => JSON.stringify(n))
      const sharedEdges = s.edges.map((e) => JSON.stringify(e))
      const sharedDigest = digest(JSON.stringify(head) + '\0' + sharedNodes.join('\n') + '\0' + sharedEdges.join('\n'))
      sharedLast = sharedDigest
      return {
        counts,
        changed: () => {
          if (!previous || previous.shared !== sharedDigest || previous.order.length !== order.length || previous.order.some((f, i) => f !== order[i])) return true
          for (let i = 0; i < parts.length; i++) {
            const p = parts[i]
            if (!p.made) continue
            const was = previous.files[order[i]]
            if (!was?.at || was.nodeCount !== p.nodeCount || was.edgeCount !== p.edgeCount) return true
            // (by range when the last text can be read so: a one-file edit reads one segment's bytes)
            const range = previous.range ?? ((/** @type {number} */ a, /** @type {number} */ n) => ((prevText ??= previous.text() ?? ''), prevText.slice(a, a + n)))
            if (range(was.at[0], was.at[1]) !== p.nodes || range(was.at[2], was.at[3]) !== p.edges) return true
            // (the same texts: the segment sits where it sat)
            p.at = was.at
          }
          return false
        },
        text: () => {
          // (pieces, and each segment's offsets in the result: read back by the next build)
          /** @type {string[]} */ const out = []
          let at = 0
          const put = (/** @type {string} */ t) => (out.push(t), (at += t.length))
          put(`${JSON.stringify(head).slice(0, -1)},"nodes":[\n`)
          let first = true
          for (const p of parts) {
            const t = textsOf(p)
            p.at = [0, 0, 0, 0]
            if (!t.nodes) continue
            if (!first) put(',\n')
            p.at[0] = at
            p.at[1] = t.nodes.length
            put(t.nodes)
            first = false
          }
          for (const n of sharedNodes) first ? put(n) : (put(',\n'), put(n)), (first = false)
          put('\n],"edges":[\n')
          first = true
          for (const p of parts) {
            const t = textsOf(p)
            if (!t.edges) continue
            if (!first) put(',\n')
            const a = /** @type {[number, number, number, number]} */ (p.at)
            a[2] = at
            a[3] = t.edges.length
            put(t.edges)
            first = false
          }
          for (const e of sharedEdges) first ? put(e) : (put(',\n'), put(e)), (first = false)
          put('\n]}\n')
          return out.join('')
        },
        /**
         * The same file as bytes, from the last graph.json's bytes (`prev`, ASCII): an unchanged
         * segment is that file's range, not decoded and encoded again. Null when a text this build
         * made is not ASCII (offsets must stay bytes and characters at once): `text()` then.
         * @param {Buffer} prev
         * @returns {Buffer | null}
         */
        bytes: (prev) => {
          /** @type {Buffer[]} */ const out = []
          let at = 0
          const put = (/** @type {Buffer} */ b) => (out.push(b), (at += b.length))
          const ascii = (/** @type {string} */ t) => Buffer.from(t, 'latin1')
          for (const p of parts) if (p.made && (Buffer.byteLength(/** @type {string} */ (p.nodes)) !== p.nodes?.length || Buffer.byteLength(/** @type {string} */ (p.edges)) !== p.edges?.length)) return null
          if (sharedNodes.some((n) => Buffer.byteLength(n) !== n.length) || sharedEdges.some((e) => Buffer.byteLength(e) !== e.length)) return null
          /** each part's range in `prev` (read before the offsets are set anew) */
          const from = parts.map((p) => (p.made ? null : /** @type {[number, number, number, number]} */ ([.../** @type {number[]} */ (p.at)])))
          const piece = (/** @type {number} */ i, /** @type {0 | 2} */ k) => {
            const p = parts[i]
            const f = from[i]
            return f ? prev.subarray(f[k], f[k] + f[k + 1]) : ascii(/** @type {string} */ (k === 0 ? p.nodes : p.edges))
          }
          put(ascii(`${JSON.stringify(head).slice(0, -1)},"nodes":[\n`))
          const sep = ascii(',\n')
          let first = true
          for (let i = 0; i < parts.length; i++) {
            const b = piece(i, 0)
            const p = parts[i]
            p.at = [0, 0, 0, 0]
            if (!b.length) continue
            if (!first) put(sep)
            p.at[0] = at
            p.at[1] = b.length
            put(b)
            first = false
          }
          for (const n of sharedNodes) first ? put(ascii(n)) : (put(sep), put(ascii(n))), (first = false)
          put(ascii('\n],"edges":[\n'))
          first = true
          for (let i = 0; i < parts.length; i++) {
            const b = piece(i, 2)
            if (!b.length) continue
            if (!first) put(sep)
            const a = /** @type {[number, number, number, number]} */ (parts[i].at)
            a[2] = at
            a[3] = b.length
            put(b)
            first = false
          }
          for (const e of sharedEdges) first ? put(ascii(e)) : (put(sep), put(ascii(e))), (first = false)
          put(ascii('\n]}\n'))
          return Buffer.concat(out, at)
        },
      }
    },
    /** graph.json's text */
    text() {
      return this.build().text()
    },
    /** what the next build needs to reuse this one's segments (after `build().text()`, or a `changed()` that said no) */
    state() {
      /** @type {Record<string, SegRecord>} */ const out = {}
      for (const [f, s] of segments) {
        const { nodes, edges, sliceNodes, sliceEdges, made, respanned, ...rec } = s
        void nodes, void edges, void sliceNodes, void sliceEdges, void respanned
        // (a segment's shape, made here: only the next build reads it, so dev never makes it)
        if (made && !rec.shape) s.shape = rec.shape = shapeOf(f)
        out[f] = rec
      }
      return { files: out, order: sortedFiles(), shared: sharedLast }
    },
    /**
     * The route slices (compress, D198): a route's slice is the route and its chunk set, the chunks
     * by name only (D207: the index maps each name to its part's file, as the import map does for
     * the JS chunks); a chunk's part (its modules' nodes, ids and kinds, and the edges their syntax
     * makes) is one file every route that holds the chunk shares, as the JavaScript chunks are.
     * Both are named by their content (`hashedName`): a route's slice changes exactly when its set
     * does, a part when its modules' graphs do. No spans: what runtime consumers need. A part's
     * `made`: it may have changed (a segment in it was made by this build, other than by `respan`); `text()` makes it, from
     * the segments' texts (an unchanged module's own graph is not needed for it).
     * @returns {{ routes: Map<string, { set: string[], text: () => string }>, parts: Map<string, { made: boolean, text: () => string }> }}
     */
    slices() {
      /** @type {Map<string, { set: string[], text: () => string }>} */ const routes = new Map()
      /** @type {Map<string, { made: boolean, text: () => string }>} */ const parts = new Map()
      for (const c of chunks.chunks) {
        const held = c.modules.filter((m) => files.has(m))
        const segs = held.map((m) => segmentOf(m))
        const head = { $schema: SCHEMA, version: VERSION, ...(name ? { name } : {}), slice: `chunk:${c.name}` }
        parts.set(c.name, {
          // (a segment made again with new spans only is the same in a part: no spans there)
          made: segs.some((p) => p.made && !p.respanned),
          text: () => {
            const full = segs.map(sliceTexts)
            const nodes = [`{"id":${JSON.stringify('chunk:' + c.name)},"kind":"chunk"}`, ...full.map((p) => p.sliceNodes).filter(Boolean)]
            const edges = full.map((p) => p.sliceEdges).filter(Boolean)
            return `${JSON.stringify(head).slice(0, -1)},"nodes":[${nodes.join(',')}],"edges":[${edges.join(',')}],"modules":${JSON.stringify(held)}}\n`
          },
        })
      }
      for (const r of chunks.routes) {
        // (a set is read only by a slice written again: compress decodes the last build's when read)
        if (!('set' in r)) continue
        const head = { $schema: SCHEMA, version: VERSION, ...(name ? { name } : {}), slice: r.route }
        // (each chunk of the set by its name: its part's file is the index's; the route → chunk edges
        // are implied, a slice holds its set)
        routes.set(r.route, {
          get set() {
            return /** @type {string[]} */ (r.set)
          },
          text: () => `${JSON.stringify(head).slice(0, -1)},"nodes":[${[`{"id":${JSON.stringify(r.route)},"kind":"route"}`, .../** @type {string[]} */ (r.set).map((c) => `{"id":${JSON.stringify('chunk:' + c)},"kind":"chunk"}`)].join(',')}],"edges":[]}\n`,
        })
      }
      return { routes, parts }
    },
  }
}

/**
 * A route's slice file under dist/, before its content hash (`hashedName`):
 * `graph/routes/<path>.json` (`/` → index, `/users/:id` → users/_id)
 */
export function sliceFile(/** @type {string} */ path) {
  const p = path === '/' ? 'index' : path === '*' ? '_404' : path.replace(/^\//, '').replace(/\*\*?/g, '_all').replace(/:/g, '_').replace(/[^\w/.-]+/g, '_')
  return `graph/routes/${p}.json`
}

/** a chunk's part of the slices, before its content hash (`hashedName`): `graph/chunks/<chunk name>.json` */
export const partFile = (/** @type {string} */ chunk) => `graph/chunks/${chunk}.json`

/**
 * the slices' index under dist/: each route's slice file and each chunk's part file (the one
 * unhashed name, as index.html is for the JS chunks; served as manifest.json is, `no-cache`)
 */
export const INDEX_FILE = 'graph/index.json'

/**
 * A slice or part file named by its content, as the JavaScript chunks are: `graph/chunks/cart.json`
 * → `graph/chunks/cart-<8 characters of its sha256, base64url>.json`. Also its sha256 (proof.json's
 * form), from the same hash.
 * @param {string} file @param {string | Uint8Array} data
 */
export function hashedName(file, data) {
  const h = createHash('sha256').update(data).digest()
  return { file: file.replace(/\.json$/, `-${h.toString('base64url').slice(0, 8)}.json`), sha: 'sha256-' + h.toString('base64') }
}

/**
 * The slices' index (graph/index.json, schema `graph` v2, `slice: "index"`): a node per route with
 * its path and its slice's file, then a node per chunk with its part's file (D207: the map from
 * chunk name to hashed part, as the import map is for the JS chunks; in chunk-name order). A
 * runtime consumer starts here, then loads a route's slice and only the parts it needs.
 * @param {{ route: string, path: string, file: string }[]} entries
 * @param {string | null} [name]
 * @param {Map<string, string>} [parts] chunk name → its part's file
 */
export function sliceIndex(entries, name = null, parts = new Map()) {
  const head = { $schema: SCHEMA, version: VERSION, ...(name ? { name } : {}), slice: 'index' }
  const chunks = [...parts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([c, file]) => JSON.stringify({ id: 'chunk:' + c, kind: 'chunk', file }))
  return `${JSON.stringify(head).slice(0, -1)},"nodes":[${[...entries.map((e) => JSON.stringify({ id: e.route, kind: 'route', path: e.path, file: e.file })), ...chunks].join(',\n')}],"edges":[]}\n`
}

/** gzip size of a text */
export const gzipSize = (/** @type {string} */ t) => gzipSync(t).length

/** a content key for a file's graph made here (a plain module's digest) */
export const digestOf = (/** @type {string} */ text) => createHash('sha256').update(text).digest('base64url')

/**
 * The graph `qatjs dev` keeps (.qat/graph.json): each transform hands in its file's graph, which
 * replaces that file's segment only (never a full rebuild); the file is written a moment after
 * the last update (`flush()` writes it now).
 * @param {string} root
 * @param {{ name?: string | null, remotes?: string[], exposes?: Record<string, string>, wait?: number }} [o]
 */
export function devGraph(root, { name = null, remotes = [], exposes, wait = 100 } = {}) {
  root = nodePath.resolve(root)
  const b = graphBuilder({ root, name, remotes })
  if (exposes) b.setExposes(exposes)
  const file = nodePath.join(root, '.qat', 'graph.json')
  /** @type {ReturnType<typeof setTimeout> | null} */ let timer = null
  const write = () => {
    timer = null
    try {
      mkdirSync(nodePath.dirname(file), { recursive: true })
      writeFileSync(file, b.text())
    } catch {}
  }
  return {
    builder: b,
    file,
    /** a transform's graph for `abs` (null: the file has none, or was removed) */
    update(/** @type {string} */ abs, /** @type {FileGraph | null} */ frag) {
      const rel = graphPath(root, abs)
      if (!rel) return
      if (frag) b.set(rel, frag)
      else b.remove(rel)
      if (!timer) (timer = setTimeout(write, wait)), timer.unref?.()
    },
    /** write .qat/graph.json now */
    flush() {
      if (timer) clearTimeout(timer)
      write()
    },
  }
}

/**
 * One file's graph, compiled as dev compiles it (null: not a module the graph reads, or it does not
 * compile). @param {any} compiler @param {string} file @param {string} code
 */
export function fileGraph(compiler, file, code) {
  if (/\.react\.[jt]sx$/.test(file)) return null
  if (/\.(qx|tsx|jsx)$/.test(file) || /\.qx\.(ts|js)$/.test(file)) return compiler.compile(code, { filename: file, program: true }).meta.program ?? null
  if (/(^|[\\/])routes\.[jt]s$/.test(file)) {
    try {
      return compiler.compileRoutes(code, { filename: file, program: true }).program ?? null
    } catch {
      return null
    }
  }
  if (/\.(m?js|ts|mts)$/.test(file) && !/\.d\.ts$/.test(file)) return compiler.moduleGraph(file, code)
  return null
}

/**
 * The graph of a whole app, read from its files (`qatjs graph` without a build, the tests' full
 * rebuild): every module reachable from index.html's scripts (and a remote's exposes) through
 * imports, re-exports and split points, each compiled as dev compiles it.
 * @param {string} root
 * @param {{ files?: string[], name?: string | null, remotes?: string[], exposes?: Record<string, string> }} [o]
 *   `files`: exactly these (absolute paths) instead
 */
export async function buildGraph(root, o = {}) {
  root = nodePath.resolve(root)
  const compiler = await import('@qatjs/compiler')
  const b = graphBuilder({ root, name: o.name ?? null, remotes: o.remotes ?? [] })
  const read = (/** @type {string} */ f) => readFileSync(f, 'utf8')
  /** @param {string} file absolute @returns {FileGraph | null} */
  const add = (file) => {
    const rel = graphPath(root, file)
    if (!rel || b.files.has(rel) || !existsSync(file)) return null
    const frag = fileGraph(compiler, file, read(file))
    if (frag) b.set(rel, frag)
    return frag
  }
  if (o.exposes) b.setExposes(o.exposes)
  if (o.files) for (const f of o.files) add(f)
  else {
    const queue = Object.values(o.exposes ?? {}).map((f) => nodePath.join(root, f))
    const html = nodePath.join(root, 'index.html')
    if (existsSync(html)) for (const m of read(html).matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']\/?([^"']+)["']/gi)) queue.push(nodePath.join(root, m[1]))
    while (queue.length) {
      const f = /** @type {string} */ (queue.shift())
      /** @type {FileGraph | null} */ const frag = add(f)
      if (!frag) continue
      const rel = /** @type {string} */ (graphPath(root, f))
      for (const s of [...frag.imports.map((i) => i.spec), ...frag.reexports.map((r) => r.spec)]) {
        const t = b.resolve(rel, s)
        if (t && !b.files.has(t)) queue.push(nodePath.join(root, t))
      }
    }
  }
  return b
}
