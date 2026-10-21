// The incremental cache of `qat compress` (additions §6.2.1): node_modules/.qat/compress/.
//
// Every entry is keyed by the content it was made from and the compiler that made it, so a stale
// entry can only be unused, never wrong; the folder is safe to delete at any time (the next build
// is a clean one) and a damaged entry is a miss. What is kept:
//   t/xx/<key>.json   a module's compile result (code, CSS, source map, route table) or its runtime
//                     findings (core trimming), keyed by its source and the compile options
//   state.json        small values keyed by content: minified module sizes, finished CSS, core
//                     sizes, gzip sizes; and the last build's trim (flags), so a build whose
//                     modules use the same runtime units needs no scan pass
// `--no-cache` reads nothing (a full build) and writes a fresh cache.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VERSION } from '../version.js'

const sha = (/** @type {string | Buffer} */ s) => createHash('sha256').update(s).digest('base64url')

/**
 * What every key includes: the compiler (its version and its built code, so a compiler changed in
 * a workspace is a new compiler), the toolchain's reader of runtime calls, and the project's own
 * settings that change outputs (package.json, .browserslistrc).
 */
export function fingerprint(/** @type {string} */ root) {
  const parts = [VERSION]
  try {
    const req = createRequire(import.meta.url)
    const main = req.resolve('@qat/compiler')
    parts.push(JSON.parse(readFileSync(join(dirname(main), '..', 'package.json'), 'utf8')).version, sha(readFileSync(main)))
  } catch {
    parts.push('compiler?')
  }
  for (const f of [fileURLToPath(new URL('../units.js', import.meta.url)), join(root, 'package.json'), join(root, '.browserslistrc')]) parts.push(existsSync(f) ? sha(readFileSync(f)) : '-')
  return sha(parts.join('\n')).slice(0, 16)
}

/**
 * @param {string} root
 * @param {{ read?: boolean }} [options] `read: false` (--no-cache): every lookup misses
 */
export function openCache(root, { read = true } = {}) {
  const dir = join(root, 'node_modules', '.qat', 'compress')
  const fp = fingerprint(root)
  /** @type {any} */
  let state = { fingerprint: fp, sizes: {}, css: {}, core: {}, gzip: {}, trim: null }
  if (read) {
    try {
      const s = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'))
      if (s.fingerprint === fp) state = { ...state, ...s }
    } catch {}
  }
  const used = { sizes: new Set(), css: new Set(), core: new Set(), gzip: new Set() }
  /** @type {Set<string>} entries this build read or wrote (with the last build's, what a sweep keeps) */
  const live = new Set()
  let hits = 0
  let misses = 0
  const entry = (/** @type {string} */ key) => join(dir, 't', key.slice(0, 2), key + '.json')
  /** a small map kept in state.json, trimmed to what this build used */
  const table = (/** @type {'sizes' | 'css' | 'core' | 'gzip'} */ name) => ({
    get: (/** @type {string} */ k) => (read && k in state[name] ? (used[name].add(k), state[name][k]) : undefined),
    set: (/** @type {string} */ k, /** @type {any} */ v) => (used[name].add(k), (state[name][k] = v)),
  })
  return {
    dir,
    fingerprint: fp,
    /** the key of a value made from `parts` */
    key: (/** @type {any[]} */ ...parts) => sha(fp + '\0' + parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join('\0')),
    /** a stored value, or undefined */
    get(/** @type {string} */ key) {
      if (!read) return (misses++, undefined)
      try {
        const v = JSON.parse(readFileSync(entry(key), 'utf8'))
        hits++
        live.add(key)
        return v
      } catch {
        misses++
        return undefined
      }
    },
    set(/** @type {string} */ key, /** @type {any} */ value) {
      try {
        const f = entry(key)
        mkdirSync(dirname(f), { recursive: true })
        // (written aside, then renamed: a build stopped halfway leaves no half entry)
        writeFileSync(f + '.tmp', JSON.stringify(value))
        renameSync(f + '.tmp', f)
        live.add(key)
      } catch {}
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
      state.trim = t
    },
    stats: () => ({ hits, misses }),
    /** write state.json (only what this build used, so it does not grow forever) */
    save() {
      try {
        mkdirSync(dir, { recursive: true })
        /** @type {any} */ const out = { fingerprint: fp, trim: state.trim, live: [...live].sort() }
        for (const n of /** @type {const} */ (['sizes', 'css', 'core', 'gzip'])) out[n] = Object.fromEntries([...used[n]].sort().map((k) => [k, state[n][k]]))
        writeFileSync(join(dir, 'state.json.tmp'), JSON.stringify(out))
        renameSync(join(dir, 'state.json.tmp'), join(dir, 'state.json'))
        // entries neither this build nor the last one used are removed
        const keep = new Set([...live, ...(Array.isArray(state.live) ? state.live : [])])
        const t = join(dir, 't')
        if (existsSync(t)) for (const d of readdirSync(t)) for (const f of readdirSync(join(t, d))) if (!keep.has(f.replace(/\.json$/, ''))) unlinkSync(join(t, d, f))
      } catch {}
    },
    /** remove everything (tests) */
    clear: () => rmSync(dir, { recursive: true, force: true }),
  }
}
