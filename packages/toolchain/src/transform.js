// Per-file transforms for `qatjs dev` (main spec §9): `.qx`/`.tsx`/`.jsx` through @qatjs/compiler,
// `routes.js` through compileRoutes, `.ts` through esbuild (types stripped), CSS and assets imported
// from JS as small modules. Results are cached by file, mtime and size.
import { loadPolicy } from './policy.js'
import { i18nKeys } from './i18n.js'
import { intlImports, intlLocales } from './intl.js'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFile, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { relativeURL, servedPath } from './paths.js'
import { bridgesOf } from './bridges.js'
import { angularJit, isAngularComponent } from './angular.js'
import { parseSync } from 'oxc-parser'

/** the catalogs' keys (locales/*.json), for QX-I18N-MISSING-KEY and QX-I18N-BARE-TEXT; undefined without locales/ */
const localeCache = new Map()
function localeKeys(/** @type {string} */ root) {
  const dir = join(root, 'locales')
  const at = existsSync(dir) ? readdirSync(dir).map((f) => f + statSync(join(dir, f)).mtimeMs).join() : ''
  const hit = localeCache.get(root)
  if (hit && hit.at === at) return hit.keys
  const keys = at ? i18nKeys(root) : undefined
  localeCache.set(root, { at, keys })
  return keys
}
/** the permissions of the app's policy.json (or `qatjs api`'s scopes), for QX-POLICY-UNKNOWN; undefined without one */
const policyCache = new Map()
function policyNames(/** @type {string} */ root) {
  const file = join(root, 'policy.json')
  const at = existsSync(file) ? statSync(file).mtimeMs : 0
  const hit = policyCache.get(root)
  if (hit && hit.at === at) return hit.names
  const names = loadPolicy(root)?.names
  policyCache.set(root, { at, names })
  return names
}

/** import specifiers that are neither relative, absolute nor URLs */
const BARE = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])((?![./]|[a-z]+:)[^'"\n]+)\2/g

export class TransformError extends Error {
  constructor(/** @type {string} */ file, /** @type {any} */ diagnostics) {
    super(diagnostics.map((/** @type {any} */ d) => `${file}:${d.line}:${d.col} ${d.code} ${d.message}`).join('\n'))
    this.file = file
    this.diagnostics = diagnostics
  }
}

/** a component kept as React by `qatjs migrate --keep-unconverted` (D122): compiled with React's JSX, not Qat's */
export const REACT_ISLAND = /\.react\.(tsx|jsx)$/
export async function reactJSX(/** @type {string} */ code, /** @type {string} */ file, /** @type {boolean} */ dev) {
  const { transform } = await import('esbuild')
  const r = await transform(code, { loader: file.endsWith('x') && /\.tsx$/.test(file) ? 'tsx' : 'jsx', jsx: 'automatic', jsxImportSource: 'react', jsxDev: dev, format: 'esm', sourcefile: file, sourcemap: dev ? 'inline' : false })
  return r.code
}

const JS = new Set(['.js', '.mjs', '.ts', '.mts', '.qx', '.tsx', '.jsx', '.vue'])
export const isModule = (/** @type {string} */ file) => JS.has(extname(file)) || /\.qx\.(ts|js)$/.test(file)

/**
 * A relative import as a URL spells its file: `#` and `%` in a file's name are written out
 * (`%23`, `%25`). In `qatjs dev` an import is a URL — in `./icon #1.svg` the browser took `#1.svg`
 * for a fragment and asked for `./icon `, and the page did not start, while `qatjs compress`, which
 * resolves paths, built the same app (D355). (`?` stays a query's: `./a.css?inline`.)
 */
const spelled = (/** @type {string} */ code, /** @type {string} */ dir = '') =>
  code.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(['"])(\.{1,2}\/[^'"\n]*?[#%?][^'"\n]*)\2/g, (/** @type {any} */ _m, /** @type {string} */ pre, /** @type {string} */ q, /** @type {string} */ spec) => {
    // (a `?` is the file's own when a file of that whole name is there — `./necə?.js` — and a
    // query's otherwise: it was always a query's, and the file was not found, D358)
    const own = dir && spec.includes('?') && existsSync(join(dir, spec))
    return pre + q + spec.replace(own ? /[#%?]/g : /[#%]/g, (c) => (c === '#' ? '%23' : c === '%' ? '%25' : '%3F')) + q
  })

/** `import x from './a.css'` and friends: non-JS imports get `?import` (served as JS modules) */
export function rewriteImports(/** @type {string} */ code, /** @type {string} */ dir = '') {
  return spelled(code, dir).replace(/(\bimport\s*(?:[\w$*{}\s,]+?\s*from\s*)?|\bimport\s*\(\s*)(['"])([^'"\n]+?\.(?:css|scss|sass|svg|png|jpe?g|gif|webp|avif|woff2?|ttf|json|txt))\2/g, (/** @type {any} */ m, /** @type {any} */ pre, /** @type {any} */ q, /** @type {string} */ spec) => `${pre}${q}${spec}?import${q}`)
}

/** the `import.meta.env` a module sees (only when it reads it); with runtime variables, the page's (env.js bootstrap) */
export const envPrelude = (/** @type {string} */ code, /** @type {any} */ client, /** @type {string[]} */ runtime = []) =>
  (code.includes('import.meta.env') ? `import.meta.env = ${runtime.length ? 'globalThis.__qat_env || ' : ''}${JSON.stringify(client)};\n` : '') + code

/**
 * dev (additions §2.2): module-scope `export const x = store(…)` / `signal(…)` in a plain module keep
 * their state when the module re-executes (keyed by file and export name, B10). Both, and each
 * `store.scoped(…)` (named after the declaration around it), are told to @qatjs/devtools by graph
 * id (§6.3). `record` (a recording build): the file's graph path, and @qatjs/devtools/hot instead of
 * the dev client.
 */
export function instrument(/** @type {string} */ code, /** @type {string} */ record = '', /** @type {string} */ hotFrom = '@qatjs/devtools/hot') {
  const ref = record ? JSON.stringify(record) : 'import.meta.url'
  const carried = awaits(code)
  let n = carried.n
  let out = carried.code.replace(/\bexport\s+const\s+([\w$]+)\s*=\s*(store|signal)\s*\(/g, (/** @type {any} */ m, /** @type {any} */ name, /** @type {any} */ fn) => (n++, `export const ${name} = __qat_hot.${fn}(${ref}, ${JSON.stringify(name)}, ${fn}, `))
  out = out.replace(/\bstore\.scoped\s*\(/g, (/** @type {string} */ m, /** @type {number} */ at, /** @type {string} */ text) => {
    /** @type {string | null} */ let name = null
    for (const d of text.slice(0, at).matchAll(/\b(?:const|let|var|function)\s+([\w$]+)/g)) name = d[1]
    return name ? (n++, `__qat_hot.scoped(${ref}, ${JSON.stringify(name)}, store.scoped, `) : m
  })
  // on the first line, so line numbers do not move
  return n ? `import { hot as __qat_hot } from '${record ? hotFrom : '/@qatjs/hmr.js'}';${carried.loops ? PAIR : ''}` + out : code
}

/** (a `for await` loop's source, each value with the event the loop started under) */
const PAIR = 'const __qat_pair = async function* (s, k = __qat_hot.k()) { for await (const v of s) yield [v, k] };'

/**
 * D210 in plain modules (9c B1): a store's async action carries the event that called it across each
 * `await` — `await x` is `__qat_hot.w(__qat_hot.k(), await x)`, as the compiler writes it in a
 * component — and a `for await (const v of s)` loop gets its event back at each iteration
 * (`for await (const [v, __qat_k] of __qat_pair(s)) { __qat_hot.w(__qat_k); … }`). Dev, `--report`
 * and repro builds only: a plain `qatjs compress` never calls this.
 * @param {string} code
 * @returns {{ code: string, n: number, loops: number }}
 */
export function awaits(code) {
  if (!/\bawait\b/.test(code)) return { code, n: 0, loops: 0 }
  /** @type {any} */ let program
  try {
    program = parseSync('module.ts', code, { lang: 'ts', sourceType: 'module' }).program
  } catch {
    return { code, n: 0, loops: 0 }
  }
  /** @type {{ at: number, text: string, end: boolean, seq: number }[]} */ const edits = []
  let seq = 0
  let loops = 0
  const put = (/** @type {number} */ at, /** @type {string} */ text, end = false) => edits.push({ at, text, end, seq: seq++ })
  const walk = (/** @type {any} */ node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    if (node.type === 'AwaitExpression') put(node.start, '__qat_hot.w(__qat_hot.k(), '), put(node.end, ')', true)
    if (node.type === 'ForOfStatement' && node.await && node.left.type === 'VariableDeclaration' && node.left.declarations.length === 1) {
      const id = node.left.declarations[0].id
      loops++
      put(id.start, '['), put(id.end, ', __qat_k]', true)
      put(node.right.start, '__qat_pair('), put(node.right.end, ')', true)
      if (node.body.type === 'BlockStatement') put(node.body.start + 1, ' __qat_hot.w(__qat_k);')
      else put(node.body.start, '{ __qat_hot.w(__qat_k); '), put(node.body.end, ' }', true)
    }
    for (const k in node) if (k !== 'parent' && node[k] && typeof node[k] === 'object') walk(node[k])
  }
  walk(program)
  if (!edits.length) return { code, n: 0, loops: 0 }
  // (from the end; at one offset, the text that must end up first is put last: an outer start
  // before an inner one, an inner end before an outer one, an end before a start)
  edits.sort((a, b) => b.at - a.at || (a.end === b.end ? (a.end ? a.seq - b.seq : b.seq - a.seq) : a.end ? 1 : -1))
  let out = code
  for (const e of edits) out = out.slice(0, e.at) + e.text + out.slice(e.at)
  return { code: out, n: edits.length, loops }
}

/**
 * Compiled components survive a restart of `qatjs dev` (D119): node_modules/.qat/transform/<key>.json,
 * the key a hash of the compiler build, the options and the source. A component that reads another
 * file while compiling (a `.tsx` stylesheet imported `with { scope: 'component' }`) is not cached.
 * @param {string} root
 */
export function diskCache(root) {
  const dir = join(root, 'node_modules/.qat/transform')
  let stamp = ''
  try {
    const f = fileURLToPath(import.meta.resolve('@qatjs/compiler'))
    const st = statSync(f)
    stamp = `${f}:${st.size}:${st.mtimeMs}`
  } catch {}
  try {
    // (a bound, not an eviction policy: past it the cache starts over)
    if (readdirSync(dir).length > 20_000) rmSync(dir, { recursive: true, force: true })
  } catch {}
  let made = false
  const key = (/** @type {string} */ code, /** @type {any} */ options) => createHash('sha1').update(stamp).update('\0').update(JSON.stringify(options)).update('\0').update(code).digest('hex')
  return {
    get(/** @type {string} */ code, /** @type {any} */ options) {
      if (!stamp || /\bscope\s*:\s*['"]component['"]/.test(code)) return null
      try {
        return JSON.parse(readFileSync(join(dir, key(code, options) + '.json'), 'utf8'))
      } catch {
        return null
      }
    },
    set(/** @type {string} */ code, /** @type {any} */ options, /** @type {any} */ result) {
      if (!stamp || /\bscope\s*:\s*['"]component['"]/.test(code)) return
      if (!made) mkdirSync(dir, { recursive: true }), (made = true)
      writeFile(join(dir, key(code, options) + '.json'), JSON.stringify(result), () => {})
    },
    clear: () => rmSync(dir, { recursive: true, force: true }),
  }
}

export function createTransformer(/** @type {any} */ { root, env, hmr = false, lint, plugins = null, pool = null, disk = null }) {
  const cache = new Map()
  /** compiles in progress: a module the browser asks for twice (a preload, then the import) compiles once */
  const inflight = new Map()
  const self = {
    env,
    /** a module with import.meta.glob was transformed (dev rewrites glob.d.ts) */
    onGlobs: /** @type {((file: string) => void) | null} */ (null),
    /** a module was transformed: its program graph (the compile's; null: none), for .qat/graph.json */
    onProgram: /** @type {((file: string, graph: any) => void) | null} */ (null),
    /** the app uses secrets (13.1): compiled with `secrets`, set by qatjs dev at its start */
    secrets: false,
  }
  let compiler
  const load = async () => (compiler ??= await import('@qatjs/compiler'))
  /** <style lang="scss|postcss"> / @apply → plain CSS before the compiler scopes it (additions §5.3) */
  async function preprocess(/** @type {string} */ code, /** @type {string} */ file) {
    if (!/<style\b[^>]*\blang=|@apply/.test(code)) return code
    const { preprocessStyle, CSSError } = await import('./css.js')
    try {
      return await preprocessStyle(code, file, { root, plugins })
    } catch (e) {
      const x = /** @type {any} */ (e)
      if (x instanceof CSSError || x?.span || x?.sassMessage) throw new TransformError(file, [{ code: 'QX-STYLE-PREPROCESS', message: String(x.message ?? x), line: x.span?.start?.line + 1 || 1, col: x.span?.start?.column + 1 || 1, severity: 'error' }])
      throw e
    }
  }

  /**
   * what a kept result is of: the file's time and its size — by the time alone, a file read empty
   * (an editor's save in two writes, a file being made) and finished in the same tick of the
   * clock kept its empty module, D375
   */
  const stampOf = (/** @type {string} */ file) => {
    const st = statSync(file)
    return st.mtimeMs + ':' + st.size
  }
  async function transform(/** @type {string} */ file) {
    const mtime = stampOf(file)
    const hit = cache.get(file)
    if (hit && hit.mtime === mtime) return hit.result
    const key = file + '\0' + mtime
    if (inflight.has(key)) return inflight.get(key)
    const p = run(file, mtime).finally(() => inflight.delete(key))
    inflight.set(key, p)
    return p
  }

  async function run(/** @type {string} */ file, /** @type {string} */ mtime) {
    let code = readFileSync(file, 'utf8')
    const blank = !code.trim()
    /** @type {any} */
    let result
    if (plugins) code = (await plugins.load(file)) ?? code
    if (plugins) code = (await plugins.transform(code, file, 'pre')) ?? code
    const ext = extname(file)
    if (REACT_ISLAND.test(file)) result = { code: await reactJSX(code, file, true) }
    else if (ext === '.qx' || ext === '.tsx' || ext === '.jsx' || /\.qx\.(ts|js)$/.test(file)) {
      code = await preprocess(code, file)
      const options = { filename: file, dev: true, hmr, cssBase: '/' + relativeURL(root, dirname(file)).replace(/^\.?\/?/, '') + '/', env: self.env.names, lint, program: true, policy: policyNames(root), i18n: localeKeys(root), bridges: bridgesOf(file, code), ...(self.secrets ? { secrets: true } : {}) }
      // compiled before (an earlier run), else in worker threads for a large project (compile-pool.js), else here
      const saved = disk?.get(code, options)
      let r = saved ?? (await pool?.compile(code, options)) ?? (await load()).compile(code, options)
      // 10b B2, D287: static() calls run here too (in Node, as at build) — a page that reads one sees
      // its result; it is run again when this file changes (not when only what it imports does)
      const found = r.meta?.statics
      if (found?.length && !r.diagnostics.some((/** @type {any} */ d) => d.severity === 'error')) {
        const { results, errors } = await (await import('./static-eval.js')).runStatics(file, found, { root })
        if (errors.length) throw new TransformError(file, errors.map((e) => ({ code: e.code, message: e.message, line: e.line, col: 1, severity: 'error' })))
        r = (await load()).compile(code, { ...options, statics: results })
      }
      if (!blank && !saved && !found?.length && !r.diagnostics.some((/** @type {any} */ d) => d.severity === 'error')) disk?.set(code, options, { code: r.code, map: r.map, meta: r.meta, css: r.css, diagnostics: r.diagnostics })
      const errors = r.diagnostics.filter((/** @type {any} */ d) => d.severity === 'error')
      if (errors.length) throw new TransformError(file, errors)
      result = { code: r.code, map: r.map ?? null, meta: r.meta, css: r.css, warnings: r.diagnostics.filter((/** @type {any} */ d) => d.severity === 'warning'), program: r.meta?.program ?? null }
    } else if (/(^|[\\/])routes\.js$/.test(file)) {
      const { compileRoutes, checkEnv } = await load()
      const errs = checkEnv(code, file, self.env.names)
      if (errs.length) throw new TransformError(file, errs)
      const r = compileRoutes(code, { filename: file, dev: hmr, program: true })
      writeFileSync(file.replace(/\.js$/, '.d.ts'), r.dts)
      result = { code: r.code, routes: r.routes, program: r.program ?? null }
    } else if (ext === '.vue') {
      // a Vue single-file component (a Vue remote's, Phase 10 B3): Vue's own compiler, as the build
      const { compileSFC } = await import('./federation-bridged.js')
      const sfc = await compileSFC(root, code, file)
      const { transform } = await import('esbuild')
      result = { code: sfc.moduleType === 'ts' ? (await transform(sfc.code, { loader: 'ts', format: 'esm', sourcefile: file })).code : sfc.code, program: null }
    } else if (ext === '.ts' || ext === '.mts') {
      const { checkEnv } = await load()
      const errs = checkEnv(code, file, self.env.names)
      if (errs.length) throw new TransformError(file, errs)
      const { transform } = await import('esbuild')
      // (an Angular component: compiled for Angular's JIT, as the Angular CLI does — Phase 10 B1)
      const js = isAngularComponent(file, code) ? await angularJit(code, file, root) : (await transform(code, { loader: 'ts', format: 'esm', sourcefile: file, sourcemap: 'inline' })).code
      result = { code: js, program: self.onProgram ? (await load()).moduleGraph(file, code) : null }
    } else {
      const { checkEnv } = await load()
      const errs = checkEnv(code, file, self.env.names)
      if (errs.length) throw new TransformError(file, errs)
      // (the app's own modules: a workspace package served by its real path is not the app's)
      result = { code: hmr && !file.includes('node_modules') && file.startsWith(root) ? instrument(code) : code, program: self.onProgram && !file.includes('node_modules') ? (await load()).moduleGraph(file, code) : null }
    }
    // 10b B3 (D288): a module with a `store({ … cold: true })` uses @qatjs/core/cold's store
    if (!file.includes('node_modules') && result.code.includes('vault')) result.code = (await load()).vaultStores(result.code, file.replace(/\.(qx|vue)$/, '.js')) ?? result.code
    if (!file.includes('node_modules') && result.code.includes('cold')) result.code = (await load()).coldStores(result.code, file.replace(/\.(qx|vue)$/, '.js')) ?? result.code
    if (!file.includes('node_modules') && result.code.includes('version')) result.code = (await load()).versionStores(result.code, file.replace(/\.(qx|vue)$/, '.js')) ?? result.code
    if (plugins) result.code = (await plugins.transform(result.code, file)) ?? result.code
    if (plugins) result.code = await resolveSpecs(result.code, file)
    // import.meta.glob → imports; worker URLs → `?worker` (glob.js, workers.js)
    if (result.code.includes('import.meta.glob')) {
      const { expandGlobs } = await import('./glob.js')
      try {
        const g = await expandGlobs(result.code, file, { root })
        result.code = g.code
        result.globs = g.globs
      } catch (e) {
        const x = /** @type {any} */ (e)
        throw new TransformError(file, [{ code: 'QX-GLOB', message: x.message, line: x.line ?? 1, col: x.col ?? 1, severity: 'error' }])
      }
      self.onGlobs?.(file)
    }
    if (result.code.includes('Worker')) result.code = (await import('./workers.js')).devWorkers(result.code)
    // (qat/ui's language modules, for the languages the app is configured for, D241)
    if (!file.includes('node_modules')) result.code = intlImports(result.code, intlLocales(root))
    const body = rewriteImports(result.code, dirname(file))
    result.code = envPrelude(body, self.env.client, self.env.runtime)
    // a component's source map, inline: the browser's stacks and devtools (and @qatjs/report-*) show
    // the .qx line; its source is the file's served path (the prelude, one line, shifts it by one)
    if (result.map) {
      const map = { ...result.map, file: undefined, sources: [servedPath(root, file) ?? result.map.sources[0]], mappings: (result.code.length > body.length ? ';' : '') + result.map.mappings }
      result.code += `\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString('base64')}\n`
      result.map = null
    }
    // (kept only as the file still is — one saved again while it compiled is compiled again — and
    // never for a file with nothing in it: that is a save half done, not a module)
    let same = false
    try {
      same = stampOf(file) === mtime
    } catch {}
    if (same && !blank) cache.set(file, { mtime, result })
    else cache.delete(file)
    self.onProgram?.(file, result.program ?? null)
    return result
  }

  /** bare specifiers a plugin resolves (virtual modules: `~icons/…`) → served URLs */
  async function resolveSpecs(/** @type {string} */ code, /** @type {string} */ file) {
    if (!plugins.list.some((/** @type {any} */ p) => p.resolveId)) return code
    const found = new Map()
    for (const [, , , spec] of code.matchAll(BARE)) if (!found.has(spec)) found.set(spec, await plugins.resolveId(spec, file))
    return code.replace(BARE, (/** @type {any} */ m, /** @type {any} */ pre, /** @type {any} */ q, /** @type {string} */ spec) => {
      const id = found.get(spec)
      if (!id) return m
      const under = servedPath(root, id)
      const url = under && existsSync(id.split('?')[0]) ? under : '/@id/' + id.replace(/^\0/, '__x00__')
      return `${pre}${q}${url}${q}`
    })
  }

  /** a module only plugins can produce (`/@id/<id>`) */
  async function virtual(/** @type {string} */ id) {
    const code = await plugins?.load(id)
    if (code == null) return null
    const out = (await plugins.transform(code, id)) ?? code
    return envPrelude(rewriteImports(await resolveSpecs(out, join(root, 'index.html'))), self.env.client, self.env.runtime)
  }

  return Object.assign(self, {
    transform,
    virtual,
    cache,
    invalidate: (/** @type {string} */ file) => cache.delete(file),
    /** after .env changed: new values, every module transformed again */
    setEnv: (/** @type {any} */ e) => ((self.env = e), cache.clear()),
  })
}
