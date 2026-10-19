// Per-file transforms for `qat dev` (main spec §9): `.qx`/`.tsx`/`.jsx` through @qat/compiler,
// `routes.js` through compileRoutes, `.ts` through esbuild (types stripped), CSS and assets imported
// from JS as small modules. Results are cached by file and mtime.
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname } from 'node:path'

export class TransformError extends Error {
  constructor(file, diagnostics) {
    super(diagnostics.map((d) => `${file}:${d.line}:${d.col} ${d.code} ${d.message}`).join('\n'))
    this.file = file
    this.diagnostics = diagnostics
  }
}

const JS = new Set(['.js', '.mjs', '.ts', '.mts', '.qx', '.tsx', '.jsx'])
export const isModule = (file) => JS.has(extname(file)) || /\.qx\.(ts|js)$/.test(file)

/** `import x from './a.css'` and friends: non-JS imports get `?import` (served as JS modules) */
export function rewriteImports(code) {
  return code.replace(/(\bimport\s*(?:[\w$*{}\s,]+?\s*from\s*)?|\bimport\s*\(\s*)(['"])([^'"\n]+?\.(?:css|scss|sass|svg|png|jpe?g|gif|webp|avif|woff2?|ttf|json|txt))\2/g, (m, pre, q, spec) => `${pre}${q}${spec}?import${q}`)
}

/** the `import.meta.env` a module sees (only when it reads it) */
export const envPrelude = (code, client) => (code.includes('import.meta.env') ? `import.meta.env = ${JSON.stringify(client)};\n` : '') + code

export function createTransformer({ root, env, hmr = false, lint, plugins = null }) {
  const cache = new Map()
  let compiler
  const load = async () => (compiler ??= await import('@qat/compiler'))

  async function transform(file) {
    const mtime = statSync(file).mtimeMs
    const hit = cache.get(file)
    if (hit && hit.mtime === mtime) return hit.result
    let code = readFileSync(file, 'utf8')
    let result
    if (plugins) code = (await plugins.load(file)) ?? code
    const ext = extname(file)
    if (ext === '.qx' || ext === '.tsx' || ext === '.jsx' || /\.qx\.(ts|js)$/.test(file)) {
      const { compile } = await load()
      const r = compile(code, { filename: file, dev: true, hmr, env: env.names, lint })
      const errors = r.diagnostics.filter((d) => d.severity === 'error')
      if (errors.length) throw new TransformError(file, errors)
      result = { code: r.code, meta: r.meta, css: r.css, warnings: r.diagnostics.filter((d) => d.severity === 'warning') }
    } else if (/(^|[\\/])routes\.js$/.test(file)) {
      const { compileRoutes, checkEnv } = await load()
      const errs = checkEnv(code, file, env.names)
      if (errs.length) throw new TransformError(file, errs)
      const r = compileRoutes(code, { filename: file, dev: hmr })
      writeFileSync(file.replace(/\.js$/, '.d.ts'), r.dts)
      result = { code: r.code, routes: r.routes }
    } else if (ext === '.ts' || ext === '.mts') {
      const { checkEnv } = await load()
      const errs = checkEnv(code, file, env.names)
      if (errs.length) throw new TransformError(file, errs)
      const { transform } = await import('esbuild')
      result = { code: (await transform(code, { loader: 'ts', format: 'esm', sourcefile: file, sourcemap: 'inline' })).code }
    } else {
      const { checkEnv } = await load()
      const errs = checkEnv(code, file, env.names)
      if (errs.length) throw new TransformError(file, errs)
      result = { code }
    }
    if (plugins) result.code = (await plugins.transform(result.code, file)) ?? result.code
    result.code = envPrelude(rewriteImports(result.code), env.client)
    cache.set(file, { mtime, result })
    return result
  }

  return { transform, cache, invalidate: (file) => cache.delete(file) }
}
