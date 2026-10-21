// The incremental cache of `qat compress` (additions §6.2.1): node_modules/.qat/compress/.
//
// Every entry is keyed by the content it was made from and the compiler that made it, so a stale
// entry can only be unused, never wrong; the folder is safe to delete at any time (the next build
// is a clean one) and a damaged entry is a miss. What is kept:
// one file, cache.bin (node:v8 serialized; one read per build):
//   entries   each module's compile result (code, CSS, route table) and its facts (runtime
//             findings for core trimming, env names, i18n keys), keyed by its source and the
//             compile options; kept while this build or the one before used them
//   small maps keyed by content: minified module sizes, finished CSS, core sizes, gzip sizes
//   trim      the last build's flags, so a build whose modules use the same runtime units needs no
//             scan pass
// `--no-cache` reads nothing (a full build) and writes a fresh cache.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { deserialize, serialize } from 'node:v8'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION } from '../version.js'

/** the shape of the entries: raised whenever what is stored changes (older caches are then unused) */
const FORMAT = 2

const sha = (/** @type {string | Buffer} */ s) => createHash('sha256').update(s).digest('base64url')

/**
 * What every key includes: the compiler (its version and its built code, so a compiler changed in
 * a workspace is a new compiler), the toolchain's reader of runtime calls, and the project's own
 * settings that change outputs (package.json, .browserslistrc).
 */
export function fingerprint(/** @type {string} */ root) {
  const parts = [VERSION, 'format ' + FORMAT]
  try {
    const req = createRequire(import.meta.url)
    const main = req.resolve('@qat/compiler')
    parts.push(JSON.parse(readFileSync(join(dirname(main), '..', 'package.json'), 'utf8')).version, sha(readFileSync(main)))
  } catch {
    parts.push('compiler?')
  }
  for (const f of [fileURLToPath(new URL('../units.js', import.meta.url)), fileURLToPath(new URL('./plan.js', import.meta.url)), join(root, 'package.json'), join(root, '.browserslistrc')]) parts.push(existsSync(f) ? sha(readFileSync(f)) : '-')
  return sha(parts.join('\n')).slice(0, 16)
}

/**
 * @param {string} root
 * @param {{ read?: boolean }} [options] `read: false` (--no-cache): every lookup misses
 */
export function openCache(root, { read = true } = {}) {
  const dir = join(root, 'node_modules', '.qat', 'compress')
  const file = join(dir, 'cache.bin')
  const fp = fingerprint(root)
  /** @type {any} */
  let state = { fingerprint: fp, gen: 0, entries: new Map(), sizes: {}, css: {}, core: {}, gzip: {}, trim: null }
  if (read) {
    try {
      const s = deserialize(readFileSync(file))
      if (s?.fingerprint === fp && s.entries instanceof Map) state = { ...state, ...s }
    } catch {} // (missing or damaged: a clean build)
  }
  const gen = state.gen + 1
  /** @type {Map<string, [number, any]>} key → [the build that last used it, value] */
  const entries = state.entries
  const used = { sizes: new Set(), css: new Set(), core: new Set(), gzip: new Set() }
  let hits = 0
  let misses = 0
  let changed = !read
  // (with --no-cache, what this build itself stores is still found: its scan pass and its build share it)
  /** @type {Set<string>} */ const fresh = new Set()
  /** a small map, trimmed to what this build used */
  const table = (/** @type {'sizes' | 'css' | 'core' | 'gzip'} */ name) => ({
    get: (/** @type {string} */ k) => ((read || fresh.has(name + k)) && k in state[name] ? (used[name].add(k), state[name][k]) : undefined),
    set: (/** @type {string} */ k, /** @type {any} */ v) => (used[name].add(k), fresh.add(name + k), (changed = true), (state[name][k] = v)),
  })
  return {
    dir,
    fingerprint: fp,
    /** the key of a value made from `parts` */
    key: (/** @type {any[]} */ ...parts) => sha(fp + '\0' + parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join('\0')),
    /** a stored value, or undefined */
    get(/** @type {string} */ key) {
      const e = read || fresh.has(key) ? entries.get(key) : undefined
      if (!e) return (misses++, undefined)
      hits++
      if (e[0] !== gen) (e[0] = gen), (changed = true)
      return e[1]
    },
    set(/** @type {string} */ key, /** @type {any} */ value) {
      entries.set(key, [gen, value])
      fresh.add(key)
      changed = true
    },
    sizes: table('sizes'),
    css: table('css'),
    core: table('core'),
    gzip: table('gzip'),
    /** the last build's trim decision (the flags it built with), or null */
    get trim() {
      return read ? state.trim : null
    },
    set trim(/** @type {any} */ t) {
      if (JSON.stringify(t) !== JSON.stringify(state.trim)) changed = true
      state.trim = t
    },
    stats: () => ({ hits, misses }),
    /**
     * Write the cache: entries this build or the one before used (older ones go, so it does not
     * grow forever), and the small maps as this build used them. Written aside, then renamed: a
     * build stopped halfway leaves the previous cache.
     */
    save() {
      if (!changed && read) return
      try {
        mkdirSync(dir, { recursive: true })
        for (const [k, e] of entries) if (e[0] < gen - 1) entries.delete(k)
        /** @type {any} */ const out = { fingerprint: fp, gen, trim: state.trim, entries }
        for (const n of /** @type {const} */ (['sizes', 'css', 'core', 'gzip'])) out[n] = Object.fromEntries([...used[n]].map((k) => [k, state[n][k]]))
        writeFileSync(file + '.tmp', serialize(out))
        renameSync(file + '.tmp', file)
      } catch {}
    },
    /** remove everything (tests) */
    clear: () => rmSync(dir, { recursive: true, force: true }),
  }
}
