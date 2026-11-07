// tsconfig `paths` in a migrated app (14 D: ng-matero's `@shared`, jhipster's `app/config`): the
// Angular CLI and webpack resolved them; Qat reads no tsconfig for that (aliases are package.json
// `imports`). migrate writes each aliased import as the relative path it names, so the converted
// files' new names and extensions apply to it as to any relative import.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

/** @typedef {{ key: string, wildcard: boolean, target: string, base?: boolean }} Alias */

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
    // (a trailing `*`: `@theme/*`, and jhipster's catch-all `*`)
    const wildcard = k.endsWith('*') && t.endsWith('*')
    if (k.includes('*') && !wildcard) continue
    out.push({ key: wildcard ? k.slice(0, -1) : k, wildcard, target: wildcard ? resolve(base, t.slice(0, -1)) + (t.slice(0, -1).endsWith('/') ? '/' : '') : resolve(base, t) })
  }
  // (the longest key first: `@core/auth` before `@core/*`)
  out.sort((a, b) => b.key.length - a.key.length)
  // (and `baseUrl`, last: a bare specifier that names a file under it — jhipster's
  // `app/shared/jhipster/headers` from src/main/webapp — and no package)
  if (o.baseUrl) out.push({ key: '', wildcard: true, target: base, base: true })
  return out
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
    // (a pattern, or baseUrl, maps only what is there: TypeScript then looks in node_modules)
    if ((a.wildcard || a.base) && !['', '.ts', '.tsx', '.js', '.jsx', '.json', '/index.ts', '/index.js'].some((e) => existsSync(abs + e) && (e !== '' || !statSync(abs).isDirectory()))) continue
    let rel = relative(dirname(from), abs).replaceAll('\\', '/')
    if (!rel.startsWith('.')) rel = './' + rel
    return rel
  }
  return null
}
