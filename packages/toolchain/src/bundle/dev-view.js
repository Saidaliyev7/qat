// The production chunk view in `qatjs dev` (additions §6.2.1): for the current route, the chunk set
// and gzip size `qatjs compress` would ship, computed from the compiler's module graph — no bundling.
// Each module is compiled as compress compiles it, minified alone and measured; the graph goes
// through the same plan as compress (plan.js); a chunk's size is the gzip of its modules' minified
// code together. It is an estimate: compress also trims the core to the app (dev keeps the full
// core) and minifies across a chunk's modules. The dev overlay and `__qat.explain()` show it.
import { readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { matchRoute } from '../preload.js'
import { layoutsOver, packageOf, vendorKey } from './graph.js'
import { plan } from './plan.js'
import { lastReport } from './gate.js'

const CODE = /\.(qx|tsx|jsx|m?js|ts)$/
const ASSET = /\.(css|scss|sass|svg|png|jpe?g|gif|webp|avif|woff2?|ttf|ico|txt|json)$/

/**
 * @param {{
 *   root: string,
 *   compile: (code: string, options: any) => Promise<any>,
 *   compileRoutes: (code: string, options: any) => any,
 *   env?: any,
 * }} o
 */
export function prodView(o) {
  const { root } = o
  const pkgOf = packageOf(root)
  /** @type {Map<string, { mtime: number, imports: string[], dynamicImports: string[], min: string }>} */
  const modules = new Map()
  /** @type {any} */ let tools
  const load = async () => {
    if (tools) return tools
    const [{ parseSync }, utils, experimental] = await Promise.all([import('oxc-parser'), import('rolldown/utils'), import('rolldown/experimental')])
    const resolver = new experimental.ResolverFactory({ conditionNames: ['browser', 'import', 'module', 'default'], mainFields: ['browser', 'module', 'main'], extensions: ['.js', '.mjs', '.ts', '.qx', '.tsx', '.jsx', '.json'] })
    return (tools = { parseSync, utils, resolver })
  }

  /** one module: compiled as compress compiles it, its imports resolved, minified alone */
  async function read(/** @type {string} */ file) {
    const st = statSync(file)
    const mtime = st.mtimeMs + st.size / 1e12 // (and its size: a save within the clock's tick of the last, as the dev cache, D375)
    const hit = modules.get(file)
    if (hit && hit.mtime === mtime) return hit
    const t = await load()
    let code = readFileSync(file, 'utf8')
    if (/\.(qx|tsx|jsx)$/.test(file)) code = (await o.compile(code, { filename: file, env: o.env?.names, extractCss: true })).code
    else if (/(^|[\\/])routes\.[jt]s$/.test(file)) code = o.compileRoutes(code, { filename: file }).code
    if (/\.tsx?$/.test(file) && !/\.(qx|tsx)$/.test(file)) code = t.utils.transformSync(file, code).code
    const record = t.parseSync(file.replace(/\.(qx|tsx|jsx)$/, '.js'), code).module
    const resolve = (/** @type {string} */ spec) => {
      if (ASSET.test(spec)) return null
      const r = t.resolver.sync(dirname(file), spec)
      return r?.path && CODE.test(r.path) ? r.path : null
    }
    const imports = [...record.staticImports.map((/** @type {any} */ i) => i.moduleRequest.value), ...record.staticExports.flatMap((/** @type {any} */ e) => e.entries.map((/** @type {any} */ x) => x.moduleRequest?.value).filter(Boolean))]
    const dynamicImports = record.dynamicImports.map((/** @type {any} */ d) => code.slice(d.moduleRequest.start, d.moduleRequest.end)).filter((/** @type {string} */ s) => /^['"`][^'"`$]+['"`]$/.test(s)).map((/** @type {string} */ s) => s.slice(1, -1))
    let min
    try {
      min = t.utils.minifySync('m.js', code, { compress: true, mangle: true }).code
    } catch {
      min = code
    }
    const m = { mtime, imports: [...new Set(imports.map(resolve).filter(Boolean))], dynamicImports: [...new Set(dynamicImports.map(resolve).filter(Boolean))], min }
    modules.set(file, m)
    return m
  }

  /**
   * The production view of the route at `path`: its chunk set and size, its budget.
   * @param {string} path
   */
  return async function view(path) {
    const html = readFileSync(join(root, 'index.html'), 'utf8')
    const entries = [...html.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']\/(?!@qatjs\/)([^"']+)["']/g)].map((m) => join(root, m[1]))
    /** @type {Map<string, any>} */ const graph = new Map()
    const queue = [...entries]
    while (queue.length) {
      const f = /** @type {string} */ (queue.shift())
      if (graph.has(f)) continue
      let m
      try {
        m = await read(f)
      } catch {
        continue
      }
      graph.set(f, m)
      queue.push(...m.imports, ...m.dynamicImports)
    }
    // the route: its page and layouts, from the route table (the routes.js convention)
    const routesFile = [...graph.keys()].find((f) => /(^|[\\/])routes\.[jt]s$/.test(f))
    const routes = routesFile ? o.compileRoutes(readFileSync(routesFile, 'utf8'), { filename: routesFile }).routes : null
    // (a page comes with its layouts, as in a build whose routes the browser renders)
    const p = plan([...graph].map(([id, m]) => ({ id, size: m.min.length, imports: m.imports, dynamicImports: m.dynamicImports, entry: entries.includes(id), pkg: vendorKey(pkgOf(id)), package: pkgOf(id) })), routesFile ? layoutsOver([{ file: routesFile, routes }]) : {})
    let route = null
    let roots = [...entries]
    if (routesFile) {
      const chain = matchRoute(routes, routesFile, path)
      const page = chain.at(-1)
      route = routes.find((/** @type {any} */ r) => page && join(dirname(routesFile), r.file) === page) ?? null
      roots = [...roots, ...chain]
    }
    // its chunks: the units of the roots and what they import, statically
    const unitOf = (/** @type {string} */ id) => p.placement.get(id)?.unit
    const set = new Set()
    const stack = roots.filter((f) => graph.has(f))
    const seen = new Set()
    while (stack.length) {
      const f = /** @type {string} */ (stack.pop())
      if (seen.has(f)) continue
      seen.add(f)
      const u = unitOf(f)
      if (u === undefined) continue
      set.add(u)
      for (const id of p.units[u].modules) for (const i of graph.get(id)?.imports ?? []) stack.push(i)
    }
    // (a package's chunk as the last build shipped it, when there is one: tree-shaken and, for qat,
    // trimmed to the app; dev cannot know that from the modules alone)
    /** @type {Map<string, number>} */ let built = new Map()
    try {
      const r = JSON.parse(readFileSync(lastReport(join(root, 'node_modules', '.qat', 'compress'), join(root, 'dist')), 'utf8'))
      built = new Map(r.chunks.map((/** @type {any} */ c) => [c.name.replace(/\.js$/, ''), c.gzip]))
    } catch {}
    const chunks = [...set].map((u) => {
      const unit = p.units[/** @type {number} */ (u)]
      const fromBuild = unit.rule === 'package' && unit.name ? built.get(unit.name) : undefined
      const gzip = fromBuild ?? gzipSync(unit.modules.map((id) => graph.get(id)?.min ?? '').join('\n')).length
      return { name: unit.name ?? (unit.root ? unit.root.split(/[\\/]/).pop()?.replace(/\.\w+$/, '') : 'chunk'), gzip, modules: unit.modules.length, rule: unit.rule }
    })
    const gzip = chunks.reduce((n, c) => n + c.gzip, 0)
    return { path: route?.path ?? path, gzip, budget: route?.budget ?? null, chunks: chunks.length, files: chunks.sort((a, b) => b.gzip - a.gzip), modules: seen.size, estimate: built.size ? "the app's modules measured now; packages as the last qatjs compress shipped them" : 'the full core (qatjs compress trims it to the app): run qatjs compress once for package sizes as shipped' }
  }
}

/** "this route: 14.2 kB in production, budget 15 kB, 6 chunks" */
export const viewText = (/** @type {any} */ v) => `this route: ${(v.gzip / 1000).toFixed(1)} kB in production${v.budget != null ? `, budget ${(v.budget / 1000).toFixed(1)} kB${v.gzip > v.budget ? ' (over)' : ''}` : ''}, ${v.chunks} chunk${v.chunks === 1 ? '' : 's'}`
