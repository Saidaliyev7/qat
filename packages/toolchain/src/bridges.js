// Which import sources of a file are another framework's (Phase 10 B1): what the compiler's
// `bridges` option needs to wrap a component of Vue, Angular or React used as a JSX tag. A package
// is a framework's when its package.json names the framework as a peer or a dependency; a local
// file is Angular's when it declares an Angular component (`@Component` from '@angular/core'),
// Vue's when it is a `.vue` file. The framework's own packages and Qat's are never wrapped.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

/** @typedef {'vue' | 'angular' | 'react'} Framework */

/** Vue's bundler build reads these compile-time flags (its options API kept: libraries use it) */
export const VUE_FLAGS = { __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' }
/** what the Angular CLI defines in a production build (its dev-mode checks and messages removed) */
export const ANGULAR_DEFS = { ngDevMode: 'false', ngI18nClosureMode: 'false' }

const OWN = /^(qat|@qat\/|vue$|@vue\/|@angular\/|react$|react-dom|rxjs|tslib)/
/** @type {Map<string, Framework | null>} */ const packages = new Map()

/** a package's framework, from its package.json (cached by the package's directory) */
function packageFramework(/** @type {string} */ from, /** @type {string} */ spec) {
  const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]
  if (OWN.test(name)) return null
  /** @type {string} */ let file
  try {
    file = createRequire(from).resolve(`${name}/package.json`)
  } catch {
    // (a package that does not export its package.json: found from its entry)
    try {
      let d = dirname(createRequire(from).resolve(name))
      while (!existsSync(join(d, 'package.json')) && dirname(d) !== d) d = dirname(d)
      file = join(d, 'package.json')
    } catch {
      return null
    }
  }
  if (packages.has(file)) return packages.get(file) ?? null
  const p = JSON.parse(readFileSync(file, 'utf8'))
  const deps = { ...p.dependencies, ...p.peerDependencies }
  /** @type {Framework | null} */ const fw = deps['@angular/core'] ? 'angular' : deps.vue ? 'vue' : deps.react ? 'react' : null
  packages.set(file, fw)
  return fw
}

const EXT = ['', '.ts', '.js', '.mjs', '/index.ts', '/index.js']
/** a local file's framework: an Angular component, a Vue SFC */
function fileFramework(/** @type {string} */ from, /** @type {string} */ spec) {
  if (spec.endsWith('.vue')) return 'vue'
  const base = resolve(dirname(from), spec)
  for (const x of EXT) {
    const f = base + x
    if (existsSync(f) && statSync(f).isFile()) {
      const text = readFileSync(f, 'utf8')
      return /from\s+['"]@angular\/core['"]/.test(text) && /@Component\s*\(/.test(text) ? 'angular' : null
    }
  }
  return null
}

/**
 * The file's import sources that are a framework's: source → framework (empty when none)
 * @param {string} file the importing file (absolute)
 * @param {string} code its source
 * @returns {Record<string, Framework>}
 */
export function bridgesOf(file, code) {
  /** @type {Record<string, Framework>} */ const out = {}
  for (const m of code.matchAll(/^\s*import\s+(?!type\b)[^'";]*?from\s+['"]([^'"]+)['"]/gm)) {
    const spec = m[1]
    if (spec in out) continue
    const fw = spec.startsWith('.') ? fileFramework(file, spec) : packageFramework(file, spec)
    if (fw) out[spec] = fw
  }
  return out
}
