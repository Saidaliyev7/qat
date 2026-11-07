// The program graph in `qatjs compress` (additions §6.3): dist/graph.json and the route slices under
// dist/graph/, joined from the graphs the build's own compiles made (program-graph.js).
//
// Off the main thread: `graphJob` hands the files' graphs (the JSON text the compile cache already
// holds) to a worker (graph-worker.js), which joins and writes them while compress goes on; compress
// waits for it before proof.json. A build whose modules and chunks are all the last build's
// (graph.bin's fingerprint) starts no worker: every file is the last build's.
//
// Incremental like the rest of compress. node_modules/.qat/compress/graph-files.bin keeps, per
// file, its compile key, interface, dependencies and where its segment sits in the graph.json
// written, so an unchanged file's segment is read back from that graph.json, not made again; and a
// file whose bytes would not change is not written (graph.json when no segment changed, a module's
// part when its part did not, the route slices when the chunks did not). A file edited so that only
// its spans moved (a store's initial value, a component's text: the same graph but for the nodes'
// spans, its `shape`, and the same dependencies' interfaces) gets no cross-file join: its segment is
// the last one with the new spans (program-graph.js, `respan`). The chunks, parts and slices
// (graph-chunks.bin) and the dist/graph/ digests (graph-digests.bin) are written only when they
// change. `--no-cache` reads none of it.
import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, rmSync, openSync, readFileSync, readSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { deserialize, serialize } from 'node:v8'
import { Worker } from 'node:worker_threads'
import { dirname, join, posix } from 'node:path'
import { moduleCandidates } from '@qatjs/compiler'
import { INDEX_FILE, graphBuilder, graphPath, hashedName, partFile, shapeText, sliceFile, sliceIndex } from '../program-graph.js'

const md5 = (/** @type {string} */ t) => createHash('md5').update(t).digest('base64url')
/** raised when what graph.bin holds changes */
const FORMAT = 8

/**
 * A compile result's program graph as JSON text: the cache's (a cached result holds the text; a
 * fresh one carries the text the cache stored, `programText`), else made here.
 * @param {any} r a `compile()` or `compileRoutes()` result
 * @returns {(() => string) | null}
 */
export function programOf(r) {
  const p = r?.programText ?? r?.meta?.program ?? r?.program
  if (!p) return null
  return typeof p === 'string' ? () => p : () => JSON.stringify(p)
}

/** a chunk as the graph reads it */
/** @typedef {{ fileName: string, name?: string, imports: string[], facadeModuleId: string | null, page: boolean, moduleIds: string[] }} GraphChunk */

/**
 * The chunks (by name: a file name carries a content hash, an id must not) and each route's: the
 * chunks of what it renders (its page, layouts, `catch:` pages) and its set — those, the page
 * entry's, and what they import statically.
 * @param {GraphChunk[]} chunks (`page`: a page entry's chunk)
 * @param {{ file: string, program: () => any, key?: string }[]} tables route tables: their file, program graph and its key
 * @param {string} root
 * @returns {{ key: string, value: () => import('../program-graph.js').Chunks }} `key` identifies the value without making it
 */
export function routeChunks(chunks, tables, root) {
  /** @type {Map<string, string>} */ const names = new Map()
  /** @type {Map<string, number>} */ const used = new Map()
  for (const c of [...chunks].sort((a, b) => (a.fileName < b.fileName ? -1 : 1))) {
    // (the file's name without its hash: the import map's key and report.json's name, so a tool joins them by name)
    const base = c.fileName.replace(/(-[\w-]{8})?\.js$/, '')
    const n = used.get(base) ?? 0
    used.set(base, n + 1)
    names.set(c.fileName, n ? `${base}~${n + 1}` : base)
  }
  const nameOf = (/** @type {string} */ f) => names.get(f) ?? f
  /** @type {string | undefined} */ let key
  const value = () => {
    const byFile = new Map(chunks.map((c) => [c.fileName, c]))
    /** @type {Map<string, any>} */ const byModule = new Map()
    for (const c of chunks) {
      const m = c.facadeModuleId ? graphPath(root, c.facadeModuleId.split('?')[0]) : null
      if (m) byModule.set(m, c)
    }
    /** @type {Map<string, string[]>} */ const memo = new Map()
    /** @returns {string[]} */
    const closure = (/** @type {string} */ f) => {
      const hit = memo.get(f)
      if (hit) return hit
      /** @type {string[]} */ const s = []
      memo.set(f, s)
      const out = new Set([f])
      // (an import that is no chunk of this build — an external, a shared package — is not followed)
      for (const i of byFile.get(f)?.imports ?? []) if (byFile.has(i)) for (const x of closure(i)) out.add(x)
      s.push(...out)
      return s
    }
    const entrySet = new Set(chunks.filter((c) => c.page).flatMap((c) => closure(c.fileName)))
    /** @type {import('../program-graph.js').Chunks['routes']} */ const routes = []
    for (const t of tables) {
      const frag = t.program()
      const rel = graphPath(root, t.file)
      if (!frag || !rel) continue
      // (each route's `renders` edges, found once: not a pass over the table's edges per route)
      /** @type {Map<string, any[]>} */ const renders = new Map()
      for (const [from, kind, to] of frag.edges) if (kind === 'renders' && typeof to !== 'string') renders.set(from, [...(renders.get(from) ?? []), to])
      for (const n of frag.nodes) {
        if (n.kind !== 'route' || n.remote) continue
        /** @type {Set<string>} */ const own = new Set()
        for (const to of renders.get(n.id) ?? []) {
          const target = graphPath(root, join(dirname(t.file), to.spec))
          const c = target ? byModule.get(target) : null
          if (c) own.add(c.fileName)
        }
        const set = new Set(entrySet)
        for (const f of own) for (const x of closure(f)) set.add(x)
        routes.push({ route: `${rel}#${n.id}`, path: n.path ?? n.id, own: [...own].map(nameOf).sort(), set: [...set].map(nameOf).sort() })
      }
    }
    return {
      chunks: chunks.map((c) => ({ name: nameOf(c.fileName), ...(c.page ? { entry: /** @type {const} */ (true) } : {}), imports: c.imports.filter((i) => byFile.has(i)).map(nameOf).sort(), modules: c.moduleIds.map((m) => graphPath(root, m.split('?')[0])).filter((m) => m !== null).sort() })).sort((a, b) => (a.name < b.name ? -1 : 1)),
      routes,
    }
  }
  return {
    // (made when read: the worker has compress's, `GraphJob.chunksKey`)
    get key() {
      return (key ??= md5(JSON.stringify([chunks.map((c) => [nameOf(c.fileName), c.page, c.facadeModuleId, c.imports.map(nameOf), c.moduleIds]), tables.map((t) => [t.file, t.key ?? null])])))
    },
    value,
  }
}

/**
 * The last build's records in a compact form (graph-files.bin): file order, then per file
 * [key, iface, nodeCount, edgeCount, at0, at1, at2, at3, deps, shape] with each dependency an index
 * into the order (or, for a file with no graph, its path: its interface is '').
 * @param {ReturnType<ReturnType<typeof graphBuilder>['state']>} st
 */
function encode(st) {
  const index = new Map(st.order.map((f, i) => [f, i]))
  /** @type {Record<string, any>} */ const tokens = {}
  /** @type {Record<string, string[]>} */ const remotes = {}
  /** @type {any[][]} */ const recs = st.order.map((f) => {
    const r = st.files[f]
    if (r.tokens.length) tokens[f] = r.tokens
    if (r.remotes.length) remotes[f] = r.remotes
    return [r.key, r.iface, r.nodeCount, r.edgeCount, ...(r.at ?? [0, 0, 0, 0]), r.deps.map(([d]) => index.get(d) ?? d), r.shape ?? null]
  })
  return { order: st.order, recs, tokens, remotes, shared: st.shared }
}
/** @param {ReturnType<typeof encode>} e */
function decode(e) {
  /** @type {Record<string, any>} */ const files = {}
  e.order.forEach((f, i) => {
    const [key, iface, nodeCount, edgeCount, a0, a1, a2, a3, deps, shape] = e.recs[i]
    files[f] = { key, iface, nodeCount, edgeCount, at: [a0, a1, a2, a3], deps: deps.map((/** @type {number | string} */ d) => (typeof d === 'number' ? [e.order[d], e.recs[d][1]] : [d, ''])), tokens: e.tokens[f] ?? [], remotes: e.remotes[f] ?? [], ...(shape ? { shape } : {}) }
  })
  return { files, order: e.order, shared: e.shared }
}

/**
 * The chunks and routes as graph-chunks.bin keeps them: each route's own chunks and set as one
 * string of indices into the chunk list (a thousand routes' sets of a hundred names would be
 * strings by the hundred thousand).
 * @param {import('../program-graph.js').Chunks} c
 */
function encodeChunks(c) {
  const index = new Map(c.chunks.map((x, i) => [x.name, i]))
  const ids = (/** @type {string[]} */ names) => names.map((n) => index.get(n) ?? -1).join(',')
  return { chunks: c.chunks, routes: c.routes.map((r) => /** @type {[string, string, string, string | null]} */ ([r.route, r.path, ids(r.own), r.set ? ids(r.set) : null])) }
}
/**
 * (a route's set is decoded when read: only a slice written again reads it)
 * @param {ReturnType<typeof encodeChunks>} e @returns {import('../program-graph.js').Chunks}
 */
function decodeChunks(e) {
  const names = (/** @type {string} */ s) => (s ? s.split(',').map((i) => e.chunks[Number(i)]?.name).filter((n) => n !== undefined) : [])
  return {
    chunks: e.chunks,
    routes: e.routes.map(([route, path, own, set]) => {
      /** @type {{ route: string, path: string, own: string[], set?: string[] }} */ const r = { route, path, own: names(own) }
      /** @type {string[] | undefined} */ let decoded
      if (set !== null) Object.defineProperty(r, 'set', { enumerable: true, get: () => (decoded ??= names(set)) })
      return r
    }),
  }
}

/**
 * The graph's worker, started before the build when the build will need it (a clean build: no
 * graph.bin to say what is unchanged), so that loading it costs the build nothing. An incremental
 * build starts it when it has something to do (after the build: it loads while compress goes on).
 * @param {string} cacheDir @param {boolean} useCache
 * @returns {Worker | null}
 */
export function earlyGraphWorker(cacheDir, useCache) {
  if (useCache && existsSync(join(cacheDir, 'graph.bin'))) return null
  const w = new Worker(new URL('./graph-worker.js', import.meta.url))
  w.unref()
  return w
}

/**
 * The graphs an incremental build sends the worker (D198's remedy: not all of them): the ones this
 * build made, and what they import and re-export, followed through re-exports — what a file whose
 * segment is made reads of other files (their exports and declarations). Resolved here by the
 * app's own paths (relative and `/`-rooted; a `#` alias is left to the worker, which asks for what
 * it still lacks). An unchanged file's graph is otherwise never needed: its segment is read back
 * from the last graph.json, and a part from its segments' texts.
 * @param {[string, { text: () => string, fresh?: boolean }, string | undefined][]} mods [path from the app, its graph, its key]
 * @param {Map<string, string>} last each file's key in the last graph build (graph.bin)
 * @returns {Set<string>}
 */
export function wanted(mods, last) {
  const byRel = new Map(mods.map(([rel, m]) => [rel, m]))
  /** @type {Set<string>} */ const out = new Set()
  /** @type {[string, boolean][]} [file, follow its imports (else only its re-exports)] */ const queue = []
  for (const [rel, m, key] of mods) if (m.fresh !== false || !key || last.get(rel) !== key) out.add(rel), queue.push([rel, true])
  const resolve = (/** @type {string} */ from, /** @type {string} */ spec) => {
    const clean = spec.split('?')[0]
    const base = clean.startsWith('.') ? posix.normalize(posix.join(posix.dirname(from), clean)) : clean.startsWith('/') ? posix.normalize(clean.slice(1)) : null
    if (base === null || base.startsWith('..')) return null
    for (const c of moduleCandidates(base)) if (byRel.has(c)) return c
    return null
  }
  // (a thousand routes' table makes every page wanted: its edit is the one that needs them all)
  for (let i = 0; i < queue.length; i++) {
    const [rel, imports] = queue[i]
    /** @type {any} */ let g
    try {
      g = JSON.parse(/** @type {any} */ (byRel.get(rel)).text())
    } catch {
      continue
    }
    for (const s of [...(imports ? (g?.imports ?? []) : []), ...(g?.reexports ?? [])]) {
      const t = resolve(rel, s.spec)
      if (t && !out.has(t)) out.add(t), queue.push([t, false])
    }
  }
  return out
}

/**
 * The program graph's part of compress (main thread): what the worker needs, and the worker. A
 * build whose fingerprint (every module's key, the chunks, the federation names) is the last
 * build's starts none and keeps every file as it is.
 * @param {{
 *   root: string, outDir: string, cacheDir: string, useCache: boolean,
 *   files: ReturnType<typeof import('./output.js').outputs>,
 *   digests: Map<string, string>,
 *   modules: Map<string, { key?: string, text: () => string, fresh?: boolean }>,
 *   chunks: GraphChunk[] | null,
 *   tables: { file: string, key?: string }[],
 *   exposes?: Record<string, string>,
 *   name?: string | null, remotes?: string[],
 *   worker?: Worker | null,
 * }} o `modules`: absolute file → its graph's JSON text and the key of what made it; `worker`: one
 *   started early (earlyGraphWorker), else one is started here when needed
 * @returns {{ ms: number, done: Promise<{ counts: { nodes: number, edges: number }, slices: Record<string, { file: string }>, written: number, ms: number, files: string[], respanned: string[], remade: string[] }> }}
 *   `files`: the files under dist/graph/
 */
export function graphJob(o) {
  const t0 = performance.now()
  /** @type {[string, string, string | undefined][]} */ const mods = []
  for (const [file, m] of o.modules) {
    const rel = graphPath(o.root, file)
    if (rel) mods.push([rel, file, m.key])
  }
  mods.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const tables = o.tables.map((t) => ({ file: t.file, key: t.key, program: () => null }))
  const chunksKey = o.chunks ? routeChunks(o.chunks, tables, o.root).key : null
  // (what this build's graph is made from: a module without a key is never the same)
  const fingerprint = mods.every((m) => m[2]) ? md5(JSON.stringify([FORMAT, mods.map((m) => m[0] + '\0' + m[2]), chunksKey, o.name ?? null, o.remotes ?? [], o.exposes ?? null])) : null
  const headFile = join(o.cacheDir, 'graph.bin')
  const graphFile = join(o.outDir, 'graph.json')
  /** @type {any} the last build's graph.bin */ let head = null
  if (o.useCache)
    try {
      head = deserialize(readFileSync(headFile))
      if (head?.format !== FORMAT) head = null
    } catch {}
  if (head && fingerprint)
    try {
      const st = statSync(graphFile, { throwIfNoEntry: false })
      if (head?.format === FORMAT && st && st.size === head.graph?.size && st.mtimeMs === head.graph?.mtime && head.fingerprint === fingerprint) {
        const rest = deserialize(readFileSync(join(o.cacheDir, 'graph-digests.bin')))
        if (rest.id !== head.digests) throw new Error('stale')
        o.files.keep(graphFile)
        o.digests.set('graph.json', head.graph.sha)
        for (const l of rest.digests.split('\n')) {
          if (!l) continue
          const [file, sha] = l.split('\t')
          o.files.keepPath(file)
          o.digests.set(file, sha)
        }
        void o.worker?.terminate()
        const files = []
        for (const l of rest.digests.split('\n')) l && files.push(l.slice(0, l.indexOf('\t')))
        return {
          ms: performance.now() - t0,
          done: Promise.resolve({
            counts: rest.counts,
            // (route → its slice file: read when asked)
            get slices() {
              return Object.fromEntries(/** @type {string} */ (rest.routes).split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('\t')), { file: l.slice(l.indexOf('\t') + 1) }]))
            },
            written: 0,
            ms: 0,
            respanned: [],
            remade: [],
            files,
          }),
        }
      }
    } catch {}
  // (with a last build to read back from, only the graphs the worker will read; else all of them)
  const send = head ? wanted(mods.map(([rel, file, key]) => [rel, /** @type {any} */ (o.modules.get(file)), key]), new Map((head.keys ?? '').split('\n').map((/** @type {string} */ l) => /** @type {[string, string]} */ (l.split('\t'))))) : null
  /** @type {GraphJob} */ const job = {
    root: o.root,
    outDir: o.outDir,
    cacheDir: o.cacheDir,
    useCache: o.useCache,
    fingerprint,
    chunksKey,
    // (only the graphs the worker will read: see `wanted`)
    modules: mods.map(([rel, file, key]) => [rel, key ?? null, !send || send.has(rel) ? /** @type {any} */ (o.modules.get(file)).text() : null]),
    chunks: o.chunks,
    tables: o.tables,
    exposes: o.exposes ?? null,
    name: o.name ?? null,
    remotes: o.remotes ?? [],
  }
  const worker = o.worker ?? new Worker(new URL('./graph-worker.js', import.meta.url))
  worker.ref()
  worker.postMessage(job)
  const fileOf = new Map(mods.map(([rel, file]) => [rel, file]))
  const done = new Promise((resolve, reject) => {
    worker.on('message', (/** @type {any} */ m) => {
      // (the worker needs graphs it was not given: of unchanged files a new one resolves into)
      if (m.need) return worker.postMessage({ texts: m.need.map((/** @type {string} */ rel) => [rel, /** @type {any} */ (o.modules.get(/** @type {string} */ (fileOf.get(rel))))?.text() ?? null]) })
      void worker.terminate()
      if (m.error) return reject(new Error('qatjs compress: the program graph: ' + m.error))
      // (one string, not a list of pairs: a message of thousands of small arrays costs this thread)
      for (const l of /** @type {string} */ (m.files).split('\n')) {
        if (!l) continue
        const tab = l.indexOf('\t')
        const file = l.slice(0, tab)
        o.files.keepPath(file)
        o.digests.set(file, l.slice(tab + 1))
      }
      resolve({ ...m.result, files: /** @type {string} */ (m.files).split('\n').filter((l) => l && l !== 'graph.json' && !l.startsWith('graph.json\t')).map((l) => l.slice(0, l.indexOf('\t'))) })
    })
    worker.once('error', reject)
  })
  return { ms: performance.now() - t0, done: /** @type {any} */ (done) }
}

/**
 * @typedef {{
 *   root: string, outDir: string, cacheDir: string, useCache: boolean, fingerprint: string | null,
 *   chunksKey?: string | null,
 *   modules: [string, string | null, string | null][],
 *   chunks: GraphChunk[] | null, tables: { file: string, key?: string }[],
 *   exposes: Record<string, string> | null, name: string | null, remotes: string[],
 * }} GraphJob
 *   `modules`: [path from the app, key, the graph's JSON text (null: ask `need` for it)]
 */

/**
 * Per-stage timings of the graph's work, for benchmarks/scale/graph.mjs (QAT_GRAPH_TIMES=1: compress
 * prints them on stderr as one JSON line). `lap(stage)` adds the time since the last lap to `stage`.
 * Off (the default): null, and nothing is timed.
 */
export function stopwatch() {
  if (!process.env.QAT_GRAPH_TIMES) return null
  /** @type {Record<string, number>} */ const t = {}
  let at = performance.now()
  return {
    t,
    lap(/** @type {string} */ stage) {
      const now = performance.now()
      t[stage] = (t[stage] ?? 0) + now - at
      at = now
    },
  }
}

/** thrown inside the builder when it needs a graph the worker was not given (runGraphJob asks, then tries again) */
const MISSING = Symbol('missing')

/**
 * The worker's part: join the graphs, write dist/graph.json and the slices, keep graph.bin.
 * @param {GraphJob} job
 * @returns {Promise<{ files: string, result: { counts: { nodes: number, edges: number }, slices: Record<string, { file: string }>, written: number, ms: number, respanned: string[], remade: string[] } }>}
 *   `files`: every file of the graph in dist (written or kept) with its sha256, a line each (`path\tsha256-…`)
 */
export async function runGraphJob(job, ask0 = /** @type {((rels: string[]) => Promise<[string, string | null][]>) | null} */ (null)) {
  const t0 = performance.now()
  const sw = stopwatch()
  /** @type {string} the stage a wait for compress interrupts (QAT_GRAPH_TIMES) */ let stage = 'read'
  // (a wait for graphs compress holds is its own stage)
  const need = ask0 && (async (/** @type {string[]} */ rels) => (sw?.lap(stage), await ask0(rels).finally(() => sw?.lap('need'))))
  const headFile = join(job.cacheDir, 'graph.bin')
  const filesFile = join(job.cacheDir, 'graph-files.bin')
  const tableFile = join(job.cacheDir, 'graph-chunks.bin')
  const digestsFile = join(job.cacheDir, 'graph-digests.bin')
  const graphFile = join(job.outDir, 'graph.json')
  /** @type {any} */ let head = null
  /** @type {any} */ let last = null
  /** @type {any} the last build's chunks, parts and slices (graph-chunks.bin: written when they change) */ let table = null
  if (job.useCache)
    try {
      head = deserialize(readFileSync(headFile))
      const st = statSync(graphFile, { throwIfNoEntry: false })
      if (head?.format !== FORMAT || !st || st.size !== head.graph?.size || st.mtimeMs !== head.graph?.mtime) head = null
      if (head) last = deserialize(readFileSync(filesFile))
      if (last?.fingerprint !== head?.fingerprint) last = head = null
      if (last) table = deserialize(readFileSync(tableFile))
      if (table?.id !== last?.table) last = head = table = null
    } catch {
      head = last = table = null
    }
  /** @type {Map<string, string>} the last build's digests of the slice files */
  const lastDigests = new Map()
  /** @type {any} graph-digests.bin as the last build left it */ let rest = null
  if (head)
    try {
      rest = deserialize(readFileSync(digestsFile))
      if (rest.id === head.digests) for (const l of rest.digests.split('\n')) l && lastDigests.set(...(/** @type {[string, string]} */ (l.split('\t'))))
      else rest = null
    } catch {}
  // (without the last build's list, nothing in dist/graph/ is accounted for: what this build does
  // not write there is removed after it, below — not all of it first, to be written again)
  const unlisted = !lastDigests.size
  sw?.lap(stage)
  stage = 'set'
  const previous = last && {
    ...decode(last.records),
    text: () => readFileSync(graphFile, 'utf8'),
    // (a range of the last graph.json: by bytes when it is ASCII, as it nearly always is)
    range: head.graph.ascii ? (/** @type {number} */ at, /** @type {number} */ n) => readRange(graphFile, at, n) : null,
  }
  const b = graphBuilder({ root: job.root, name: job.name, remotes: job.remotes, previous })
  /** @type {Map<string, () => any>} */ const frags = new Map()
  /** @type {Map<string, string | null>} */ const texts = new Map()
  /** @type {Set<string>} */ const missing = new Set()
  for (const [rel, key, text] of job.modules) {
    if (text !== null) texts.set(rel, text)
    let f = /** @type {any} */ (undefined)
    const load = () => {
      if (f !== undefined) return f
      const t = texts.get(rel)
      if (t === undefined) throw (missing.add(rel), MISSING)
      return (f = t === null ? null : JSON.parse(t))
    }
    frags.set(rel, load)
    // (its shape from its text, not its parsed graph: an unchanged file's is never needed)
    const shape = () => {
      const t = texts.get(rel)
      if (t === undefined) throw (missing.add(rel), MISSING)
      return t === null ? '-' : shapeText(t)
    }
    b.set(rel, load, key ?? undefined, undefined, shape)
  }
  sw?.lap(stage)
  stage = 'ask'
  // (the graphs it will need and was not given, asked for at once: every one without a last build
  // to read back from; else those whose key changed, and what the files to be made resolved into
  // last time — a file to be made reads its dependencies' declarations)
  if (need) {
    /** @type {Set<string>} */ const ask = new Set()
    /** @type {string[]} the files whose segments are made */ const made = []
    const want = (/** @type {string} */ rel) => {
      if (!texts.has(rel) && frags.has(rel)) ask.add(rel)
      for (const [d] of previous?.files[rel]?.deps ?? []) if (!texts.has(d) && frags.has(d)) ask.add(d)
    }
    for (const [rel, key] of job.modules) {
      const rec = previous?.files[rel]
      // (a file of the last build's content: read back, unless an interface it read changed)
      if (rec && rec.key === key) continue
      made.push(rel)
      // (an edit that changed only spans, of the same interface and dependencies: its segment is the
      // last one with new spans, and no other file's graph is read for it — no cross-file join)
      try {
        if (texts.has(rel) && b.respans(rel)) continue
      } catch (e) {
        if (e !== MISSING) throw e
      }
      want(rel)
    }
    if (ask.size) for (const [rel, t] of await need([...ask])) texts.set(rel, t)
    // (an interface that changed — a declaration added to a shared component — remakes the
    // segments that read it: their graphs and their dependencies', asked for at once too)
    if (previous) {
      ask.clear()
      try {
        const changed = made.filter((rel) => previous.files[rel] && b.iface(rel) !== previous.files[rel].iface)
        if (changed.length) {
          // (who read them: only when an interface changed)
          const set = new Set(changed)
          for (const [f, rec] of Object.entries(previous.files)) if (rec.deps.some((/** @type {[string, string]} */ [d]) => set.has(d))) want(f)
        }
      } catch (e) {
        if (e !== MISSING) throw e
      }
      if (ask.size) for (const [rel, t] of await need([...ask])) texts.set(rel, t)
    }
  }
  /** `fn()`, asking for the graphs it lacks until it has them (after a few rounds, all it lacks at once) */
  const attempt = async (/** @type {() => any} */ fn) => {
    for (let round = 0; ; round++) {
      missing.clear()
      try {
        return fn()
      } catch (e) {
        if (e !== MISSING || !need) throw e === MISSING ? new Error(`no graph for ${[...missing].join(', ')}`) : e
        const rels = round < 3 ? [...missing] : job.modules.map(([rel]) => rel).filter((rel) => !texts.has(rel))
        for (const [rel, t] of await need(rels)) texts.set(rel, t)
      }
    }
  }
  sw?.lap(stage)
  stage = 'chunks'
  if (job.exposes) b.setExposes(job.exposes)
  const tables = job.tables.map((t) => ({ file: t.file, key: t.key, program: () => frags.get(/** @type {string} */ (graphPath(job.root, t.file)))?.() ?? null }))
  // (the route tables' graphs are asked for like any other: a table unchanged since the last build
  // is not sent, and new chunks read it — D248)
  const chunks = job.chunks
  const rc = chunks ? await attempt(() => routeChunks(chunks, tables, job.root)) : null
  // (compress made the key for the fingerprint)
  const chunksKey = rc ? (job.chunksKey ?? rc.key) : null
  // the chunks: the last build's when they are the same (each route's slice is then the same too)
  const same = !!last && !!rc && last.chunksKey === chunksKey
  /** @type {import('../program-graph.js').Chunks} */ const cv = same ? decodeChunks(table.chunks) : rc ? await attempt(() => rc.value()) : { chunks: [], routes: [] }
  b.setChunks(cv)

  /** @type {[string, string][]} every graph file with its digest */ const files = []
  /** @type {Map<string, string>} the slice files' digests */ const digests = new Map()
  /** @type {Promise<unknown>[]} writes, in parallel on the thread pool */ const pending = []
  /** @type {Set<string>} */ const dirs = new Set()
  let written = 0
  const write = (/** @type {string} */ file, /** @type {string} */ text, /** @type {Map<string, string> | null} */ into = null, /** @type {string | null} */ sha = null) => {
    const abs = join(job.outDir, file)
    const dir = dirname(abs)
    if (!dirs.has(dir)) mkdirSync(dir, { recursive: true }), dirs.add(dir)
    const data = Buffer.from(text)
    pending.push(writeFile(abs, data))
    written++
    const d = sha ?? 'sha256-' + createHash('sha256').update(data).digest('base64')
    files.push([file, d])
    into?.set(file, d)
    return { d, ascii: data.length === text.length }
  }
  sw?.lap(stage)
  stage = 'join'
  const built = await attempt(() => b.build())
  sw?.lap(stage)
  stage = 'graphJson'
  /** @type {any} */ let graphMeta = head?.graph ?? null
  if (previous && !(await attempt(() => built.changed()))) files.push(['graph.json', head.graph.sha])
  else {
    // (an ASCII last graph.json: its unchanged segments are copied as bytes; else made as text)
    /** @type {Buffer | null} */ let data = null
    if (previous && head.graph?.ascii)
      try {
        data = built.bytes(readFileSync(graphFile))
      } catch {}
    let ascii = true
    if (!data) {
      const text = await attempt(() => built.text())
      data = Buffer.from(text)
      ascii = data.length === text.length
    }
    // (written now, not with the rest: its size and time go into graph.bin)
    mkdirSync(job.outDir, { recursive: true })
    writeFileSync(graphFile, data)
    written++
    const d = 'sha256-' + createHash('sha256').update(data).digest('base64')
    files.push(['graph.json', d])
    const st = statSync(graphFile)
    graphMeta = { sha: d, size: st.size, mtime: st.mtimeMs, ascii }
  }
  const state = await attempt(() => b.state())
  sw?.lap(stage)
  stage = 'parts'
  // the slices (D198): one part per chunk (shared by every route that holds it), one slice per
  // route naming its chunks, and the index naming the slices and the parts (D207, as an import map
  // names the JS chunks: a renamed part rewrites the index, no slice) — the parts and slices named by their
  // content, as the JS chunks are: an unchanged one keeps its name and is not written again, and
  // what the last build wrote and this one does not name is removed (below), as assets/ is pruned
  const { routes, parts } = await attempt(() => b.slices())
  /** @type {Map<string, string>} chunk → its part's file */ const partNames = new Map()
  /** @type {Record<string, string>} the last build's */ const lastParts = table?.parts ?? {}
  const keep = (/** @type {string} */ file, /** @type {string} */ sha) => (files.push([file, sha]), digests.set(file, sha))
  /** written unless the last build wrote these bytes under this name (a content-addressed name with its digest) */
  const put = (/** @type {string} */ name, /** @type {string} */ text) => {
    const h = hashedName(name, text)
    if (lastDigests.get(h.file) === h.sha) keep(h.file, h.sha)
    else write(h.file, text, digests, h.sha)
    return h.file
  }
  // (a part renamed changes the index, which maps chunk → part, and no slice: slices name chunks only, D207)
  let renamed = !same
  for (const [chunk, s] of parts) {
    const prevFile = lastParts[chunk]
    const prev = prevFile ? lastDigests.get(prevFile) : undefined
    // (a part whose segments were all read back, of the same chunks, is the last build's)
    if (prevFile && prev && !s.made && same) {
      keep(prevFile, prev), partNames.set(chunk, prevFile)
      continue
    }
    const file = put(partFile(chunk), await attempt(() => s.text()))
    partNames.set(chunk, file)
    if (file !== prevFile) renamed = true
  }
  sw?.lap(stage)
  stage = 'slices'
  /** @type {Record<string, { file: string }>} */ const slices = {}
  /** @type {{ route: string, path: string, file: string }[]} */ const entries = []
  // (the same chunks: each slice is the last build's, whatever its parts' names; a slice holds the
  // route and its chunk set, by chunk name)
  const lastRoutes = /** @type {Record<string, string> | undefined} */ (table?.routes)
  /** the slices are the last build's (else written, when their bytes changed) */
  let slicesKept = false
  if (same && lastRoutes && cv.routes.every((r) => !routes.has(r.route) || (lastRoutes[r.route] && lastDigests.has(lastRoutes[r.route])))) {
    for (const r of cv.routes) {
      if (!routes.has(r.route)) continue
      const file = lastRoutes[r.route]
      keep(file, /** @type {string} */ (lastDigests.get(file)))
      slices[r.route] = { file }
      entries.push({ route: r.route, path: r.path, file })
    }
    slicesKept = true
  } else {
    /** @type {Set<string>} */ const taken = new Set()
    for (const r of cv.routes) {
      const s = routes.get(r.route)
      if (!s) continue
      let name = sliceFile(r.path)
      // (two tables with one path: the second gets a number)
      if (taken.has(name)) name = name.replace(/\.json$/, `.${taken.size}.json`)
      taken.add(name)
      const file = put(name, s.text())
      slices[r.route] = { file }
      entries.push({ route: r.route, path: r.path, file })
    }
  }
  sw?.lap(stage)
  stage = 'index'
  // (the index: every slice and every part by its file; unchanged unless a part or a slice was renamed)
  if (!renamed && same && lastDigests.has(INDEX_FILE)) keep(INDEX_FILE, /** @type {string} */ (lastDigests.get(INDEX_FILE)))
  else {
    const index = sliceIndex(entries, job.name, partNames)
    const h = hashedName(INDEX_FILE, index)
    if (lastDigests.get(INDEX_FILE) === h.sha) keep(INDEX_FILE, h.sha)
    else write(INDEX_FILE, index, digests, h.sha)
  }
  sw?.lap(stage)
  await Promise.all(pending)
  sw?.lap('flush')
  // (what the last build wrote under graph/ and this one did not: gone; without its list, whatever
  // dist/graph/ holds that this build did not name)
  if (unlisted) prune(join(job.outDir, 'graph'), 'graph', digests)
  else for (const f of lastDigests.keys()) if (!digests.has(f)) rmSync(join(job.outDir, f), { force: true })
  sw?.lap('prune')
  try {
    mkdirSync(job.cacheDir, { recursive: true })
    const fp = job.fingerprint ?? 'none'
    // (each of the three written only when what it holds changed: an edit that keeps the chunks and
    // the files' names rewrites graph-files.bin and graph.bin alone)
    const tableId = same && !renamed && slicesKept && table ? table.id : newId()
    if (tableId !== table?.id) {
      writeFileSync(tableFile + '.tmp', serialize({ id: tableId, chunks: same ? table.chunks : encodeChunks(cv), parts: Object.fromEntries(partNames), routes: Object.fromEntries(Object.entries(slices).map(([r, s]) => [r, s.file])) }))
      renameSync(tableFile + '.tmp', tableFile)
    }
    writeFileSync(filesFile + '.tmp', serialize({ fingerprint: fp, records: encode(state), chunksKey, table: tableId }))
    renameSync(filesFile + '.tmp', filesFile)
    const d = { counts: built.counts, routes: Object.entries(slices).map(([r, s]) => `${r}\t${s.file}`).join('\n'), digests: [...digests].map(([f, d]) => `${f}\t${d}`).join('\n') }
    const digestsId = rest && rest.counts.nodes === d.counts.nodes && rest.counts.edges === d.counts.edges && rest.routes === d.routes && rest.digests === d.digests ? rest.id : newId()
    if (digestsId !== rest?.id) {
      writeFileSync(digestsFile + '.tmp', serialize({ id: digestsId, ...d }))
      renameSync(digestsFile + '.tmp', digestsFile)
    }
    writeFileSync(headFile + '.tmp', serialize({ format: FORMAT, fingerprint: fp, digests: digestsId, graph: graphMeta, keys: job.modules.map(([rel, key]) => `${rel}\t${key ?? ''}`).join('\n') }))
    renameSync(headFile + '.tmp', headFile)
  } catch {}
  sw?.lap('cache')
  // (how each segment of this build was had: made again with new spans only, or made — joined)
  /** @type {string[]} */ const respanned = []
  /** @type {string[]} */ const remade = []
  for (const [f, sg] of b.segments) if (sg.made) (sg.respanned ? respanned : remade).push(f)
  return { files: files.map(([f, d]) => `${f}\t${d}`).join('\n'), result: { counts: built.counts, slices, written, ms: performance.now() - t0, respanned: respanned.sort(), remade: remade.sort(), ...(sw ? { stages: sw.t } : {}) } }
}

/** a name for what one build wrote to the cache (graph.bin and graph-files.bin name the files they go with) */
const newId = () => createHash('md5').update(`${process.pid}\0${performance.timeOrigin + performance.now()}\0${Math.random()}`).digest('base64url')

/**
 * Removes what `dir` (dist/graph/, as `rel`) holds that `keep` does not name, and the folders left
 * empty: a build without the last one's list of its files (a clean build into an old dist/).
 * @param {string} dir @param {string} rel @param {Map<string, string>} keep paths from dist/
 * @returns {boolean} `dir` is empty now
 */
function prune(dir, rel, keep) {
  /** @type {import('node:fs').Dirent[]} */ let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return false
  }
  let left = entries.length
  for (const e of entries) {
    const r = `${rel}/${e.name}`
    if (e.isDirectory()) {
      if (prune(join(dir, e.name), r, keep)) rmSync(join(dir, e.name), { recursive: true, force: true }), left--
    } else if (!keep.has(r)) rmSync(join(dir, e.name), { force: true }), left--
  }
  return left === 0
}

/** `n` bytes of a file from `at` (an ASCII file: bytes are characters) */
function readRange(/** @type {string} */ f, /** @type {number} */ at, /** @type {number} */ n) {
  const fd = openSync(f, 'r')
  try {
    const buf = Buffer.alloc(n)
    readSync(fd, buf, 0, n, at)
    return buf.toString('latin1')
  } finally {
    closeSync(fd)
  }
}
