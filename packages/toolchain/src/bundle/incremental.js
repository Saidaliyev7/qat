// What `qat compress` reuses from its last build (cache.js holds it): compiled modules, the
// runtime findings of each module (core trimming), minified sizes, finished CSS and core sizes.
// A build re-compiles only the modules whose source changed; when the last build's trim still
// holds for this one's modules, the scan pass is skipped (compress checks it after the build).
import { createHash } from 'node:crypto'
import { toURLPath } from '../paths.js'
import { scanModule } from '../units.js'
import { openCache } from './cache.js'
import { moduleLabel } from './graph.js'

/** literal keys of `t('…')` where `t` is imported (i18n, when an app has it) */
const T_IMPORT = /\bimport\s*\{[^}]*\bt\b[^}]*\}\s*from\s*['"]/
const T_CALL = /(?<![\w$.])t\(\s*(['"`])([^'"`\\$\n]+)\1/g
const ENV = /\bimport\.meta\.env\.([A-Za-z_$][\w$]*)/g

/**
 * @typedef {{ findings: import('../units.js').Finding[], names: string[], env: string[], i18n: string[] }} Facts
 */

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
  return {
    cache,
    facts,
    /** how many modules this build compiled (the rest came from the cache) */
    get compiles() {
      return compiles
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
      if (hit) return hit
      compiles++
      const r = /** @type {any} */ (make())
      if (!r.diagnostics?.some((/** @type {any} */ d) => d.severity === 'error')) cache.set(key, kind === 'qx' ? { code: r.code, css: r.css ?? null, meta: r.meta ?? {}, diagnostics: [] } : { code: r.code, routes: r.routes, loaders: r.loaders, diagnostics: [] })
      return r
    },
    /**
     * The plugin that records each module's facts (it replaces units.js's scan: the same reader,
     * with its results cached). `cat` null: no core trimming, env and i18n only.
     * @param {import('../units.js').Catalogue | null} cat
     * @param {Map<string, any>} compiled
     */
    plugin(cat, compiled) {
      const inQat = (/** @type {string} */ id) => !!cat && toURLPath(id).startsWith(toURLPath(cat.dir) + '/')
      return {
        name: 'qat:facts',
        transform(/** @type {string} */ code, /** @type {string} */ id) {
          const file = id.split('?')[0]
          if (inQat(file) || !/\.(m?[jt]sx?|qx)$/.test(file) || id.startsWith('\0')) return null
          const c = compiled.get(file)
          const lang = c ? 'js' : /\.tsx?$/.test(file) ? (file.endsWith('x') ? 'tsx' : 'ts') : file.endsWith('x') ? 'jsx' : 'js'
          const key = cache.key('facts', cat?.version ?? null, rel(file), lang, code)
          /** @type {Facts | undefined} */ let f = cache.get(key)
          if (!f) {
            const names = new Set()
            const findings = cat ? scanModule(cat, code, { file: rel(file), lang, map: c?.map, names }) : []
            const own = !file.includes('node_modules') && toURLPath(file).startsWith(toURLPath(root) + '/')
            f = {
              findings,
              names: [...names].sort(),
              env: own ? [...new Set([...code.matchAll(ENV)].map((m) => m[1]))].sort() : [],
              i18n: own && T_IMPORT.test(code) ? [...new Set([...code.matchAll(T_CALL)].map((m) => m[2]))].sort() : [],
            }
            cache.set(key, f)
          }
          facts.set(id, f)
          return null
        },
      }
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
