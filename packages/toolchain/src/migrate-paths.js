// tsconfig `paths` in a migrated app (14 D: ng-matero's `@shared`, jhipster's `app/config`): the
// Angular CLI and webpack resolved them; Qat reads no tsconfig for that (aliases are package.json
// `imports`). migrate writes each aliased import as the relative path it names, so the converted
// files' new names and extensions apply to it as to any relative import.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

/** @typedef {{ key: string, wildcard: boolean, target: string }} Alias */

/**
 * The project's tsconfig.json `paths` (its first target each), absolute
 * @param {string} dir
 * @returns {Alias[]}
 */
export function tsAliases(dir) {
  const file = join(dir, 'tsconfig.json')
  if (!existsSync(file)) return []
  /** @type {any} */ let cfg
  try {
    cfg = JSON.parse(readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:"])\/\/[^\n]*/g, '$1').replace(/,(\s*[}\]])/g, '$1'))
  } catch {
    return []
  }
  const o = cfg.compilerOptions ?? {}
  const base = resolve(dir, o.baseUrl ?? '.')
  /** @type {Alias[]} */ const out = []
  for (const [k, v] of Object.entries(o.paths ?? {})) {
    const t = Array.isArray(v) ? v[0] : null
    if (typeof t !== 'string') continue
    const wildcard = k.endsWith('/*') && t.endsWith('/*')
    if (k.includes('*') && !wildcard) continue
    out.push({ key: wildcard ? k.slice(0, -1) : k, wildcard, target: resolve(base, wildcard ? t.slice(0, -1) : t) })
  }
  // (the longest key first: `@core/auth` before `@core/*`)
  return out.sort((a, b) => b.key.length - a.key.length)
}

/**
 * An aliased specifier as a relative one from `from` (null: not an alias)
 * @param {Alias[]} aliases @param {string} from the importing file @param {string} spec
 */
export function viaAlias(aliases, from, spec) {
  for (const a of aliases) {
    const hit = a.wildcard ? spec.startsWith(a.key) : spec === a.key
    if (!hit) continue
    const abs = a.wildcard ? join(a.target, spec.slice(a.key.length)) : a.target
    let rel = relative(dirname(from), abs).replaceAll('\\', '/')
    if (!rel.startsWith('.')) rel = './' + rel
    return rel
  }
  return null
}
