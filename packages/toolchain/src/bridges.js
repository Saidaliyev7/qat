// Which import sources of a file are another framework's (Phase 10 B1): what the compiler's
// `bridges` option needs to wrap a component of Vue, Angular or React used as a JSX tag. A package
// is a framework's when its package.json names the framework as a peer or a dependency; a local
// file is Angular's when it declares an Angular component (`@Component` from '@angular/core'),
// Vue's when it is a `.vue` file. The framework's own packages and Qat's are never wrapped.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

/** @typedef {'vue' | 'angular' | 'react' | 'react17'} Framework */

/** Vue's bundler build reads these compile-time flags (its options API kept: libraries use it) */
export const VUE_FLAGS = { __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' }
/** what the Angular CLI defines in a production build (its dev-mode checks and messages removed) */
export const ANGULAR_DEFS = { ngDevMode: 'false', ngI18nClosureMode: 'false' }

const OWN = /^(qat|@qatjs\/|vue$|@vue\/|@angular\/|react$|react-dom|rxjs|tslib)/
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
    if (fw) out[spec] = fw === 'react' && reactDomMajor(file) < 18 ? 'react17' : fw
  }
  return out
}

/** the major version of the react-dom a file resolves (18 when none is found: react-dom/client) */
/** @type {Map<string, number>} */ const majors = new Map()
function reactDomMajor(/** @type {string} */ from) {
  try {
    const file = createRequire(from).resolve('react-dom/package.json')
    if (!majors.has(file)) majors.set(file, Number(JSON.parse(readFileSync(file, 'utf8')).version.split('.')[0]))
    return /** @type {number} */ (majors.get(file))
  } catch {
    return 18
  }
}

const NAME = { vue: 'Vue', angular: 'Angular', react: 'React', react17: 'React' }
/** each framework's runtime packages: a chunk of only these is the framework's, not the app's */
const RUNTIME = { Vue: /^(vue|@vue\/.+)$/, Angular: /^(@angular\/(core|common|compiler|platform-browser|forms|animations)|rxjs|tslib)$/, React: /^(react|react-dom|scheduler)$/ }

/**
 * What the bridges cost a build (Phase 10 B1): per framework, its runtime (the gzip of the chunks
 * that hold only its packages), the components that bring it, and the routes that load it; and the
 * routes whose only interactive content is bridged (QX-BRIDGE-ONLY).
 * @param {{ compiled: Map<string, any>, chunks: { file: string, gzip: number, packages: string[] }[], routes: { path: string, files: string[] }[], pages: { path: string, file: string }[], rel: (file: string) => string }} o
 */
export function bridgeReport(o) {
  /** @type {Map<string, { framework: string, runtime: number, components: string[], routes: string[], only: string[] }>} */ const out = new Map()
  /** @type {Map<string, Set<string>>} */ const byFile = new Map()
  // (from what a compile keeps, a cached one too: its imports and the tags it uses)
  for (const [file, r] of o.compiled) {
    const tags = new Set((r.meta?.usages ?? []).map((/** @type {any} */ u) => u.name))
    for (const im of r.meta?.imports ?? []) {
      const f = im.source.startsWith('.') ? fileFramework(file, im.source) : packageFramework(file, im.source)
      if (!f) continue
      const fw = NAME[f]
      for (const sp of im.specifiers)
        if (tags.has(sp.local)) {
          const e = out.get(fw) ?? { framework: fw, runtime: 0, components: [], routes: [], only: [] }
          e.components.push(`${o.rel(file)}#${sp.local}`)
          out.set(fw, e)
          byFile.set(file, new Set([...(byFile.get(file) ?? []), fw]))
        }
    }
  }
  for (const e of out.values()) {
    const own = o.chunks.filter((c) => c.packages.length && c.packages.every((p) => RUNTIME[/** @type {keyof typeof RUNTIME} */ (e.framework)]?.test(p)))
    e.runtime = own.reduce((n, c) => n + c.gzip, 0)
    const files = new Set(own.map((c) => c.file))
    e.routes = o.routes.filter((r) => r.files.some((f) => files.has(f))).map((r) => r.path)
  }
  // a route page with a bridged component and no handler of its own: its interactivity is the bridge's
  for (const p of o.pages) {
    const fws = byFile.get(p.file)
    // (its own handlers, as the output attaches them: `on(el, 'click', …)`; a cached compile keeps its code)
    const handlers = /\bon\(\s*[\w$]+,\s*['"]/.test(o.compiled.get(p.file)?.code ?? '')
    if (fws && !handlers) for (const fw of fws) out.get(fw)?.only.push(p.path)
  }
  return [...out.values()]
}
