// What `qatjs compress` reuses from its last build (cache.js holds it): compiled modules, the
// runtime findings of each module (core trimming), minified sizes, finished CSS and core sizes.
// A build re-compiles only the modules whose source changed; when the last build's trim still
// holds for this one's modules, the scan pass is skipped (compress checks it after the build).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { toURLPath } from '../paths.js'
import { decide, scanModule } from '../units.js'
import { openCache } from './cache.js'
import { moduleLabel } from './graph.js'

/** literal keys of `t('…')` where `t` is imported (i18n, when an app has it) */
const T_IMPORT = /\bimport\s*\{[^}]*\bt\b[^}]*\}\s*from\s*['"]/
const T_CALL = /(?<![\w$.])t\(\s*(['"`])([^'"`\\$\n]+)\1/g
const ENV = /\bimport\.meta\.env\.([A-Za-z_$][\w$]*)/g

/**
 * @typedef {{ findings: import('../units.js').Finding[], names: string[], env: string[], i18n: string[] }} Facts
 */

/** facts stored as JSON text, parsed on first use */
function lazyFacts(/** @type {string} */ json) {
  /** @type {Facts | undefined} */ let v
  const get = () => (v ??= /** @type {Facts} */ (JSON.parse(json)))
  return /** @type {Facts} */ ({
    get findings() {
      return get().findings
    },
    get names() {
      return get().names
    },
    get env() {
      return get().env
    },
    get i18n() {
      return get().i18n
    },
  })
}

/**
 * @param {string} root
 * @param {{ read?: boolean }} [options]
 */
export function incremental(root, { read = true } = {}) {
  const cache = openCache(root, { read })
  /** @type {Map<string, Facts>} module id → what it uses: runtime units, env names, i18n keys */
  const facts = new Map()
  const rel = moduleLabel(root)
  let compiles = 0
  let reads = 0
  /** @type {WeakMap<object, string>} compile result → its cache key */ const keys = new WeakMap()
  /** @type {Map<string, string>} module id → the digest of its facts */ const factKeys = new Map()
  /** @type {{ key: string, value: any } | null} */ let decided = null
  /** @type {Map<string, ReturnType<typeof readSource>>} this build's answers of source() */ const sources = new Map()
  /** @param {string} file @returns {{ digest: string, text: string | null, glob: boolean } | null} */
  function readSource(file) {
    const st = statSync(file, { bigint: true, throwIfNoEntry: false })
    if (!st?.isFile()) return null
    const sig = `${st.size}:${st.mtimeNs}:${st.ctimeNs}:${st.ino}`
    const k = rel(file)
    const known = cache.files.get(k)
    if (known && known[0] === sig) return { digest: known[1], text: null, glob: known[2] }
    const text = readFileSync(file, 'utf8')
    reads++
    const digest = createHash('sha256').update(text).digest('base64url')
    const glob = text.includes('import.meta.glob')
    const now = BigInt(Date.now()) * 1000000n
    if (now - st.mtimeNs > 2000000000n && now - st.ctimeNs > 2000000000n) cache.files.set(k, [sig, digest, glob])
    return { digest, text, glob }
  }
  return {
    cache,
    facts,
    /** how many modules this build compiled (the rest came from the cache) */
    get compiles() {
      return compiles
    },
    /** how many sources this build read (source(): the rest were known by their stat) */
    get reads() {
      return reads
    },
    /**
     * A compile result from the cache, or `make()`'s (stored). Results with errors are not stored.
     * (The source map is not kept: it only places runtime findings, which are cached alongside.)
     * @template T
     * @param {string} kind
     * @param {string} file
     * @param {string} code
     * @param {any} options
     * @param {() => T} make
     * @returns {T}
     */
    compile(kind, file, code, options, make) {
      const key = cache.key(kind, rel(file), options, code)
      const hit = cache.get(key)
      if (hit) return keys.set(hit, key), hit
      compiles++
      const r = /** @type {any} */ (make())
      if (!r.diagnostics?.some((/** @type {any} */ d) => d.severity === 'error')) {
        // (the program graph is kept as its JSON text: read back as a string, parsed only when a
        // build needs that file's part of the graph again)
        const program = kind === 'qx' ? r.meta?.program : r.program
        const meta = kind === 'qx' && r.meta?.program ? { ...r.meta, program: undefined } : r.meta
        const text = program ? JSON.stringify(program) : null
        // (the fresh result carries the same text: what the graph's worker is handed)
        // (and drops the object: the text is what is kept)
        if (text) Object.defineProperty(r, 'programText', { value: text }), kind === 'qx' ? (r.meta.program = undefined) : (r.program = undefined)
        const v = kind === 'qx' ? { code: r.code, css: r.css ?? null, meta: meta ?? {}, diagnostics: [], ...(text ? { program: text } : {}) } : { code: r.code, routes: r.routes, loaders: r.loaders, diagnostics: [], ...(text ? { program: text } : {}) }
        cache.set(key, v)
        keys.set(r, key)
      }
      return r
    },
    /** the cache key of a stored compile result (what identifies its code), or undefined */
    keyOf: (/** @type {any} */ result) => keys.get(result),
    /**
     * A source file: its text, or, when its stat (size, mtime, ctime, inode: what any write
     * changes) is the one recorded when it was last read, only its digest: the file is not read.
     * (Bazel's digest cache does the same.) A file changed in the last two seconds is not recorded:
     * a second write within the clock's resolution could keep its stat; it is read next time.
     * @param {string} file
     * @returns {{ digest: string, text: string | null, glob: boolean } | null} text null: unchanged,
     *   not read; glob: does it mention import.meta.glob; null: no such file
     */
    source(file) {
      // (once per build: the static-props plan and the transform ask for the same file)
      const once = sources.get(file)
      if (once !== undefined) return once
      const r = readSource(file)
      sources.set(file, r)
      return r
    },
    /**
     * What a source with this digest gave last time (`kind`, `options`: how it was read), without
     * reading it: a compile result (by its key) or a value. Undefined: not known.
     * @param {string} kind
     * @param {string} file
     * @param {string} digest
     * @param {any} options
     */
    bySource(kind, file, digest, options) {
      const v = cache.get(cache.key('source:' + kind, rel(file), options, digest))
      if (v?.compiled === undefined) return v
      const r = cache.get(v.compiled)
      if (r) keys.set(r, v.compiled)
      return r
    },
    /** remember `value` (or the compile result `compiled` stands for, by its key) for bySource */
    rememberSource(/** @type {string} */ kind, /** @type {string} */ file, /** @type {string} */ digest, /** @type {any} */ options, /** @type {any} */ value) {
      cache.set(cache.key('source:' + kind, rel(file), options, digest), value)
    },
    /**
     * The plugin that records each module's facts (it replaces units.js's scan: the same reader,
     * with its results cached). `cat` null: no core trimming, env and i18n only.
     * @param {import('../units.js').Catalogue | null} cat
     * @param {Map<string, any>} compiled
     */
    plugin(cat, compiled) {
      const inQat = (/** @type {string} */ id) => !!cat && toURLPath(id).startsWith(toURLPath(cat.dir) + '/')
      /** does `id` have facts (an app or package module, not the runtime's own files)? */
      const wanted = (/** @type {string} */ id) => {
        const file = id.split('?')[0]
        return !inQat(file) && /\.(m?[jt]sx?|qx)$/.test(file) && !id.startsWith('\0')
      }
      /** read the facts of `id`, whose code (after load and the transforms before this one) is `code` */
      // (`codeKey`: what identifies the code when the caller knows it — a compile result's key — so
      // the code need not be hashed again)
      const record = async (/** @type {string} */ id, /** @type {string} */ code, /** @type {string | undefined} */ codeKey = undefined) => {
        if (!wanted(id)) return
        const file = id.split('?')[0]
        const c = compiled.get(file)
        const lang = c ? 'js' : /\.tsx?$/.test(file) ? (file.endsWith('x') ? 'tsx' : 'ts') : file.endsWith('x') ? 'jsx' : 'js'
        const key = codeKey ? cache.key('facts-of', cat?.version ?? null, rel(file), lang, codeKey) : cache.key('facts', cat?.version ?? null, rel(file), lang, code)
        // (stored as JSON text with its digest, read when something asks: most builds ask for few)
        const hit = cache.get(key)
        /** @type {Facts | undefined} */ let f = Array.isArray(hit) ? lazyFacts(hit[1]) : undefined
        let digest = Array.isArray(hit) ? hit[0] : ''
        if (!f) {
          const names = new Set()
          // (the places are the source's: a compile from the cache brings its map when asked)
          const map = c?.map ?? (cat && c?.mapLater ? await c.mapLater() : undefined)
          const findings = cat ? scanModule(cat, code, { file: rel(file), lang, map, names }) : []
          const own = !file.includes('node_modules') && toURLPath(file).startsWith(toURLPath(root) + '/')
          f = {
            findings,
            names: [...names].sort(),
            env: own ? [...new Set([...code.matchAll(ENV)].map((m) => m[1]))].sort() : [],
            i18n: own && T_IMPORT.test(code) ? [...new Set([...code.matchAll(T_CALL)].map((m) => m[2]))].sort() : [],
          }
          const json = JSON.stringify(f)
          digest = createHash('sha256').update(json).digest('base64url')
          cache.set(key, [digest, json])
        }
        facts.set(id, f)
        factKeys.set(id, digest)
      }
      return {
        name: 'qat:facts',
        async transform(/** @type {string} */ code, /** @type {string} */ id) {
          await record(id, code)
          return null
        },
        /**
         * The same from the load hook, when nothing changes a module between the load and this
         * plugin (no other load or transform before it): one hook call per module less. `result` is
         * what the load returned (null: the file as it is on disk).
         */
        loaded(/** @type {string} */ id, /** @type {any} */ result, /** @type {string | undefined} */ codeKey = undefined) {
          if (!wanted(id)) return
          const code = result == null ? (existsSync(id.split('?')[0]) ? readFileSync(id.split('?')[0], 'utf8') : null) : typeof result === 'string' ? result : result.code
          if (typeof code === 'string') return record(id, code, codeKey)
        },
      }
    },
    /**
     * The trim these modules' findings decide (units.js's decide) and what the app imports from
     * the `qat` entry, remembered by the facts' digests: modules whose facts are the same as last
     * time (an edit seldom changes which runtime calls a module makes) decide the same, and their
     * facts need not be read. The remembered trim keeps the first three
     * findings of each unit (what core.json shows); `--analyze` asks decide itself.
     * @param {import('../units.js').Catalogue} cat
     * @returns {{ trim: ReturnType<typeof decide>, names: Set<string> }}
     */
    decision(cat) {
      const parts = [...factKeys].map(([id, k]) => rel(id) + '\0' + k).sort()
      const key = cache.key('decision', cat.version, parts.join('\n'))
      if (decided?.key === key) return decided.value
      const hit = cache.get(key)
      /** @type {{ trim: ReturnType<typeof decide>, names: Set<string> }} */ let value
      if (hit) value = { trim: { ...hit.trim, kept: new Map(hit.trim.kept) }, names: new Set(hit.names) }
      else {
        const all = this.findings()
        value = { trim: decide(cat, all.findings), names: all.names }
        cache.set(key, { trim: { ...value.trim, kept: [...value.trim.kept].map(([u, fs]) => [u, fs.slice(0, 3)]) }, names: [...value.names] })
      }
      decided = { key, value }
      return value
    },
    /** every finding of this build, and what the app imports from the `qat` entry */
    findings() {
      // (in module order, by name: the order Rolldown transforms them in varies from build to build)
      const all = [...facts].map(([id, f]) => /** @type {[string, Facts]} */ ([rel(id), f])).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, f]) => f)
      return { findings: all.flatMap((f) => f.findings), names: new Set(all.flatMap((f) => f.names)) }
    },
    /** `fn(text)`, remembered by the text (finished CSS) */
    memoCSS(/** @type {(t: string) => Promise<string>} */ fn) {
      return async (/** @type {string} */ text) => {
        const k = createHash('sha256').update(text).digest('base64url')
        const hit = cache.css.get(k)
        if (hit !== undefined) return hit
        return cache.css.set(k, await fn(text))
      }
    },
    /** coreSize(cat, trim, names), remembered by the runtime's version, the trim's flags and the names */
    memoCore(/** @type {(cat: any, trim: any, names: string[] | null) => Promise<number>} */ fn) {
      return async (/** @type {any} */ cat, /** @type {any} */ trim, /** @type {string[] | null} */ names) => {
        const k = createHash('sha256').update(JSON.stringify([cat.version, cat.dir, trim?.define ?? null, names])).digest('base64url')
        const hit = cache.core.get(k)
        if (hit !== undefined) return hit
        return cache.core.set(k, await fn(cat, trim, names))
      }
    },
    /** minified sizes by content (graph.js's sizer), kept across builds */
    sizes() {
      /** @type {Map<string, number>} */ const m = new Map()
      return {
        get: (/** @type {string} */ k) => m.get(k) ?? cache.sizes.get(k),
        set: (/** @type {string} */ k, /** @type {number} */ v) => (m.set(k, v), cache.sizes.set(k, v), m),
        has: (/** @type {string} */ k) => m.has(k) || cache.sizes.get(k) !== undefined,
      }
    },
  }
}
