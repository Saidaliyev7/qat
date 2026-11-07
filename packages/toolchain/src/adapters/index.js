// Deploy adapters (Phase 7, D171's adapter interface; D175: chosen in `package.json#qat.adapter`,
// no config file). Each turns the same server build into a deployable output:
//
//   node    (default)  dist/server/entry.mjs: `node dist/server/entry.mjs` serves dist/ (PORT)
//   edge               dist/_worker.js (Cloudflare) and dist/server/fetch.mjs (any fetch runtime)
//   edge-cloudflare    the same two files, with progressive forms (`node:async_hooks`: the Worker
//                      needs `nodejs_compat`; D207)
//   static             files only: every route prerendered into dist/ (`--static` implied)
//
// Every adapter fills the page's runtime env (`#qat-env`, D108) itself: node from process.env at
// start, edge from the platform's bindings at the first request, static from the build's
// environment (a static host has no run time).
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fillEnv, runtimeEnv } from './runtime.js'

export const ADAPTERS = ['node', 'edge', 'edge-cloudflare', 'static']

/** an edge target: the edge adapter's build (edge.js) */
export const isEdge = (/** @type {string} */ a) => a === 'edge' || a === 'edge-cloudflare'

/** `package.json#qat.adapter` (default 'node'), checked */
export function adapterOf(/** @type {string} */ root) {
  const file = join(root, 'package.json')
  const qat = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')).qat ?? {}) : {}
  const a = qat.adapter ?? 'node'
  if (!ADAPTERS.includes(a)) throw new Error(`qatjs compress: package.json#qat.adapter is ${JSON.stringify(a)}: one of ${ADAPTERS.map((x) => `"${x}"`).join(', ')}`)
  return { adapter: /** @type {'node' | 'edge' | 'edge-cloudflare' | 'static'} */ (a), site: /** @type {string | undefined} */ (qat.site) }
}

/**
 * After the server build (dist/server/ written, or no route renders on a server): `--static`'s
 * pages and sitemap, then the adapter's own output.
 * @param {{ root: string, outDir: string, server: { routesFile: string } | null, tables: { routes: any[] }[], static?: boolean, site?: string | null, base?: string, mode: string, env: import('../types').Env, bundle: Omit<import('../server-build.js').ServerBundle, 'routesFile'>, log?: ((s: string) => void) | null, fed?: any, shellEnv?: Record<string, unknown> }} o
 */
export async function deploy(o) {
  const { adapter, site: pkgSite } = adapterOf(o.root)
  const { prerender, siteURL, sitemapOfTables } = await import('../static.js')
  const site = siteURL(o.site ?? pkgSite)
  const runtime = { names: o.env.runtime, build: o.env.client }
  /** @type {any} */
  const result = { adapter }
  if (o.server && (o.static || adapter === 'static')) result.static = await prerender({ outDir: o.outDir, adapter, mode: o.mode, site, base: o.base, log: o.log })
  else if (site && (o.static || adapter === 'static')) result.sitemap = sitemapOfTables(o.outDir, site, o.tables)
  if (adapter === 'static' && o.env.runtime.length) fillStatic(o.outDir, o, runtime)
  if (isEdge(adapter)) {
    if (!o.server) o.log?.(`  ${adapter}: no route renders on the server (page(…, { mode })): dist/ is a static site, deploy it as one`)
    else result.edge = await (await import('./edge.js')).buildEdge({ ...o.bundle, routesFile: o.server.routesFile, outDir: o.outDir, env: runtime, base: o.base, log: o.log, target: /** @type {'edge' | 'edge-cloudflare'} */ (adapter), fed: o.fed, shellEnv: o.shellEnv })
  }
  return result
}

/**
 * The static adapter's runtime env: a static host has no run time, so the build's environment
 * (`PUBLIC_X` or `QAT_PUBLIC_X`, as `qatjs env` shows) fills `#qat-env` in every page it wrote. A
 * variable it does not have is reported, and the page names it when it loads (D108).
 * @param {string} outDir
 * @param {{ log?: ((s: string) => void) | null }} o
 * @param {{ names: string[], build: Record<string, unknown> }} env
 */
function fillStatic(outDir, o, env) {
  const values = runtimeEnv(env.names, process.env)
  const missing = env.names.filter((k) => !(k in values))
  for (const f of htmlFiles(outDir)) {
    const html = readFileSync(f, 'utf8')
    const filled = fillEnv(html, values)
    if (filled !== html) writeFileSync(f, filled)
  }
  if (missing.length) o.log?.(`  static: runtime ${missing.length > 1 ? 'variables' : 'variable'} ${missing.join(', ')} not set in this build's environment: the pages will report ${missing.length > 1 ? 'them' : 'it'} (set PUBLIC_X or QAT_PUBLIC_X when running qatjs compress)`)
}

/** every .html under dir (not dist/server/) */
function htmlFiles(/** @type {string} */ dir, /** @type {string[]} */ out = []) {
  for (const n of readdirSync(dir)) {
    const f = join(dir, n)
    if (statSync(f).isDirectory()) n !== 'server' && n !== 'assets' && htmlFiles(f, out)
    else if (n.endsWith('.html')) out.push(f)
  }
  return out
}
