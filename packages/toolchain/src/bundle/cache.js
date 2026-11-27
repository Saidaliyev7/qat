// The incremental cache of `qatjs compress` (additions §6.2.1): node_modules/.qat/compress/.
//
// Every entry is keyed by the content it was made from and the compiler that made it, so a stale
// entry can only be unused, never wrong; the folder is safe to delete at any time (the next build
// is a clean one) and a damaged entry is a miss. What is kept:
// node:v8 serialized files, all read once per build:
//   entries-0…f.bin  the entries, spread by key over 16 files (a build writes only those it added
//             to): each module's compile result (code, CSS, route table) and its facts (runtime
//             findings for core trimming, env names, i18n keys), keyed by its source and the
//             compile options; the chunk plan; kept while this build or the one before used them
//   cache.bin the keys the last build used, and:
//   small maps keyed by content: minified module sizes, finished CSS, core sizes, gzip sizes, and
//             each source file's stat with its digest (a file whose stat is unchanged is not read)
//   trim      the last build's flags, so a build whose modules use the same runtime units needs no
//             scan pass
// `--no-cache` reads nothing (a full build) and writes a fresh cache.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { deserialize, serialize } from 'node:v8'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { browsersKey } from '../css.js'
import { VERSION } from '../version.js'

/** the shape of the entries: raised whenever what is stored changes (older caches are then unused) */
const FORMAT = 5

const sha = (/** @type {string | Buffer} */ s) => createHash('sha256').update(s).digest('base64url')

/**
 * What every key includes: the compiler (its version and its built code, so a compiler changed in
 * a workspace is a new compiler), the toolchain's reader of runtime calls, and the project's own
 * settings that change outputs (package.json, .browserslistrc, and the browsers list wherever
 * browserslist finds it).
 */
export function fingerprint(/** @type {string} */ root) {
  const parts = [VERSION, 'format ' + FORMAT]
  try {
    const req = createRequire(import.meta.url)
    const main = req.resolve('@qatjs/compiler')
    parts.push(JSON.parse(readFileSync(join(dirname(main), '..', 'package.json'), 'utf8')).version, sha(readFileSync(main)))
  } catch {
    parts.push('compiler?')
  }
  for (const f of [fileURLToPath(new URL('../units.js', import.meta.url)), fileURLToPath(new URL('./plan.js', import.meta.url)), join(root, 'package.json'), join(root, '.browserslistrc')]) parts.push(existsSync(f) ? sha(readFileSync(f)) : '-')
  // (the browsers finished CSS is for: the list wherever browserslist finds it — a folder above
  // the app, a file named `browserslist`, the environment — D351)
  parts.push(sha(browsersKey(root)))
  return sha(parts.join('\n')).slice(0, 16)
}

/** entries are spread over this many files: a build that adds a few rewrites only theirs */
const SHARDS = 16
const shardOf = (/** @type {string} */ key) => key.charCodeAt(0) % SHARDS

/**
 * @param {string} root
 * @param {{ read?: boolean }} [options] `read: false` (--no-cache): every lookup misses
 */
export function openCache(root, { read = true } = {}) {
  const dir = join(root, 'node_modules', '.qat', 'compress')
  const file = join(dir, 'cache.bin')
  const shardFile = (/** @type {number} */ n) => join(dir, `entries-${n.toString(16)}.bin`)
  const fp = fingerprint(root)
  /** @type {any} */
  let state = { fingerprint: fp, used: [], sizes: {}, css: {}, core: {}, gzip: {}, files: {}, trim: null }
  /** @type {Map<string, any>[]} each shard's entries, key → value */
  const shards = Array.from({ length: SHARDS }, () => new Map())
  if (read) {
    try {
      const s = deserialize(readFileSync(file))
      if (s?.fingerprint === fp && Array.isArray(s.used)) {
        state = { ...state, ...s }
        for (let n = 0; n < SHARDS; n++) {
          try {
            const e = deserialize(readFileSync(shardFile(n)))
            if (e?.fingerprint === fp && e.entries instanceof Map) shards[n] = e.entries
          } catch {} // (a missing or damaged shard: its entries are misses)
        }
      }
    } catch {} // (missing or damaged: a clean build)
  }
  /** the keys the last build used (with this build's: what a shard keeps when it is written) */
  const before = new Set(state.used)
  /** @type {Set<string>} */ const usedKeys = new Set()
  /** @type {Set<number>} shards with entries this build added */ const dirty = new Set()
  const used = { sizes: new Set(), css: new Set(), core: new Set(), gzip: new Set(), files: new Set() }
  let hits = 0
  let misses = 0
  let changed = !read
  // (with --no-cache, what this build itself stores is still found: its scan pass and its build share it)
  /** @type {Set<string>} */ const fresh = new Set()
  /** a small map, trimmed to what this build used */
  const table = (/** @type {'sizes' | 'css' | 'core' | 'gzip' | 'files'} */ name) => ({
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
      const v = read || fresh.has(key) ? shards[shardOf(key)].get(key) : undefined
      if (v === undefined) return (misses++, undefined)
      hits++
      usedKeys.add(key)
      return v
    },
    set(/** @type {string} */ key, /** @type {any} */ value) {
      const n = shardOf(key)
      shards[n].set(key, value)
      usedKeys.add(key)
      fresh.add(key)
      dirty.add(n)
    },
    sizes: table('sizes'),
    css: table('css'),
    core: table('core'),
    gzip: table('gzip'),
    /** a source file's stat when it was last read, and its digest (incremental.js's source()) */
    files: table('files'),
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
     * Write what changed: each shard this build added entries to, keeping the entries this build
     * or the one before used (older ones go, so it does not grow forever), and cache.bin — the
     * small maps as this build used them, the trim, the keys this build used — when any of it
     * changed. A build that changed nothing writes nothing. Each file is written aside, then
     * renamed: a build stopped halfway leaves entries that are still right (they are keyed by
     * content), only fewer.
     */
    save() {
      const same = !changed && read && usedKeys.size === before.size && [...usedKeys].every((k) => before.has(k))
      if (same && !dirty.size) return
      try {
        mkdirSync(dir, { recursive: true })
        for (const n of read ? dirty : Array.from({ length: SHARDS }, (_, i) => i)) {
          const entries = shards[n]
          for (const k of entries.keys()) if (!usedKeys.has(k) && !(read && before.has(k))) entries.delete(k)
          writeFileSync(shardFile(n) + '.tmp', serialize({ fingerprint: fp, entries }))
          renameSync(shardFile(n) + '.tmp', shardFile(n))
        }
        /** @type {any} */ const out = { fingerprint: fp, trim: state.trim, used: [...usedKeys] }
        for (const n of /** @type {const} */ (['sizes', 'css', 'core', 'gzip', 'files'])) out[n] = Object.fromEntries([...used[n]].map((k) => [k, state[n][k]]))
        writeFileSync(file + '.tmp', serialize(out))
        renameSync(file + '.tmp', file)
      } catch {}
    },
    /** remove everything (tests) */
    clear: () => rmSync(dir, { recursive: true, force: true }),
  }
}
