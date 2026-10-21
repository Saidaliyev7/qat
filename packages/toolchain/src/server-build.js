// `qat compress`, the server half (Phase 7a): when a route renders on the server (`page(p, { mode })`
// other than 'client', or QAT_MODE for tests), the client build is resumable (compiled components
// and the route table go through @qat/resume) and a server build is written next to it:
//
//   dist/server/entry.mjs    the handler `(request) => Promise<Response>`; `node dist/server/entry.mjs` serves dist/
//   dist/server/routes.json  loader number → client module (and its CSS), the default mode, prerendered paths
//   dist/server/pages/       'static' routes without params, rendered at build
//   dist/server/cache.json   'static' load values, filled at build
//
// A federation remote whose qat.federate.js exposes server entries (`{ client, server }`) gets,
// instead (buildRemote): each server entry as one ES module with its `qat`/`@qat/*` imports bare
// (the shell's server binds them to its own: `ssr: 'import'`), and dist/server/entry.mjs, its own
// server — its fragment endpoint (`ssr: 'fragment'`) and its files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { urlOf } from './base.js'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stamp } from '@qat/schemas'

export const MODES = ['client', 'server', 'static', 'island']

/** a prerendered page's file in dist/, by its URL path ('/' and '/shop/' are an index.html) */
const PAGE = (/** @type {string} */ p) => 'server/pages' + (p.endsWith('/') ? p + 'index' : p) + '.html'

/** the route tables of an app (the routes.js convention), as compileRoutes reads them */
export async function routeTablesOf(/** @type {string} */ root) {
  const { compileRoutes } = await import('@qat/compiler')
  return ['src/routes.js', 'src/routes.ts', 'routes.js']
    .map((f) => join(root, f))
    .filter(existsSync)
    .map((file) => ({ file, routes: compileRoutes(readFileSync(file, 'utf8'), { filename: file }).routes }))
}

/** the default mode (QAT_MODE, for tests and trials; else 'client') */
export const defaultMode = () => (MODES.includes(String(process.env.QAT_MODE)) ? String(process.env.QAT_MODE) : 'client')

/**
 * Does any route of the app render on the server? `'later'` when a page also resumes in parts
 * (`resume: [...]`, or island mode): its components then come through @qat/resume/later.
 * @returns {Promise<false | true | 'later'>}
 */
export async function needsServer(/** @type {string} */ root) {
  const routes = (await routeTablesOf(root)).flatMap((t) => t.routes)
  const mode = (/** @type {any} */ r) => r.mode ?? defaultMode()
  if (!routes.some((r) => mode(r) !== 'client') && defaultMode() === 'client') return false
  return routes.some((r) => mode(r) === 'island' || (r.resume && mode(r) !== 'client')) || defaultMode() === 'island' ? 'later' : true
}

const here = (/** @type {string} */ spec) => fileURLToPath(import.meta.resolve(spec))

/** what a server build resolves differently: browser-only entries to their server versions */
export function serverAliases() {
  return {
    '@qat/resume': here('@qat/server/resume'),
    '@qat/resume/later': here('@qat/server/resume'),
    '@qat/resume/delta': here('@qat/server/resume'),
    '@qat/resume/element': here('@qat/server/stubs'),
    '@qat/head': here('@qat/server/head'),
    'qat/element': here('@qat/server/element'),
    'qat/style': here('@qat/server/stubs'),
    'qat/portal': here('@qat/server/stubs'),
    '@qat/server': here('@qat/server'),
    '@qat/server/node': here('@qat/server/node'),
    '@qat/server/form': here('@qat/server/form'),
    '@qat/server/delta': here('@qat/server/delta'),
    '@qat/server/seeds': here('@qat/server/seeds'),
    '@qat/server/federate': here('@qat/server/federate'),
    '@qat/federate': here('@qat/server/federate'),
  }
}
export const resumePath = (/** @type {string} */ entry = '@qat/resume') => here(entry)

/**
 * Loader number → the client chunk of that module, what it imports, its stylesheet (URLs from
 * `base`: '/' for an app, '' for a remote, whose URLs are relative to its qat.json). A remote's
 * numbers carry its name (`prefix`).
 * @param {{ file: string, loaders?: string[] } | undefined} table
 * @param {any[]} chunks
 * @param {(c: any) => any} cssOf
 */
function moduleMap(table, chunks, cssOf, base = '/', prefix = '') {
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
    const css = cssOf(c)
    modules[prefix ? `${prefix}:${n}` : n] = { file: urlOf(base, 'assets/' + c.fileName), imports: [...closure(c.imports)].map((i) => urlOf(base, 'assets/' + i)), css: css && !css.entry ? [urlOf(base, css.name)] : [] }
  }
  return modules
}

/** the @qat/* packages `root` depends on */
const qatDeps = (/** @type {string} */ root) => {
  const pkg = existsSync(join(root, 'package.json')) ? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) : {}
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter((d) => d.startsWith('@qat/'))
}

/**
 * Build dist/server/ for `root`'s app. `compileModule` is compress's own transform for one file
 * (with `resume: true`); `client` describes the client build (chunks, CSS of each chunk). A
 * federated shell (`fed`) renders its remotes as their `remote(…, { ssr })` says. `base` (--base,
 * base.js): an absolute one ('/shop/'); the route table is prefixed with it already.
 * @param {{ root: string, outDir: string, tables: { file: string, loaders?: string[] }[], chunks: any[], cssOf: (c: any) => any, transform: (id: string) => Promise<any>, define: Record<string, string>, log?: ((s: string) => void) | null, fed?: any, shellEnv?: Record<string, unknown>, base?: string }} o
 */
export async function buildServer(o) {
  const { root, outDir, tables, chunks, cssOf, base = '/' } = o
  const serverDir = join(outDir, 'server')
  mkdirSync(join(serverDir, 'pages'), { recursive: true })
  const table = tables.find((t) => t.loaders)
  const modules = moduleMap(table, chunks, cssOf, base)
  const aliases = serverAliases()
  const routesFile = table?.file ?? join(root, 'src/routes.js')
  const ENTRY = '\0qat-server-entry'
  // progressive forms (@qat/server/form): an app using @qat/form answers its forms' native posts
  const deps = qatDeps(root)
  const forms = deps.includes('@qat/form')
  // a federated shell: its remotes, what it passes them, and its packages a remote's server entry may import
  const fed = o.fed && Object.keys(o.fed.remotes ?? {}).length
  const more = deps.filter((d) => !['@qat/load', '@qat/router', '@qat/head', '@qat/resume', '@qat/federate', '@qat/server', '@qat/toolchain', '@qat/compiler'].includes(d) && !d.startsWith('@qat/bridge-'))
  const federation = fed
    ? `import { configure, share } from '@qat/server/federate'
${more.map((d, i) => `import * as __s${i} from ${JSON.stringify(d)}\nshare(${JSON.stringify(d)}, __s${i})`).join('\n')}
configure(${JSON.stringify({ remotes: o.fed.remotes, env: o.shellEnv ?? {} })})
`
    : ''
  const entry = `${forms ? "import '@qat/server/form'\n" : ''}${federation}import routes from ${JSON.stringify(routesFile)}
import { createHandler } from '@qat/server'
import { withDelta } from '@qat/server/delta'
import { withSeedCheck } from '@qat/server/seeds'
export { dumpCache } from '@qat/server'
import { listen, serveStatic } from '@qat/server/node'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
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
const options = {
  app: routes,
  template: read('index.html'),
  modules: meta.modules,
  mode: process.env.QAT_MODE || meta.mode,
  // (cache.json v1 holds the values under entries; v0, unversioned, was the map itself)
  cache: existsSync(dist + 'server/cache.json') ? ((c) => (c.version ? c.entries : c))(JSON.parse(read('server/cache.json'))) : undefined,
  pages: Object.fromEntries((meta.pages ?? []).map((p) => [p, read(page(p))])),
  assets,${fed ? '\n  preload: false, // (the boot injects the import map the modules need)' : ''}
}
// (delta navigation, and a warning for pages whose seeds are large: both outside @qat/server's entry)
export const handler = withSeedCheck(withDelta(createHandler(options), options))
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) listen(handler).then(({ url }) => console.log('qat server on ' + url))
`
  const { rolldown } = await import('rolldown')
  const bundle = await rolldown({
    input: { entry: ENTRY },
    cwd: root,
    platform: 'node',
    plugins: [
      {
        name: 'qat-server',
        resolveId(/** @type {string} */ id, /** @type {string | undefined} */ importer) {
          if (id === ENTRY) return id
          if (id in aliases) return /** @type {any} */ (aliases)[id]
          if (id === '@qat/router' && importer) return this.resolve('@qat/router/server', importer, { skipSelf: true })
          return null
        },
        async load(/** @type {string} */ id) {
          if (id === ENTRY) return { code: entry, moduleType: 'js' }
          return o.transform(id)
        },
      },
    ],
    transform: { define: o.define },
    resolve: { conditionNames: ['node', 'import', 'module', 'default'] },
    logLevel: 'silent',
  })
  await bundle.write({ dir: serverDir, format: 'esm', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' })
  await bundle.close()

  // 'static' routes without params: rendered now; their 'static' loads cached for the server
  const mode = defaultMode()
  const statics = tables.flatMap((t) => (/** @type {any} */ (t).routes ?? [])).filter((/** @type {any} */ r) => (r.mode ?? mode) === 'static' && !r.params.length && r.path !== '*')
  const meta = { modules, mode, pages: /** @type {string[]} */ ([]) }
  writeFileSync(join(serverDir, 'routes.json'), JSON.stringify(stamp('routes', meta), null, 2))
  if (statics.length || mode === 'static') {
    const mod = await import(pathToFileURL(join(serverDir, 'entry.mjs')).href + '?build=' + Date.now())
    for (const r of statics) {
      // (the path the browser asks for: under the base, the route table's own prefix)
      const path = base === '/' ? r.path : base.slice(0, -1) + (r.path === '/' ? '/' : r.path)
      const res = await mod.handler(new Request('http://localhost' + path))
      if (res.status !== 200) continue
      const file = join(outDir, PAGE(path))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, await res.text())
      meta.pages.push(path)
    }
    writeFileSync(join(serverDir, 'cache.json'), JSON.stringify(stamp('cache', mod.dumpCache())))
    writeFileSync(join(serverDir, 'routes.json'), JSON.stringify(stamp('routes', meta), null, 2))
  }
  o.log?.(`  server: dist/server/entry.mjs (${Object.keys(modules).length} route modules${meta.pages.length ? `, ${meta.pages.length} static pages` : ''}; default mode ${mode})`)
  return { modules, pages: meta.pages }
}

/**
 * A federation remote's server half (additions §6.2.0), for each expose with a `server` entry:
 * - `dist/server/<expose>-<hash>.mjs`: the entry as one ES module (its pages inlined), its `qat` and
 *   `@qat/*` imports bare, for a shell's server to import (`ssr: 'import'`);
 * - `dist/server/entry.mjs`: the remote's own server — `/__qat/fragment` (`ssr: 'fragment'`) and
 *   its files — `node dist/server/entry.mjs`, or `qat preview`.
 * Returns what qat.json says of each such expose: `{ client, server, fragment, modules }`.
 * @param {{ root: string, outDir: string, fed: any, tables: { file: string, loaders?: string[] }[], chunks: any[], cssOf: (c: any) => any, transform: (id: string) => Promise<any>, define: Record<string, string>, client: Record<string, string> }} o
 */
export async function buildRemote(o) {
  const { root, outDir, fed } = o
  const serverDir = join(outDir, 'server')
  mkdirSync(serverDir, { recursive: true })
  const { rolldown } = await import('rolldown')
  const aliases = serverAliases()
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
      external: (/** @type {string} */ id) => /^(qat|@qat\/[\w-]+)(\/|$)/.test(id),
      plugins: [{ name: 'qat-remote-server', load: (/** @type {string} */ id) => o.transform(id) }],
      transform: { define: o.define },
      logLevel: 'silent',
    })
    const w = await bundle.write({ dir: serverDir, format: 'esm', entryFileNames: '[name]-[hash].mjs', codeSplitting: false })
    await bundle.close()
    const chunk = w.output.find((c) => c.type === 'chunk' && c.isEntry)
    out[key] = { client: o.client[key], server: 'server/' + /** @type {any} */ (chunk).fileName, fragment: '__qat/fragment', modules: mods }
  }
  // its own server: the fragment endpoint and its files
  const ENTRY = '\0qat-remote-entry'
  const entry = `${servers.map(([, e], i) => `import __r${i} from ${JSON.stringify(resolve(root, /** @type {any} */ (e).server))}`).join('\n')}
import { fragmentHandler } from '@qat/server/federate'
import { listen, serveStatic } from '@qat/server/node'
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
  const bundle = await rolldown({
    input: { entry: ENTRY },
    cwd: root,
    platform: 'node',
    plugins: [
      {
        name: 'qat-remote-entry',
        resolveId(/** @type {string} */ id, /** @type {string | undefined} */ importer) {
          if (id === ENTRY) return id
          if (id in aliases) return /** @type {any} */ (aliases)[id]
          if (id === '@qat/router' && importer) return this.resolve('@qat/router/server', importer, { skipSelf: true })
          return null
        },
        async load(/** @type {string} */ id) {
          if (id === ENTRY) return { code: entry, moduleType: 'js' }
          return o.transform(id)
        },
      },
    ],
    transform: { define: o.define },
    resolve: { conditionNames: ['node', 'import', 'module', 'default'] },
    logLevel: 'silent',
  })
  // (one file: the rest of dist/server/ is what shells may fetch)
  await bundle.write({ dir: serverDir, format: 'esm', entryFileNames: '[name].mjs', codeSplitting: false })
  await bundle.close()
  writeFileSync(join(serverDir, 'routes.json'), JSON.stringify(stamp('routes', { modules }), null, 2))
  return out
}
