// The edge adapter (`package.json#qat.adapter: "edge"`, or "edge-cloudflare" below): the server
// build as a fetch handler with no Node API, everything it reads at run time bundled into it —
// the shell, the route modules' table, the pages prerendered at build and the 'static' load
// values. Two files, one source:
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
//
// Two targets, one code path (D207). Both carry a federated shell's remotes (`@qatjs/server/federate`
// needs only `fetch`: `ssr: 'fragment'` is rendered on the server; `ssr: 'import'` is mounted as a
// remote without `ssr`, since Workers refuse code loaded from a string: edge-federate.js,
// QX-EDGE-NO-EVAL). They differ in one import:
//
//   edge             no Node API at all; progressive forms are left to the browser (QX-EDGE-NO-ALS)
//   edge-cloudflare  + `@qatjs/server/form`, which imports `node:async_hooks` (AsyncLocalStorage):
//                    forms answer a POST without JavaScript; the Worker needs the
//                    `nodejs_compat` compatibility flag (the build says so; COMPAT)
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { PAGE, RUNTIME, bundleServer, isShell, serverPreamble, shellBuild } from '../server-build.js'

const FEDERATE = fileURLToPath(new URL('./edge-federate.js', import.meta.url))

/** the compatibility flags an `edge-cloudflare` Worker needs (wrangler's `compatibility_flags`) */
export const COMPAT = ['nodejs_compat']

/**
 * @param {import('../server-build.js').ServerBundle & { outDir: string, env: { names: string[], build: Record<string, unknown> }, base?: string, log?: ((s: string) => void) | null, target?: 'edge' | 'edge-cloudflare', fed?: any, shellEnv?: Record<string, unknown> }} o
 */
export async function buildEdge(o) {
  const cloudflare = o.target === 'edge-cloudflare'
  const preamble = serverPreamble({ root: o.root, fed: o.fed, shellEnv: o.shellEnv, forms: cloudflare })
  const serverDir = join(o.outDir, 'server')
  const read = (/** @type {string} */ f) => readFileSync(join(o.outDir, f), 'utf8')
  const meta = JSON.parse(read('server/routes.json'))
  const base = o.base ?? '/'
  const build = await shellBuild(o.outDir)
  /** @type {Record<string, string>} */
  const pages = Object.fromEntries((meta.pages ?? []).map((/** @type {string} */ p) => [p, read(PAGE(p))]))
  // (cache.json v1 holds the values under entries)
  const cache = existsSync(join(serverDir, 'cache.json')) ? ((c) => (c.version ? c.entries : c))(JSON.parse(read('server/cache.json'))) : undefined
  const code = (/** @type {boolean} */ workers) => `${preamble}import { createHandler, serverCache } from '@qatjs/server'
import { withStyles } from '@qatjs/server/styles'
import { withDelta } from '@qatjs/server/delta'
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
  // (a page's style: values linked, not inline: D248; delta navigation between server routes, as on
  // node: it needs no Node API — 11b B4, D304)
  const options = {
    app: routes,
    template: fillEnv(TEMPLATE, values),
    // (the build of the template above: a page of another build — a tab opened before a deploy — gets no delta)
    build: ${JSON.stringify(build)},
    modules: META.modules,
    mode: META.mode,
    cache: CACHE ?? undefined,
    pages: Object.fromEntries(Object.entries(PAGES).map(([p, html]) => [p, fillEnv(html, values)])),
    assets: (request) => ((r) => (r ? edgeAsset(r, env) : Promise.resolve(null)))(unbased(request)),${isShell(o.fed) ? '\n    preload: false, // (the boot injects the import map the modules need)' : ''}
  }
  return withStyles(withDelta(createHandler(options), options), { base: BASE })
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
  // (`@qatjs/federate` with `ssr: 'import'` mounted as a client remote: edge-federate.js)
  const aliases = { '@qatjs/federate': FEDERATE }
  const common = { root: o.root, routesFile: o.routesFile, transform: o.transform, define: o.define, plugins: o.plugins, platform: /** @type {const} */ ('neutral'), single: true, aliases, ...(cloudflare ? { external: ['node:async_hooks'] } : {}) }
  await bundleServer({ ...common, code: code(false), dir: serverDir, name: 'fetch' })
  await bundleServer({ ...common, code: code(true), dir: o.outDir, name: 'worker', fileName: '_worker.js' })
  const ignore = join(o.outDir, '.assetsignore')
  writeFileSync(ignore, (existsSync(ignore) ? readFileSync(ignore, 'utf8').replace(/\n*$/, '\n') : '') + '_worker.js\nserver\n')
  const size = gzipSync(readFileSync(join(o.outDir, '_worker.js'))).length
  const name = cloudflare ? 'edge-cloudflare' : 'edge'
  o.log?.(`  ${name}: dist/_worker.js (Cloudflare, ${(size / 1000).toFixed(1)} kB gzip) and dist/server/fetch.mjs ({ fetch }), ${Object.keys(pages).length} prerendered pages inside`)
  // (Qat writes no platform config: the Worker's own wrangler file must carry the flag)
  if (cloudflare) o.log?.(`  ${name}: the Worker needs compatibility_flags = ${JSON.stringify(COMPAT)} in your wrangler config (node:async_hooks, for forms without JavaScript; docs/server.md#edge)`)
  return { size, pages: Object.keys(pages), ...(cloudflare ? { compatibilityFlags: COMPAT } : {}) }
}
