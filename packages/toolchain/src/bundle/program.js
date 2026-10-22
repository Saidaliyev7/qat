// The program graph in `qat compress` (additions §6.3): dist/graph.json and the route slices under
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
// part when its part did not, the route slices when the chunks did not). `--no-cache` reads none of it.
import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, rmSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { deserialize, serialize } from 'node:v8'
import { Worker } from 'node:worker_threads'
import { dirname, join } from 'node:path'
import { graphBuilder, graphPath, partFile, sliceFile } from '../program-graph.js'

const md5 = (/** @type {string} */ t) => createHash('md5').update(t).digest('base64url')
/** raised when what graph.bin holds changes */
const FORMAT = 5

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
    const base = c.name ?? c.fileName.replace(/(-[\w-]{8})?\.js$/, '')
    const n = used.get(base) ?? 0
    used.set(base, n + 1)
    names.set(c.fileName, n ? `${base}~${n + 1}` : base)
  }
  const nameOf = (/** @type {string} */ f) => names.get(f) ?? f
  const key = md5(JSON.stringify([chunks.map((c) => [nameOf(c.fileName), c.page, c.facadeModuleId, c.imports.map(nameOf), c.moduleIds]), tables.map((t) => [t.file, t.key ?? null])]))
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
      for (const n of frag.nodes) {
        if (n.kind !== 'route' || n.remote) continue
        /** @type {Set<string>} */ const own = new Set()
        for (const [from, kind, to] of frag.edges) {
          if (from !== n.id || kind !== 'renders' || typeof to === 'string') continue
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
      chunks: chunks.map((c) => ({ name: nameOf(c.fileName), imports: c.imports.filter((i) => byFile.has(i)).map(nameOf).sort(), modules: c.moduleIds.map((m) => graphPath(root, m.split('?')[0])).filter((m) => m !== null).sort() })).sort((a, b) => (a.name < b.name ? -1 : 1)),
      routes,
    }
  }
  return { key, value }
}

/**
 * The last build's records in a compact form (graph-files.bin): file order, then per file
 * [key, iface, nodeCount, edgeCount, at0, at1, at2, at3, deps] with each dependency an index into
 * the order (or, for a file with no graph, its path: its interface is '').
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
    return [r.key, r.iface, r.nodeCount, r.edgeCount, ...(r.at ?? [0, 0, 0, 0]), r.deps.map(([d]) => index.get(d) ?? d)]
  })
  return { order: st.order, recs, tokens, remotes, shared: st.shared }
}
/** @param {ReturnType<typeof encode>} e */
function decode(e) {
  /** @type {Record<string, any>} */ const files = {}
  e.order.forEach((f, i) => {
    const [key, iface, nodeCount, edgeCount, a0, a1, a2, a3, deps] = e.recs[i]
    files[f] = { key, iface, nodeCount, edgeCount, at: [a0, a1, a2, a3], deps: deps.map((/** @type {number | string} */ d) => (typeof d === 'number' ? [e.order[d], e.recs[d][1]] : [d, ''])), tokens: e.tokens[f] ?? [], remotes: e.remotes[f] ?? [] }
  })
  return { files, order: e.order, shared: e.shared }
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
 * @returns {{ ms: number, done: Promise<{ counts: { nodes: number, edges: number }, slices: Record<string, { file: string }>, written: number, ms: number, files: string[] }> }}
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
  if (o.useCache && fingerprint)
    try {
      const head = deserialize(readFileSync(headFile))
      const st = statSync(graphFile, { throwIfNoEntry: false })
      if (head?.format === FORMAT && st && st.size === head.graph?.size && st.mtimeMs === head.graph?.mtime && head.fingerprint === fingerprint) {
        const rest = deserialize(readFileSync(join(o.cacheDir, 'graph-digests.bin')))
        if (rest.fingerprint !== fingerprint) throw new Error('stale')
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
            files,
          }),
        }
      }
    } catch {}
  /** @type {GraphJob} */ const job = {
    root: o.root,
    outDir: o.outDir,
    cacheDir: o.cacheDir,
    useCache: o.useCache,
    fingerprint,
    // (every graph's text: what the worker needs is known only from the last build's records, and a
    // question to this thread waits for it to be idle — sending them all costs less)
    modules: mods.map(([rel, file, key]) => [rel, key ?? null, /** @type {any} */ (o.modules.get(file)).text()]),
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
      if (m.error) return reject(new Error('qat compress: the program graph: ' + m.error))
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
 *   modules: [string, string | null, string | null][],
 *   chunks: GraphChunk[] | null, tables: { file: string, key?: string }[],
 *   exposes: Record<string, string> | null, name: string | null, remotes: string[],
 * }} GraphJob
 *   `modules`: [path from the app, key, the graph's JSON text (null: ask `need` for it)]
 */

/** thrown inside the builder when it needs a graph the worker was not given (runGraphJob asks, then tries again) */
const MISSING = Symbol('missing')

/**
 * The worker's part: join the graphs, write dist/graph.json and the slices, keep graph.bin.
 * @param {GraphJob} job
 * @returns {Promise<{ files: string, result: { counts: { nodes: number, edges: number }, slices: Record<string, { file: string }>, written: number, ms: number } }>}
 *   `files`: every file of the graph in dist (written or kept) with its sha256, a line each (`path\tsha256-…`)
 */
export async function runGraphJob(job, need = /** @type {((rels: string[]) => Promise<[string, string | null][]>) | null} */ (null)) {
  const t0 = performance.now()
  const headFile = join(job.cacheDir, 'graph.bin')
  const filesFile = join(job.cacheDir, 'graph-files.bin')
  const graphFile = join(job.outDir, 'graph.json')
  /** @type {any} */ let head = null
  /** @type {any} */ let last = null
  if (job.useCache)
    try {
      head = deserialize(readFileSync(headFile))
      const st = statSync(graphFile, { throwIfNoEntry: false })
      if (head?.format !== FORMAT || !st || st.size !== head.graph?.size || st.mtimeMs !== head.graph?.mtime) head = null
      if (head) last = deserialize(readFileSync(filesFile))
      if (last?.fingerprint !== head?.fingerprint) last = head = null
    } catch {
      head = last = null
    }
  /** @type {Map<string, string>} the last build's digests of the slice files */
  const lastDigests = new Map()
  if (head)
    try {
      const rest = deserialize(readFileSync(join(job.cacheDir, 'graph-digests.bin')))
      if (rest.fingerprint === head.fingerprint) for (const l of rest.digests.split('\n')) l && lastDigests.set(...(/** @type {[string, string]} */ (l.split('\t'))))
    } catch {}
  // (without the last build's list, dist/graph/ starts over: nothing in it is unaccounted for)
  if (!lastDigests.size) rmSync(join(job.outDir, 'graph'), { recursive: true, force: true })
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
    b.set(rel, load, key ?? undefined)
  }
  /** `fn()`, asking for the graphs it lacks until it has them */
  const attempt = async (/** @type {() => any} */ fn) => {
    for (;;) {
      missing.clear()
      try {
        return fn()
      } catch (e) {
        if (e !== MISSING || !need) throw e === MISSING ? new Error(`no graph for ${[...missing].join(', ')}`) : e
        for (const [rel, t] of await need([...missing])) texts.set(rel, t)
      }
    }
  }
  if (job.exposes) b.setExposes(job.exposes)
  const tables = job.tables.map((t) => ({ file: t.file, key: t.key, program: () => frags.get(/** @type {string} */ (graphPath(job.root, t.file)))?.() ?? null }))
  const rc = job.chunks ? routeChunks(job.chunks, tables, job.root) : null
  // the chunks: the last build's when they are the same (each route's slice is then the same too)
  const same = !!last && !!rc && last.chunksKey === rc.key
  /** @type {import('../program-graph.js').Chunks} */ const cv = same ? last.chunks : rc ? rc.value() : { chunks: [], routes: [] }
  b.setChunks(cv)

  /** @type {[string, string][]} every graph file with its digest */ const files = []
  /** @type {Map<string, string>} the slice files' digests */ const digests = new Map()
  /** @type {Promise<unknown>[]} writes, in parallel on the thread pool */ const pending = []
  /** @type {Set<string>} */ const dirs = new Set()
  let written = 0
  const write = (/** @type {string} */ file, /** @type {string} */ text, /** @type {Map<string, string> | null} */ into = null) => {
    const abs = join(job.outDir, file)
    const dir = dirname(abs)
    if (!dirs.has(dir)) mkdirSync(dir, { recursive: true }), dirs.add(dir)
    const data = Buffer.from(text)
    pending.push(writeFile(abs, data))
    written++
    const d = 'sha256-' + createHash('sha256').update(data).digest('base64')
    files.push([file, d])
    into?.set(file, d)
    return { d, ascii: data.length === text.length }
  }
  const built = await attempt(() => b.build())
  /** @type {any} */ let graphMeta = head?.graph ?? null
  if (previous && !(await attempt(() => built.changed()))) files.push(['graph.json', head.graph.sha])
  else {
    const text = await attempt(() => built.text())
    // (written now, not with the rest: its size and time go into graph.bin)
    const data = Buffer.from(text)
    mkdirSync(job.outDir, { recursive: true })
    writeFileSync(graphFile, data)
    written++
    const d = 'sha256-' + createHash('sha256').update(data).digest('base64')
    files.push(['graph.json', d])
    const st = statSync(graphFile)
    graphMeta = { sha: d, size: st.size, mtime: st.mtimeMs, ascii: data.length === text.length }
  }
  const state = b.state()
  // the slices: one part per chunk (shared by every route that holds it), one file per route
  const { routes, parts } = await attempt(() => b.slices())
  for (const [chunk, s] of parts) {
    const file = partFile(chunk)
    const prev = lastDigests.get(file)
    // (a part whose segments were read back, of the same chunks, is the last build's; one made
    // again is compared with it)
    if (prev && !s.made && same) {
      files.push([file, prev]), digests.set(file, prev)
      continue
    }
    const text = await attempt(() => s.text())
    if (prev && readIf(join(job.outDir, file)) === text) files.push([file, prev]), digests.set(file, prev)
    else write(file, text, digests)
  }
  /** @type {Record<string, { file: string }>} */ const slices = {}
  if (same)
    for (const [route, file] of Object.entries(/** @type {Record<string, string>} */ (last.routes))) {
      const sha = /** @type {string} */ (lastDigests.get(file))
      files.push([file, sha])
      digests.set(file, sha)
      slices[route] = { file }
    }
  else {
    /** @type {Set<string>} */ const taken = new Set()
    for (const r of cv.routes) {
      const s = routes.get(r.route)
      if (!s) continue
      let file = sliceFile(r.path)
      // (two tables with one path: the second gets a number)
      if (taken.has(file)) file = file.replace(/\.json$/, `.${taken.size}.json`)
      taken.add(file)
      write(file, s.text(), digests)
      slices[r.route] = { file }
    }
  }
  await Promise.all(pending)
  // (what the last build wrote under graph/ and this one did not: gone)
  for (const f of lastDigests.keys()) if (!digests.has(f)) rmSync(join(job.outDir, f), { force: true })
  try {
    mkdirSync(job.cacheDir, { recursive: true })
    const fp = job.fingerprint ?? 'none'
    writeFileSync(filesFile + '.tmp', serialize({ fingerprint: fp, records: encode(state), chunksKey: rc?.key ?? null, chunks: { chunks: cv.chunks, routes: cv.routes.map(({ route, path, own }) => ({ route, path, own })) }, routes: Object.fromEntries(Object.entries(slices).map(([r, s]) => [r, s.file])) }))
    renameSync(filesFile + '.tmp', filesFile)
    const digestsFile = join(job.cacheDir, 'graph-digests.bin')
    writeFileSync(digestsFile + '.tmp', serialize({ fingerprint: fp, counts: built.counts, routes: Object.entries(slices).map(([r, s]) => `${r}\t${s.file}`).join('\n'), digests: [...digests].map(([f, d]) => `${f}\t${d}`).join('\n') }))
    renameSync(digestsFile + '.tmp', digestsFile)
    writeFileSync(headFile + '.tmp', serialize({ format: FORMAT, fingerprint: fp, graph: graphMeta }))
    renameSync(headFile + '.tmp', headFile)
  } catch {}
  return { files: files.map(([f, d]) => `${f}\t${d}`).join('\n'), result: { counts: built.counts, slices, written, ms: performance.now() - t0 } }
}

/** a file's text, or null */
function readIf(/** @type {string} */ f) {
  try {
    return readFileSync(f, 'utf8')
  } catch {
    return null
  }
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
