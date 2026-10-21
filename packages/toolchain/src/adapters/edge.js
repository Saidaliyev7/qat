// The edge adapter (`package.json#qat.adapter: "edge"`): the server build as a fetch handler with
// no Node API, everything it reads at run time bundled into it — the shell, the route modules'
// table, the pages prerendered at build and the 'static' load values. Two files, one source:
//
//   dist/_worker.js        a module worker for Cloudflare (Workers with static assets, or Pages'
//                          advanced mode): `export default { fetch(request, env, ctx) }`; static
//                          files come from the `ASSETS` binding, background revalidations of a
//                          duration cache are kept alive with `ctx.waitUntil`
//   dist/server/fetch.mjs  the generic target: the same `{ fetch(request, env?) }` for any runtime
//                          with `Request`/`Response` (Deno, Bun, Vercel / Netlify edge, Node); the
//                          host serves dist/ in front of it (or passes an `ASSETS` fetcher in env)
//   dist/.assetsignore     keeps the worker and dist/server/ out of the uploaded assets
//
// The runtime env (D108) comes from the platform's bindings (`env`; the generic target falls back
// to `process.env`): read once, at the first request, before the app's modules run.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { PAGE, RUNTIME, bundleServer } from '../server-build.js'

/**
 * @param {import('../server-build.js').ServerBundle & { outDir: string, env: { names: string[], build: Record<string, unknown> }, base?: string, log?: ((s: string) => void) | null }} o
 */
export async function buildEdge(o) {
  const serverDir = join(o.outDir, 'server')
  const read = (/** @type {string} */ f) => readFileSync(join(o.outDir, f), 'utf8')
  const meta = JSON.parse(read('server/routes.json'))
  const base = o.base ?? '/'
  /** @type {Record<string, string>} */
  const pages = Object.fromEntries((meta.pages ?? []).map((/** @type {string} */ p) => [p, read(PAGE(p))]))
  // (cache.json v1 holds the values under entries)
  const cache = existsSync(join(serverDir, 'cache.json')) ? ((c) => (c.version ? c.entries : c))(JSON.parse(read('server/cache.json'))) : undefined
  const code = (/** @type {boolean} */ workers) => `import { createHandler, serverCache } from '@qat/server'
import { edgeAsset, fillEnv, setEnv } from ${JSON.stringify(RUNTIME)}
const TEMPLATE = ${JSON.stringify(read('index.html'))}
const META = ${JSON.stringify({ modules: meta.modules, mode: meta.mode })}
const PAGES = ${JSON.stringify(pages)}
const CACHE = ${JSON.stringify(cache ?? null)}
const ENV = ${JSON.stringify(o.env)}
const BASE = ${JSON.stringify(base)}
// (under a base, a file's URL is the base + its path in dist/, which the platform serves at /)
const unbased = (request) => {
  if (BASE === '/') return request
  const url = new URL(request.url)
  if (!url.pathname.startsWith(BASE)) return null
  url.pathname = url.pathname.slice(BASE.length - 1)
  return new Request(url, request)
}
let made
async function make(env) {
  const values = setEnv(ENV, env)
  const { default: routes } = await import(${JSON.stringify(o.routesFile)})
  return createHandler({
    app: routes,
    template: fillEnv(TEMPLATE, values),
    modules: META.modules,
    mode: META.mode,
    cache: CACHE ?? undefined,
    pages: Object.fromEntries(Object.entries(PAGES).map(([p, html]) => [p, fillEnv(html, values)])),
    assets: (request) => ((r) => (r ? edgeAsset(r, env) : Promise.resolve(null)))(unbased(request)),
  })
}
${
  workers
    ? `/** the Workers module syntax: \`env\` holds the bindings (ASSETS, the runtime variables) */
export default {
  async fetch(request, env, ctx) {
    const handler = await (made ??= make(env ?? {}))
    const res = await handler(request)
    // (a stale duration-cached value is refreshed after the response: keep the isolate for it)
    const reval = [...serverCache.values()].map((e) => e.reval).filter(Boolean)
    if (reval.length) ctx?.waitUntil?.(Promise.allSettled(reval))
    return res
  },
}`
    : `/** \`env\`: the runtime variables and an optional ASSETS fetcher (default: process.env, where there is one) */
export async function fetch(request, env = globalThis.process?.env) {
  const handler = await (made ??= make(env ?? {}))
  return handler(request)
}
export default { fetch }`
}
`
  const common = { root: o.root, routesFile: o.routesFile, transform: o.transform, define: o.define, plugins: o.plugins, platform: /** @type {const} */ ('neutral'), single: true }
  await bundleServer({ ...common, code: code(false), dir: serverDir, name: 'fetch' })
  await bundleServer({ ...common, code: code(true), dir: o.outDir, name: 'worker', fileName: '_worker.js' })
  const ignore = join(o.outDir, '.assetsignore')
  writeFileSync(ignore, (existsSync(ignore) ? readFileSync(ignore, 'utf8').replace(/\n*$/, '\n') : '') + '_worker.js\nserver\n')
  const size = gzipSync(readFileSync(join(o.outDir, '_worker.js'))).length
  o.log?.(`  edge: dist/_worker.js (Cloudflare, ${(size / 1000).toFixed(1)} kB gzip) and dist/server/fetch.mjs ({ fetch }), ${Object.keys(pages).length} prerendered pages inside`)
  return { size, pages: Object.keys(pages) }
}
