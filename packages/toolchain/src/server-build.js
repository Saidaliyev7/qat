// `qat compress`, the server half (Phase 7a): when a route renders on the server (`page(p, { mode })`
// other than 'client', or QAT_MODE for tests), the client build is resumable (compiled components
// and the route table go through @qat/resume) and a server build is written next to it:
//
//   dist/server/entry.mjs    the handler `(request) => Promise<Response>`; `node dist/server/entry.mjs` serves dist/
//   dist/server/routes.json  loader number → client module (and its CSS), the default mode, prerendered paths
//   dist/server/pages/       'static' routes without params, rendered at build
//   dist/server/cache.json   'static' load values, filled at build
//
// entry.mjs is the node adapter, and what the build itself renders with (`--static`, the edge
// adapter's pages): the other adapters (src/adapters/) start from it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const MODES = ['client', 'server', 'static', 'island']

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
    '@qat/resume/element': here('@qat/server/stubs'),
    '@qat/head': here('@qat/server/head'),
    'qat/element': here('@qat/server/element'),
    'qat/style': here('@qat/server/stubs'),
    'qat/portal': here('@qat/server/stubs'),
    '@qat/server': here('@qat/server'),
    '@qat/server/node': here('@qat/server/node'),
  }
}
export const resumePath = (/** @type {string} */ entry = '@qat/resume') => here(entry)

/** the adapters' shared run-time module (the runtime env, an edge platform's assets) */
export const RUNTIME = fileURLToPath(new URL('./adapters/runtime.js', import.meta.url))

/**
 * @typedef {{ root: string, routesFile: string, transform: (id: string) => Promise<any>, define: Record<string, string>, plugins?: any[] }} ServerBundle
 */

/**
 * Bundle a server entry (`code`, a virtual module that may import the app's routes file) with the
 * server's resolution: browser-only entries swapped for their server versions, `@qat/router` for
 * `@qat/router/server`, the app's own files through compress's transform, the app's plugins.
 * @param {ServerBundle & { code: string, dir: string, name: string, platform: 'node' | 'neutral', single?: boolean, fileName?: string }} o
 */
export async function bundleServer(o) {
  const aliases = serverAliases()
  const ENTRY = '\0qat-server-entry'
  const { rolldown } = await import('rolldown')
  const bundle = await rolldown({
    input: { [o.name]: ENTRY },
    cwd: o.root,
    platform: o.platform,
    plugins: [
      {
        name: 'qat-server',
        resolveId(/** @type {string} */ id, /** @type {string | undefined} */ importer) {
          if (id === ENTRY) return id
          if (id in aliases) return /** @type {any} */ (aliases)[id]
          // (the entry's own router import resolves as the app's does)
          if (id === '@qat/router/server' && importer === ENTRY) return this.resolve(id, o.routesFile, { skipSelf: true })
          if (id === '@qat/router' && importer) return this.resolve('@qat/router/server', importer, { skipSelf: true })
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
    resolve: { conditionNames: o.platform === 'node' ? ['node', 'import', 'module', 'default'] : ['workerd', 'worker', 'edge-light', 'import', 'module', 'default'], mainFields: ['module', 'main'] },
    logLevel: 'silent',
  })
  const out = await bundle.write({ dir: o.dir, format: 'esm', entryFileNames: o.fileName ?? '[name].mjs', chunkFileNames: '[name]-[hash].mjs', ...(o.single ? { codeSplitting: false } : {}) })
  await bundle.close()
  return out
}

/**
 * Build dist/server/ for `root`'s app. `compileModule` is compress's own transform for one file
 * (with `resume: true`); `client` describes the client build (chunks, CSS of each chunk).
 * @param {{ root: string, outDir: string, tables: { file: string, loaders?: string[] }[], chunks: any[], cssOf: (c: any) => any, transform: (id: string) => Promise<any>, define: Record<string, string>, plugins?: any[], env?: { names: string[], build: Record<string, unknown> }, log?: ((s: string) => void) | null }} o
 */
export async function buildServer(o) {
  const { root, outDir, tables, chunks, cssOf } = o
  const serverDir = join(outDir, 'server')
  mkdirSync(join(serverDir, 'pages'), { recursive: true })
  // loader number → the client chunk of that module, what it imports, its stylesheet
  /** @type {Record<number, { file: string, imports: string[], css: string[] }>} */
  const modules = {}
  const byFile = new Map(chunks.map((c) => [c.fileName, c]))
  const closure = (/** @type {string[]} */ files, out = new Set()) => {
    for (const f of files) if (!out.has(f)) out.add(f), closure(byFile.get(f)?.imports ?? [], out)
    return out
  }
  const table = tables.find((t) => t.loaders)
  for (const [n, spec] of (table?.loaders ?? []).entries()) {
    const id = resolve(dirname(/** @type {any} */ (table).file), spec)
    const c = chunks.find((c) => c.facadeModuleId && resolve(c.facadeModuleId) === id)
    if (!c) continue
    const css = cssOf(c)
    modules[n] = { file: '/assets/' + c.fileName, imports: [...closure(c.imports)].map((i) => '/assets/' + i), css: css && !css.entry ? ['/' + css.name] : [] }
  }
  const routesFile = table?.file ?? join(root, 'src/routes.js')
  const env = o.env ?? { names: [], build: {} }
  // the node adapter: the runtime env from process.env, set before the app's modules run (they
  // are imported after it); `options` and `entries` are what a build renders with
  const entry = `import { createHandler } from '@qat/server'
export { createHandler, dumpCache } from '@qat/server'
export { entries } from '@qat/router/server'
import { listen, serveStatic } from '@qat/server/node'
import { fillEnv, setEnv } from ${JSON.stringify(RUNTIME)}
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
const env = setEnv(${JSON.stringify(env)}, process.env)
const { default: routes } = await import(${JSON.stringify(routesFile)})
export { routes }
const dist = fileURLToPath(new URL('..', import.meta.url))
const read = (f) => readFileSync(dist + f, 'utf8')
const meta = JSON.parse(read('server/routes.json'))
const page = (p) => 'server/pages' + (p === '/' ? '/index' : p) + '.html'
// (the shell as built: what the build renders its pages into; the deployment fills #qat-env)
export const shell = read('index.html')
export const options = {
  app: routes,
  template: fillEnv(shell, env),
  modules: meta.modules,
  mode: process.env.QAT_MODE || meta.mode,
  cache: existsSync(dist + 'server/cache.json') ? JSON.parse(read('server/cache.json')) : undefined,
  pages: Object.fromEntries((meta.pages ?? []).map((p) => [p, fillEnv(read(page(p)), env)])),
  assets: serveStatic(dist),
}
export const handler = createHandler(options)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) listen(handler).then(({ url }) => console.log('qat server on ' + url))
`
  await bundleServer({ root, routesFile, transform: o.transform, define: o.define, plugins: o.plugins, code: entry, dir: serverDir, name: 'entry', platform: 'node' })

  // 'static' routes without params: rendered now; their 'static' loads cached for the server
  const mode = defaultMode()
  const statics = tables.flatMap((t) => (/** @type {any} */ (t).routes ?? [])).filter((/** @type {any} */ r) => (r.mode ?? mode) === 'static' && !r.params.length && r.path !== '*')
  const meta = { modules, mode, pages: /** @type {string[]} */ ([]) }
  writeFileSync(join(serverDir, 'routes.json'), JSON.stringify(meta, null, 2))
  if (statics.length || mode === 'static') {
    const mod = await import(pathToFileURL(join(serverDir, 'entry.mjs')).href + '?build=' + Date.now())
    const build = mod.createHandler({ ...mod.options, template: mod.shell, pages: {} })
    for (const r of statics) {
      const res = await build(new Request('http://localhost' + r.path))
      if (res.status !== 200) continue
      writePage(serverDir, r.path, await res.text())
      meta.pages.push(r.path)
    }
    writeFileSync(join(serverDir, 'cache.json'), JSON.stringify(mod.dumpCache()))
    writeFileSync(join(serverDir, 'routes.json'), JSON.stringify(meta, null, 2))
  }
  o.log?.(`  server: dist/server/entry.mjs (${Object.keys(modules).length} route modules${meta.pages.length ? `, ${meta.pages.length} static pages` : ''}; default mode ${mode})`)
  return { modules, pages: meta.pages, routesFile }
}

/** a prerendered page of the server (dist/server/pages/<path>.html; `/` is index.html) */
export function writePage(/** @type {string} */ serverDir, /** @type {string} */ path, /** @type {string} */ html) {
  const file = join(serverDir, 'pages', (path === '/' ? '/index' : path) + '.html')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html)
}
