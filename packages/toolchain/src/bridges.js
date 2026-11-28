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
/** does this text declare an Angular component? */
export const isAngular = (/** @type {string} */ text) => /from\s+['"]@angular\/core['"]/.test(text) && /@Component\s*\(/.test(text)
/**
 * a local file's framework: an Angular component, a Vue SFC. `angular`: how a file is asked (the
 * build's: by its digest, not read when it has not changed)
 */
function fileFramework(/** @type {string} */ from, /** @type {string} */ spec, angular = (/** @type {string} */ f) => isAngular(readFileSync(f, 'utf8'))) {
  if (spec.endsWith('.vue')) return 'vue'
  const base = resolve(dirname(from), spec)
  for (const x of EXT) {
    const f = base + x
    if (existsSync(f) && statSync(f).isFile()) return angular(f) ? 'angular' : null
  }
  return null
}

/**
 * The file's import sources that are a framework's: source → framework (empty when none)
 * @param {string} file the importing file (absolute)
 * @param {string} code its source
 * @returns {Record<string, Framework>}
 */
export const bridgesOf = (/** @type {string} */ file, /** @type {string} */ code) => bridgesOfSpecs(file, importSpecs(code))

/** the sources a module imports values from, in order, each once */
export const importSpecs = (/** @type {string} */ code) => [...new Set([...code.matchAll(/^\s*import\s+(?!type\b)[^'";]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]))]

/**
 * `bridgesOf` from the import sources alone (what the build keeps by a file's digest, so an
 * unchanged file is not read to know them).
 * @param {string} file @param {string[]} specs @param {(f: string) => boolean} [angular]
 * @returns {Record<string, Framework>}
 */
export function bridgesOfSpecs(file, specs, angular) {
  /** @type {Record<string, Framework>} */ const out = {}
  for (const spec of specs) {
    const fw = spec.startsWith('.') ? fileFramework(file, spec, angular) : packageFramework(file, spec)
    if (fw) out[spec] = fw === 'react' && reactDomMajor(file) < 18 ? 'react17' : fw
  }
  return out
}

/**
 * A component's bridges as a build knows them (D357): its import sources by its digest, each local
 * one's framework by that file's digest — neither file read when it has not changed. They are part
 * of what the component compiles to, so of its cache key: a `.ts` that became an Angular component
 * while its importer stayed as it was gave the importer's old compile.
 * @param {{ source(f: string): { digest: string, text: string | null } | null, bySource(kind: string, file: string, digest: string, options: any): any, rememberSource(kind: string, file: string, digest: string, options: any, value: any): void }} inc
 * @param {string} file @param {{ digest: string, text: string | null }} src
 * @returns {Record<string, Framework>}
 */
export function bridgesFor(inc, file, src) {
  const known = (/** @type {string} */ kind, /** @type {string} */ f, /** @type {{ digest: string, text: string | null }} */ s, /** @type {(text: string) => any} */ read) => {
    let v = s.text === null ? inc.bySource(kind, f, s.digest, {}) : undefined
    if (v === undefined) inc.rememberSource(kind, f, s.digest, {}, (v = read(s.text ?? readFileSync(f, 'utf8'))))
    return v
  }
  return bridgesOfSpecs(file, known('qx-imports', file, src, importSpecs), (f) => {
    const s = inc.source(f)
    return !!s && known('angular', f, s, isAngular) === true
  })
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
