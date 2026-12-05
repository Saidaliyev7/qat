// `qatjs compress`, the server half (Phase 7a): when a route renders on the server (`page(p, { mode })`
// other than 'client', or QAT_MODE for tests), the client build is resumable (compiled components
// and the route table go through @qatjs/resume) and a server build is written next to it:
//
//   dist/server/entry.mjs    the handler `(request) => Promise<Response>`; `node dist/server/entry.mjs` serves dist/
//   dist/server/routes.json  loader number → client module (and its CSS), the default mode, prerendered paths
//   dist/server/pages/       'static' routes without params, rendered at build
//   dist/server/cache.json   'static' load values, filled at build
//
// entry.mjs is the node adapter, and what the build itself renders with (`--static`, the edge
// adapter's pages): the other adapters (src/adapters/) start from it.
//
// A federation remote whose qat.federate.js exposes server entries (`{ client, server }`) gets,
// instead (buildRemote): each server entry as one ES module with its `qat`/`@qatjs/*` imports bare
// (the shell's server binds them to its own: `ssr: 'import'`), and dist/server/entry.mjs, its own
// server — its fragment endpoint (`ssr: 'fragment'`) and its files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { urlOf } from './base.js'
import { entriesOf, packageDir } from './modules.js'
import { duplicateErrors, fromApp, resolveQat } from './singletons.js'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stamp } from '@qatjs/schemas'

export const MODES = ['client', 'server', 'static', 'island']

/** a prerendered page's file in dist/, by its URL path ('/' and '/shop/' are an index.html) */
export const PAGE = (/** @type {string} */ p) => 'server/pages' + (p.endsWith('/') ? p + 'index' : p) + '.html'

/**
 * the route tables of an app (the routes.js convention), as compileRoutes reads them
 * @param {string} root
 * @param {{ routesOf?: (file: string, source: string) => any[] }} [options] `routesOf`: the
 *   compile, when the caller remembers it (compress: its incremental cache)
 */
export async function routeTablesOf(root, { routesOf } = {}) {
  const { compileRoutes } = await import('@qatjs/compiler')
  const read = routesOf ?? ((/** @type {string} */ file, /** @type {string} */ source) => compileRoutes(source, { filename: file }).routes)
  return ['src/routes.js', 'src/routes.ts', 'routes.js']
    .map((f) => join(root, f))
    .filter(existsSync)
    .map((file) => ({ file, routes: read(file, readFileSync(file, 'utf8')) }))
}

/**
 * the default mode (QAT_MODE, for tests and trials; else 'client'): a page's mode is its literal
 * `mode`, else this (routeMode in @qatjs/compiler) — in compress, the server and `qatjs check`
 */
export const defaultMode = () => (MODES.includes(String(process.env.QAT_MODE)) ? String(process.env.QAT_MODE) : 'client')

/**
 * Does any route of the app render on the server? `'later'` when a page also resumes in parts
 * (`resume: [...]`, or island mode): its components then come through @qatjs/resume/later.
 * @param {string} root
 * @param {{ routesOf?: (file: string, source: string) => any[] }} [options] (routeTablesOf's)
 * @returns {Promise<false | true | 'later'>}
 */
export async function needsServer(root, options) {
  const routes = (await routeTablesOf(root, options)).flatMap((t) => t.routes)
  const { routeMode } = await import('@qatjs/compiler')
  const mode = (/** @type {any} */ r) => routeMode(r.mode, defaultMode())
  if (!routes.some((r) => mode(r) !== 'client') && defaultMode() === 'client') return false
  return routes.some((r) => mode(r) === 'island' || (r.resume && mode(r) !== 'client')) || defaultMode() === 'island' ? 'later' : true
}

/** a package that comes with the toolchain (@qatjs/server, @qatjs/resume), as the toolchain itself resolves it */
const here = (/** @type {string} */ spec) => fileURLToPath(import.meta.resolve(spec))
/**
 * …as the app resolves it when the app has it, else the toolchain's own (an app need not depend on
 * either). What these import in turn — `@qatjs/core` — is the app's copy in both cases (D373).
 */
const at = (/** @type {string} */ root, /** @type {string} */ spec) => fromApp(root, spec) ?? here(spec)

/** what a server build resolves differently: browser-only entries to their server versions */
/** a bridge's server entry, when the app has the bridge (it is the app's dependency, not the toolchain's) */
const bridgeAlias = (/** @type {string} */ root, /** @type {string} */ from, /** @type {string} */ to) => {
  try {
    return { [from]: createRequire(join(root, 'package.json')).resolve(to) }
  } catch {
    return {}
  }
}
export function serverAliases(root = process.cwd()) {
  return {
    '@qatjs/resume': at(root, '@qatjs/server/resume'),
    '@qatjs/resume/later': at(root, '@qatjs/server/resume'),
    '@qatjs/resume/delta': at(root, '@qatjs/server/resume'),
    '@qatjs/resume/element': at(root, '@qatjs/server/stubs'),
    '@qatjs/head': at(root, '@qatjs/server/head'),
    '@qatjs/core/element': at(root, '@qatjs/server/element'),
    '@qatjs/core/style': at(root, '@qatjs/server/stubs'),
    '@qatjs/core/portal': at(root, '@qatjs/server/stubs'),
    '@qatjs/server': at(root, '@qatjs/server'),
    '@qatjs/server/node': at(root, '@qatjs/server/node'),
    '@qatjs/server/form': at(root, '@qatjs/server/form'),
    '@qatjs/server/delta': at(root, '@qatjs/server/delta'),
    '@qatjs/server/seeds': at(root, '@qatjs/server/seeds'),
    '@qatjs/server/federate': at(root, '@qatjs/server/federate'),
    '@qatjs/federate': at(root, '@qatjs/server/federate'),
    '@qatjs/server/styles': at(root, '@qatjs/server/styles'),
    // (a bridged component on the server: Vue's own SSR; an Angular one's host, rendered in the browser — Phase 10 B1)
    ...bridgeAlias(root, '@qatjs/bridge-vue/island', '@qatjs/bridge-vue/server'),
    ...bridgeAlias(root, '@qatjs/bridge-angular/island', '@qatjs/bridge-angular/server'),
  }
}
/** `@qatjs/resume` (an entry of it) for the browser's build of the app at `root`: the app's copy, else the toolchain's */
export const resumePath = (/** @type {string} */ entry = '@qatjs/resume', /** @type {string} */ root = process.cwd()) => at(root, entry)

/**
 * Loader number → the client chunk of that module, what it imports, its stylesheets (URLs from
 * `base`: '/' for an app, '' for a remote, whose URLs are relative to its qat.json). A remote's
 * numbers carry its name (`prefix`).
 * @param {{ file: string, loaders?: string[] } | undefined} table
 * @param {any[]} chunks
 * @param {(c: any) => any} cssOf
 */
export function moduleMap(table, chunks, cssOf, base = '/', prefix = '') {
  /** @type {Record<string, { file: string, imports: string[], css: string[] }>} */
  const modules = {}
  const byFile = new Map(chunks.map((c) => [c.fileName, c]))
  const closure = (/** @type {string[]} */ files, out = new Set()) => {
    // (a federated build's shared packages are imports by name, not files of this build)
    for (const f of files) if (!out.has(f) && byFile.has(f)) out.add(f), closure(byFile.get(f)?.imports ?? [], out)
    return out
  }
  for (const [n, spec] of (table?.loaders ?? []).entries()) {
    const id = resolve(dirname(/** @type {any} */ (table).file), spec)
    const c = chunks.find((c) => c.facadeModuleId && resolve(c.facadeModuleId) === id)
    if (!c) continue
    const imports = [...closure(c.imports)]
    // (its stylesheets: its own chunk's and every chunk it imports statically — a component the
    // bundler moved into a shared chunk has its CSS there; without it, the page paints unstyled
    // and shifts when the module loads the sheet)
    const css = [...new Set([c, ...imports.map((f) => byFile.get(f))].map(cssOf).filter((s) => s && !s.entry).map((s) => urlOf(base, s.name)))]
    modules[prefix ? `${prefix}:${n}` : n] = { file: urlOf(base, 'assets/' + c.fileName), imports: imports.map((i) => urlOf(base, 'assets/' + i)), css }
  }
  return modules
}

/** does package `name` have a root module (`import … from name`), as `root` resolves it */
const rootModule = (/** @type {string} */ name, /** @type {string} */ root) => {
  const dir = packageDir(name, root)
  const f = dir && entriesOf(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')))['.']
  return !!f && /\.([cm]?js|[cm]?ts)$/.test(f) && existsSync(join(dir, f))
}

/** the @qatjs/* packages `root` depends on */
const qatDeps = (/** @type {string} */ root) => {
  const pkg = existsSync(join(root, 'package.json')) ? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) : {}
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((d) => d.startsWith('@qatjs/'))
}

/** the adapters' shared run-time module (the runtime env, an edge platform's assets) */
export const RUNTIME = fileURLToPath(new URL('./adapters/runtime.js', import.meta.url))

/**
 * @typedef {{ root: string, routesFile: string, transform: (id: string) => Promise<any>, define: Record<string, string>, plugins?: any[] }} ServerBundle
 */

/**
 * Bundle a server entry (`code`, a virtual module that may import the app's routes file) with the
 * server's resolution: browser-only entries swapped for their server versions, `@qatjs/router` for
 * `@qatjs/router/server`, the app's own files through compress's transform, the app's plugins.
 * `external`: imports the platform provides (`node:async_hooks` under nodejs_compat); `aliases`:
 * a target's own versions of some entries (the edge build's `@qatjs/federate`).
 * @param {ServerBundle & { code: string, dir: string, name: string, platform: 'node' | 'neutral', single?: boolean, fileName?: string, external?: string[], aliases?: Record<string, string> }} o
 */
export async function bundleServer(o) {
  const aliases = { ...serverAliases(o.root), ...o.aliases }
  const ENTRY = '\0qat-server-entry'
  const { rolldown } = await import('rolldown')
  const bundle = await rolldown({
    input: { [o.name]: ENTRY },
    cwd: o.root,
    platform: o.platform,
    ...(o.external ? { external: o.external } : {}),
    plugins: [
      {
        name: 'qat-server',
        async resolveId(/** @type {string} */ id, /** @type {string | undefined} */ importer) {
          if (id === ENTRY) return id
          if (id in aliases) return /** @type {any} */ (aliases)[id]
          // one copy of each @qatjs/* package, the one the app resolves — the entry's imports, the
          // app's, and those of @qatjs/server itself, which may be the toolchain's own install: its
          // `@qatjs/core` was another core than the pages', still on the DOM renderer (D373)
          const spec = id === '@qatjs/router' ? '@qatjs/router/server' : id
          const r = await resolveQat(this, spec, importer, o.root)
          if (r) return r
          if (spec !== id && importer) return this.resolve(spec, importer, { skipSelf: true })
          return null
        },
        async load(/** @type {string} */ id) {
          if (id === ENTRY) return { code: o.code, moduleType: 'js' }
          return o.transform(id)
        },
      },
      // (the app's plugins: virtual modules such as a docs site's content resolve on the server too)
      ...(o.plugins ?? []),
    ],
    transform: { define: o.define },
    resolve: { conditionNames: o.platform === 'node' ? ['node', 'import', 'module', 'style', 'default'] : ['workerd', 'worker', 'edge-light', 'import', 'module', 'style', 'default'], mainFields: ['module', 'main'] },
    // (no `//#region <path>` comments: their paths depend on where the app is, and the build must not)
    experimental: { attachDebugInfo: 'none' },
    logLevel: 'silent',
  })
  const out = await bundle.write({ dir: o.dir, format: 'esm', entryFileNames: o.fileName ?? '[name].mjs', chunkFileNames: '[name]-[hash].mjs', ...(o.single ? { codeSplitting: false } : {}) })
  await bundle.close()
  // (what no resolution made one: a package the app has none of, in two dependencies' own installs)
  const twice = duplicateErrors(out.output.flatMap((/** @type {any} */ c) => c.moduleIds ?? []), o.root, "server's build")
  if (twice.length) throw new Error('qatjs compress: \n' + twice.join('\n'))
  return out
}

/** a federated shell (qat.federate.js with remotes): its server renders them as `remote(…, { ssr })` says */
export const isShell = (/** @type {any} */ fed) => !!(fed && Object.keys(fed.remotes ?? {}).length)

/**
 * What a server entry imports before `@qatjs/server`: the features that plug into it (context.ts
 * `ext`).
 * - A page's `style:` values (`@qatjs/server/styles`, D248), always.
 * - Progressive forms (`@qatjs/server/form`), when the app depends on `@qatjs/form`. They need
 *   AsyncLocalStorage (`node:async_hooks`), so `forms: false` leaves them out (the `edge` target).
 * - For a federated shell: its remotes, what it passes them, and the packages a remote's server
 *   entry may import (`@qatjs/server/federate`, which needs only `fetch`).
 * The node adapter and both edge targets start with it (D207).
 * @param {{ root: string, fed?: any, shellEnv?: Record<string, unknown>, forms: boolean }} o
 */
export function serverPreamble(o) {
  const deps = qatDeps(o.root)
  const forms = o.forms && deps.includes('@qatjs/form')
  // (only a package with a root module: @qatjs/ui is components by copy and stylesheets — Phase 14 C)
  const more = deps.filter((d) => !['@qatjs/load', '@qatjs/router', '@qatjs/head', '@qatjs/resume', '@qatjs/federate', '@qatjs/server', '@qatjs/toolchain', '@qatjs/compiler'].includes(d) && !d.startsWith('@qatjs/bridge-') && rootModule(d, o.root))
  const federation = isShell(o.fed)
    ? `import { configure, share } from '@qatjs/server/federate'
${more.map((d, i) => `import * as __s${i} from ${JSON.stringify(d)}\nshare(${JSON.stringify(d)}, __s${i})`).join('\n')}
configure(${JSON.stringify({ remotes: o.fed.remotes, env: o.shellEnv ?? {} })})
`
    : ''
  // (every server build: a page carries its `style:` values, D248 — a page without any is unchanged)
  return `import '@qatjs/server/styles'\n${forms ? "import '@qatjs/server/form'\n" : ''}${federation}`
}

/**
 * The build the index.html in `outDir` names (`<meta name="qat-version">`, which `qatjs compress`
 * writes for an app with server-rendered routes): a server entry made beside it is stamped with
 * it (`createHandler`'s `build`), so the server knows when the index.html it reads as it starts
 * is another build's. Undefined: none named — the entry compares nothing.
 * @param {string} outDir
 * @returns {Promise<string | undefined>}
 */
export async function shellBuild(outDir) {
  const file = join(outDir, 'index.html')
  return existsSync(file) ? (await import('@qatjs/server')).buildOf(readFileSync(file, 'utf8')) : undefined
}

/**
 * Build dist/server/ for `root`'s app. `compileModule` is compress's own transform for one file
 * (with `resume: true`); `client` describes the client build (chunks, CSS of each chunk). A
 * federated shell (`fed`) renders its remotes as their `remote(…, { ssr })` says. `base` (--base,
 * base.js): an absolute one ('/shop/'); the route table is prefixed with it already.
 *
 * entry.mjs is the node adapter, and what the build itself renders with (`--static`, the edge
 * adapter's pages): besides `handler` it exports `options`, `shell`, `routes`, `entries` and
 * `createHandler`. The other adapters (src/adapters/) start from it.
 * @param {{ root: string, outDir: string, tables: { file: string, loaders?: string[] }[], chunks: any[], cssOf: (c: any) => any, transform: (id: string) => Promise<any>, define: Record<string, string>, plugins?: any[], env?: { names: string[], build: Record<string, unknown> }, log?: ((s: string) => void) | null, fed?: any, shellEnv?: Record<string, unknown>, base?: string }} o
 */
export async function buildServer(o) {
  const { root, outDir, tables, chunks, cssOf, base = '/' } = o
  const serverDir = join(outDir, 'server')
  mkdirSync(join(serverDir, 'pages'), { recursive: true })
  const table = tables.find((t) => t.loaders)
  const modules = moduleMap(table, chunks, cssOf, base)
  const routesFile = table?.file ?? join(root, 'src/routes.js')
  const env = o.env ?? { names: [], build: {} }
  const fed = isShell(o.fed)
  // @qatjs/core/i18n on the server (Phase 9a B4): the catalogs registered before the app's modules run, so
  // a page renders its messages (in the default locale; a locale per request is not a server feature yet)
  const i18n = (await import('./i18n.js')).i18nPrelude(root)
  const build = await shellBuild(outDir)
  // the node adapter: the runtime env from process.env, set before the app's modules run (they
  // are imported after it); `options`, `shell` and `entries` are what a build renders with
  const entry = `${serverPreamble({ root, fed: o.fed, shellEnv: o.shellEnv, forms: true })}import { createHandler } from '@qatjs/server'
import { withDelta } from '@qatjs/server/delta'
import { withSeedCheck } from '@qatjs/server/seeds'
import { withStyles } from '@qatjs/server/styles'
export { createHandler, dumpCache } from '@qatjs/server'
export { entries } from '@qatjs/router/server'
import { listen, serveStatic } from '@qatjs/server/node'
import { fillEnv, setEnv } from ${JSON.stringify(RUNTIME)}
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
const env = setEnv(${JSON.stringify(env)}, process.env)
${i18n}const { default: routes } = await import(${JSON.stringify(routesFile)})
export { routes }
const dist = fileURLToPath(new URL('..', import.meta.url))
const read = (f) => readFileSync(dist + f, 'utf8')
const meta = JSON.parse(read('server/routes.json'))
const page = ${PAGE.toString()}
// (under a base, a file's URL is the base + its path in dist/)
const base = ${JSON.stringify(base)}
const files = serveStatic(dist)
const assets = base === '/' ? files : (request) => {
  const url = new URL(request.url)
  if (!url.pathname.startsWith(base)) return Promise.resolve(null)
  url.pathname = url.pathname.slice(base.length - 1)
  return files(new Request(url, request))
}
// (the shell as built: what the build renders its pages into; the deployment fills #qat-env)
export const shell = read('index.html')
export const options = {
  app: routes,
  template: fillEnv(shell, env),
  // (the build this entry was made with: beside the index.html of another, nothing is rendered here)
  build: ${JSON.stringify(build)},
  modules: meta.modules,
  mode: process.env.QAT_MODE || meta.mode,
  // (cache.json v1 holds the values under entries; v0, unversioned, was the map itself)
  cache: existsSync(dist + 'server/cache.json') ? ((c) => (c.version ? c.entries : c))(JSON.parse(read('server/cache.json'))) : undefined,
  pages: Object.fromEntries((meta.pages ?? []).map((p) => [p, fillEnv(read(page(p)), env)])),
  assets,${fed ? '\n  preload: false, // (the boot injects the import map the modules need)' : ''}
}
// (delta navigation, a warning for pages whose seeds are large, and a page's style: values linked —
// all outside @qatjs/server's entry)
export const handler = withStyles(withSeedCheck(withDelta(createHandler(options), options)), { base: ${JSON.stringify(base)} })
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) listen(handler).then(({ url }) => console.log('qat server on ' + url))
`
  await bundleServer({ root, routesFile, transform: o.transform, define: o.define, plugins: o.plugins, code: entry, dir: serverDir, name: 'entry', platform: 'node' })

  // 'static' routes without params: rendered now; their 'static' loads cached for the server
  const mode = defaultMode()
  const { routeMode } = await import('@qatjs/compiler')
  const statics = tables.flatMap((t) => (/** @type {any} */ (t).routes ?? [])).filter((/** @type {any} */ r) => routeMode(r.mode, mode) === 'static' && !r.params.length && r.path !== '*')
  const meta = { modules, mode, pages: /** @type {string[]} */ ([]) }
  writeFileSync(join(serverDir, 'routes.json'), JSON.stringify(stamp('routes', meta), null, 2))
  if (statics.length || mode === 'static') {
    const mod = await import(pathToFileURL(join(serverDir, 'entry.mjs')).href + '?build=' + Date.now())
    // (pages are rendered into the shell as built: the deployment fills their #qat-env)
    const build = mod.createHandler({ ...mod.options, template: mod.shell, pages: {} })
    for (const r of statics) {
      // (the path the browser asks for: under the base, the route table's own prefix)
      const path = base === '/' ? r.path : base.slice(0, -1) + (r.path === '/' ? '/' : r.path)
      const res = await build(new Request('http://localhost' + path))
      if (res.status !== 200) continue
      writePage(serverDir, path, await res.text())
      meta.pages.push(path)
    }
    writeFileSync(join(serverDir, 'cache.json'), JSON.stringify(stamp('cache', mod.dumpCache())))
    writeFileSync(join(serverDir, 'routes.json'), JSON.stringify(stamp('routes', meta), null, 2))
  }
  o.log?.(`  server: dist/server/entry.mjs (${Object.keys(modules).length} route modules${meta.pages.length ? `, ${meta.pages.length} static pages` : ''}; default mode ${mode})`)
  return { modules, pages: meta.pages, routesFile }
}

/** a prerendered page of the server (dist/server/pages/<path>.html; '/' and '/shop/' are an index.html) */
export function writePage(/** @type {string} */ serverDir, /** @type {string} */ path, /** @type {string} */ html) {
  const file = join(dirname(serverDir), PAGE(path))
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html)
}

/**
 * A federation remote's server half (additions §6.2.0), for each expose with a `server` entry:
 * - `dist/server/<expose>-<hash>.mjs`: the entry as one ES module (its pages inlined), its `qat` and
 *   `@qatjs/*` imports bare, for a shell's server to import (`ssr: 'import'`);
 * - `dist/server/entry.mjs`: the remote's own server — `/__qat/fragment` (`ssr: 'fragment'`) and
 *   its files — `node dist/server/entry.mjs`, or `qatjs preview`.
 * Returns what qat.json says of each such expose: `{ client, server, fragment, modules }`.
 * @param {{ root: string, outDir: string, fed: any, tables: { file: string, loaders?: string[] }[], chunks: any[], cssOf: (c: any) => any, transform: (id: string) => Promise<any>, define: Record<string, string>, client: Record<string, string> }} o
 */
export async function buildRemote(o) {
  const { root, outDir, fed } = o
  const serverDir = join(outDir, 'server')
  mkdirSync(serverDir, { recursive: true })
  const { rolldown } = await import('rolldown')
  const servers = Object.entries(fed.exposes).filter(([, e]) => e && typeof e === 'object' && e.server)
  /** @type {Record<string, any>} */
  const out = {}
  /** @type {Record<string, any>} */
  const modules = {}
  for (const [key, e] of servers) {
    const file = resolve(root, /** @type {any} */ (e).server)
    const table = o.tables.find((t) => t.loaders && resolve(t.file) === file)
    const mods = moduleMap(table, o.chunks, o.cssOf, '', fed.name)
    Object.assign(modules, mods)
    const name = key.slice(2).replace(/[^\w]+/g, '-')
    // (bare: the shell's server binds them to its own instances)
    const bundle = await rolldown({
      input: { [name]: file },
      cwd: root,
      platform: 'node',
      external: (/** @type {string} */ id) => /^(qat|@qatjs\/[\w-]+)(\/|$)/.test(id),
      plugins: [{ name: 'qat-remote-server', load: (/** @type {string} */ id) => o.transform(id) }],
      transform: { define: o.define },
      experimental: { attachDebugInfo: 'none' },
      logLevel: 'silent',
    })
    const w = await bundle.write({ dir: serverDir, format: 'esm', entryFileNames: '[name]-[hash].mjs', codeSplitting: false })
    await bundle.close()
    const chunk = w.output.find((c) => c.type === 'chunk' && c.isEntry)
    out[key] = { client: o.client[key], server: 'server/' + /** @type {any} */ (chunk).fileName, fragment: '__qat/fragment', modules: mods }
  }
  // its own server: the fragment endpoint and its files
  const entry = `${servers.map(([, e], i) => `import __r${i} from ${JSON.stringify(resolve(root, /** @type {any} */ (e).server))}`).join('\n')}
import { fragmentHandler } from '@qatjs/server/federate'
import { listen, serveStatic } from '@qatjs/server/node'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
const dist = fileURLToPath(new URL('..', import.meta.url))
const meta = JSON.parse(readFileSync(dist + 'server/routes.json', 'utf8'))
const fragments = fragmentHandler({ routes: { ${servers.map(([k], i) => `${JSON.stringify(k)}: __r${i}`).join(', ')} }, modules: meta.modules })
// (its server entries are fetched by shells: only this file is private)
const files = serveStatic(dist, (p) => p === '/server/entry.mjs')
export const handler = async (request) => (await fragments(request)) ?? (await files(request)) ?? new Response('Not Found', { status: 404 })
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) listen(handler).then(({ url }) => console.log('qat remote server on ' + url))
`
  // (one file: the rest of dist/server/ is what shells may fetch)
  await bundleServer({ root, routesFile: join(root, 'src/routes.js'), transform: o.transform, define: o.define, code: entry, dir: serverDir, name: 'entry', platform: 'node', single: true })
  writeFileSync(join(serverDir, 'routes.json'), JSON.stringify(stamp('routes', { modules, mode: 'server', pages: [] }), null, 2))
  return out
}
