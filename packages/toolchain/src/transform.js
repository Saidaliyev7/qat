// Per-file transforms for `qat dev` (main spec §9): `.qx`/`.tsx`/`.jsx` through @qat/compiler,
// `routes.js` through compileRoutes, `.ts` through esbuild (types stripped), CSS and assets imported
// from JS as small modules. Results are cached by file and mtime.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'

/** import specifiers that are neither relative, absolute nor URLs */
const BARE = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])((?![./]|[a-z]+:)[^'"\n]+)\2/g

export class TransformError extends Error {
  constructor(/** @type {string} */ file, /** @type {any} */ diagnostics) {
    super(diagnostics.map((/** @type {any} */ d) => `${file}:${d.line}:${d.col} ${d.code} ${d.message}`).join('\n'))
    this.file = file
    this.diagnostics = diagnostics
  }
}

const JS = new Set(['.js', '.mjs', '.ts', '.mts', '.qx', '.tsx', '.jsx'])
export const isModule = (/** @type {string} */ file) => JS.has(extname(file)) || /\.qx\.(ts|js)$/.test(file)

/** `import x from './a.css'` and friends: non-JS imports get `?import` (served as JS modules) */
export function rewriteImports(/** @type {string} */ code) {
  return code.replace(/(\bimport\s*(?:[\w$*{}\s,]+?\s*from\s*)?|\bimport\s*\(\s*)(['"])([^'"\n]+?\.(?:css|scss|sass|svg|png|jpe?g|gif|webp|avif|woff2?|ttf|json|txt))\2/g, (/** @type {any} */ m, /** @type {any} */ pre, /** @type {any} */ q, /** @type {string} */ spec) => `${pre}${q}${spec}?import${q}`)
}

/** the `import.meta.env` a module sees (only when it reads it); with runtime variables, the page's (env.js bootstrap) */
export const envPrelude = (/** @type {string} */ code, /** @type {any} */ client, /** @type {string[]} */ runtime = []) =>
  (code.includes('import.meta.env') ? `import.meta.env = ${runtime.length ? 'globalThis.__qat_env || ' : ''}${JSON.stringify(client)};\n` : '') + code

/**
 * dev (additions §2.2): module-scope `export const x = store(…)` / `signal(…)` in a plain module keep
 * their state when the module re-executes (keyed by file and export name, B10)
 */
export function instrument(/** @type {string} */ code) {
  let n = 0
  const out = code.replace(/\bexport\s+const\s+([\w$]+)\s*=\s*(store|signal)\s*\(/g, (/** @type {any} */ m, /** @type {any} */ name, /** @type {any} */ fn) => (n++, `export const ${name} = __qat_hot.${fn}(import.meta.url, ${JSON.stringify(name)}, ${fn}, `))
  // on the first line, so line numbers do not move
  return n ? `import { hot as __qat_hot } from '/@qat/hmr.js';` + out : code
}

export function createTransformer(/** @type {any} */ { root, env, hmr = false, lint, plugins = null }) {
  const cache = new Map()
  const self = { env }
  let compiler
  const load = async () => (compiler ??= await import('@qat/compiler'))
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

  async function transform(/** @type {string} */ file) {
    const mtime = statSync(file).mtimeMs
    const hit = cache.get(file)
    if (hit && hit.mtime === mtime) return hit.result
    let code = readFileSync(file, 'utf8')
    let result
    if (plugins) code = (await plugins.load(file)) ?? code
    if (plugins) code = (await plugins.transform(code, file, 'pre')) ?? code
    const ext = extname(file)
    if (ext === '.qx' || ext === '.tsx' || ext === '.jsx' || /\.qx\.(ts|js)$/.test(file)) {
      const { compile } = await load()
      code = await preprocess(code, file)
      const r = compile(code, { filename: file, dev: true, hmr, env: self.env.names, lint })
      const errors = r.diagnostics.filter((/** @type {any} */ d) => d.severity === 'error')
      if (errors.length) throw new TransformError(file, errors)
      result = { code: r.code, meta: r.meta, css: r.css, warnings: r.diagnostics.filter((/** @type {any} */ d) => d.severity === 'warning') }
    } else if (/(^|[\\/])routes\.js$/.test(file)) {
      const { compileRoutes, checkEnv } = await load()
      const errs = checkEnv(code, file, self.env.names)
      if (errs.length) throw new TransformError(file, errs)
      const r = compileRoutes(code, { filename: file, dev: hmr })
      writeFileSync(file.replace(/\.js$/, '.d.ts'), r.dts)
      result = { code: r.code, routes: r.routes }
    } else if (ext === '.ts' || ext === '.mts') {
      const { checkEnv } = await load()
      const errs = checkEnv(code, file, self.env.names)
      if (errs.length) throw new TransformError(file, errs)
      const { transform } = await import('esbuild')
      result = { code: (await transform(code, { loader: 'ts', format: 'esm', sourcefile: file, sourcemap: 'inline' })).code }
    } else {
      const { checkEnv } = await load()
      const errs = checkEnv(code, file, self.env.names)
      if (errs.length) throw new TransformError(file, errs)
      result = { code: hmr && !file.includes('node_modules') ? instrument(code) : code }
    }
    if (plugins) result.code = (await plugins.transform(result.code, file)) ?? result.code
    if (plugins) result.code = await resolveSpecs(result.code, file)
    result.code = envPrelude(rewriteImports(result.code), self.env.client, self.env.runtime)
    cache.set(file, { mtime, result })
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
      const url = id.startsWith(root + '/') && existsSync(id.split('?')[0]) ? id.slice(root.length) : '/@id/' + id.replace(/^\0/, '__x00__')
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
