// `qatjs dev` (main spec §9): a static server with per-file transforms on request, an import map over
// node_modules, `--proxy`, an error overlay with source locations, and HMR (additions §2) over a
// WebSocket. No bundling, no config.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, watch, writeFileSync } from 'node:fs'
import { VUE_FLAGS } from './bridges.js'
import { createServer, request } from 'node:http'
import { createSecureServer } from 'node:http2'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { envBootHTML, loadEnv, writeEnvTypes } from './env.js'
import { bootCode, bootHTML, devManifest, isShared, keyedImports, readFederation, shareKey, sharedPackages, shellEnv } from './federation.js'
import { devFooter, isBridged } from './federation-bridged.js'
import { importMap, moduleFile, scanPackages } from './modules.js'
import { TransformError, createTransformer, diskCache, envPrelude, isModule } from './transform.js'
import { matchRoute, moduleSet, preloadHTML } from './preload.js'
import { createCompilePool } from './compile-pool.js'
import { fileOfURL, urlPathOf } from './paths.js'
import { matchesGlob, writeGlobTypes } from './glob.js'
import { workerModule } from './workers.js'

const debounce = (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
  /** @type {any} */ let t
  return () => (clearTimeout(t), (t = setTimeout(fn, ms)))
}

/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.txt': 'text/plain', '.map': 'application/json' }
const CLIENT = fileURLToPath(new URL('./client/hmr.js', import.meta.url))

/** the devtools drawer's files (`--devtools`): @qatjs/devtools-panel's build, dist/page/ */
export const devtoolsDir = () => join(fileURLToPath(new URL('.', import.meta.resolve('@qatjs/devtools-panel/package.json'))), 'dist', 'page')

/**
 * the HTML a page gets: the import map before any module, then the dev client, then — when the app
 * has it — @qatjs/devtools (Phase 8 §6.3: the action log; before the app, so it sees every
 * registration). `replay` (`qatjs replay`: `{ start, sequence, play }`): the page starts in the
 * `start` snapshot's state, and plays `sequence` once the app is up (unless `play` is false).
 */
export function injectHTML(/** @type {string} */ html, /** @type {any} */ map, /** @type {any} */ { hmr, replay = null, devtools: drawer = false, count = false }) {
  const devtools = !!map.imports?.['@qatjs/devtools']
  // (inside a <script>: `</script>` and `<!--` in the JSON must not end it)
  const json = (/** @type {any} */ v) => JSON.stringify(v).replace(/</g, '\\u003c')
  const restore = replay?.start && devtools ? `\n<script>globalThis.__qat_restore = ${json(replay.start)}</script>` : ''
  const play = replay?.sequence && replay.play !== false && devtools ? `\n<script type="module">import { replayInPage } from '@qatjs/devtools/replay'\naddEventListener('load', () => setTimeout(() => replayInPage(${json({ ...replay.sequence, start: null })}), 300))</script>` : ''
  const head = `<script type="importmap">${JSON.stringify(map)}</script>${hmr ? '\n<script type="module" src="/@qatjs/hmr.js"></script>' : '\n<script type="module" src="/@qatjs/hmr.js?reload"></script>'}${restore}${devtools ? `\n<script type="module">import '@qatjs/devtools'</script>` : ''}${drawer ? '\n<script type="module" src="/@qatjs/devtools/drawer.js"></script>' : ''}${count ? '\n<script type="module" src="/@qatjs/count.js"></script>' : ''}${play}`
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (/** @type {any} */ m) => m + '\n' + head) : head + html
}

/**
 * The devtools' budget table (additions §6.3), from `qatjs budget`: the
 * seam is `budget.js` exporting `budgetPanel({ root, origin })` → `{ rows: { route, build, limit, lcp,
 * inp, cls, target, status, over }[] | null, source, samples, error, warnings }` (rows null before a
 * build), or `budgetTable({ root })` → the rows. The field data comes from package.json#qat.vitals
 * (D207): a path endpoint is read from this server (`origin`; so `--proxy` reaches the app's
 * backend), a file from the project. Without rows, the panel shows the build numbers alone.
 */
async function budgetRows(/** @type {string} */ root, /** @type {string | null} */ origin) {
  /** @type {any} */ let m = null
  try {
    const seam = './budget.js'
    m = await import(/* @vite-ignore */ seam)
  } catch {}
  try {
    if (typeof m?.budgetPanel === 'function') return await m.budgetPanel({ root, origin })
    return { rows: typeof m?.budgetTable === 'function' ? await m.budgetTable({ root }) : null }
  } catch (e) {
    return { rows: null, error: String(/** @type {any} */ (e)?.message ?? e) }
  }
}

/** `--remote payments=http://localhost:5174` (a base URL gets /qat.json) as the env variable federate() reads */
const remoteVars = (/** @type {any} */ remotes) => Object.fromEntries(Object.entries(remotes).map(([n, u]) => ['PUBLIC_QAT_REMOTE_' + n.toUpperCase().replace(/-/g, '_'), /\.json(\?|$)/.test(u) ? u : u.replace(/\/$/, '') + '/qat.json']))

/**
 * a session's counters (count.js), added to `root`/qat.profile.json (profile/v1): the app's own
 * file, written here only
 */
export function addCounts(/** @type {string} */ root, /** @type {any} */ d) {
  const file = join(root, 'qat.profile.json')
  /** @type {any} */ let p = { $schema: 'https://qat.dev/schema/profile/v1.json', version: 1, source: 'dev', routes: { visits: {}, transitions: {} }, components: {}, signals: {} }
  try {
    p = { ...p, ...JSON.parse(readFileSync(file, 'utf8')) }
  } catch {} // (the first session)
  const add = (/** @type {any} */ into, /** @type {any} */ from) => {
    for (const [k, v] of Object.entries(from ?? {})) into[k] = (into[k] ?? 0) + Number(v)
  }
  add((p.routes.visits ??= {}), d.visits)
  add((p.routes.transitions ??= {}), d.transitions)
  for (const [k, v] of Object.entries(d.components ?? {})) {
    const c = (p.components[k] ??= { rendered: 0, visible: 0 })
    c.rendered += Number(/** @type {any} */ (v).rendered) || 0
    c.visible += Number(/** @type {any} */ (v).visible) || 0
  }
  writeFileSync(file, JSON.stringify(p, null, 2) + '\n')
}

/**
 * @param {import('./types').DevOptions} [options]
 * @returns {Promise<import('./types').DevServer>}
 */
export async function dev({ root = process.cwd(), port = 5173, proxy = [], hmr = true, mode = 'development', remotes = {}, shell = null, token = null, https = false, force = false, replay = null, devtools = false, count = false, log = console.log } = {}) {
  const t0 = performance.now()
  root = resolve(root)
  // (--remote overrides win over PUBLIC_QAT_REMOTE_* from the .env files)
  const withRemotes = (/** @type {any} */ e) => (Object.assign(e.client, remoteVars(remotes)), e.names.public.push(...Object.keys(remoteVars(remotes)).filter((k) => !e.names.public.includes(k))), e)
  let env = withRemotes(loadEnv(root, mode, { command: 'serve' }))
  writeEnvTypes(root, env)
  // (policy.d.ts and i18n.d.ts: can() and t() typed, as qatjs check writes them)
  const { loadPolicy, writePolicyTypes } = await import('./policy.js')
  const policy = loadPolicy(root)
  if (policy) writePolicyTypes(root, policy)
  ;(await import('./i18n.js')).writeI18nTypes(root)
  const pkgs = scanPackages(root)
  const map = await importMap(root, pkgs)
  const lint = (() => {
    try {
      return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).qat?.lint
    } catch {}
  })()
  const { createPlugins } = await import('./plugins.js')
  /** @type {any} */ const plugins = await createPlugins(root, { command: 'serve', mode, env: env.client, onWatch: (/** @type {any} */ dep, /** @type {string} */ id) => hot?.depend(dep, id) })
  const { css: processCSS, devImports, preloadsOf } = await import('./css.js')
  // (a package's @import served from /@modules/, as its JavaScript is: 9b B1)
  const stylesheet = async (/** @type {string} */ file) => devImports(await processCSS(readFileSync(file, 'utf8'), file, { root, plugins }))
  /** @type {ReturnType<typeof createCompilePool> | null} */ let pool = null // (started once the server listens)
  // compiled components from earlier runs (--force starts over)
  const disk = diskCache(root)
  if (force) disk.clear()
  const tx = createTransformer({ root, env, hmr, lint, plugins, disk, pool: { compile: (/** @type {string} */ c, /** @type {any} */ o) => pool?.compile(c, o) ?? null } })
  // (13.1: an app with secrets shows them revealed in their own view)
  tx.secrets = await (await import('./secrets.js')).usesSecrets(root)
  const clients = new Set()
  /** @type {any} */ let hot
  // file changes → HMR messages (or full reloads), see hmr.js
  const { createHMR } = await import('./hmr.js')
  hot = createHMR({ root, tx, send: (/** @type {any} */ m) => send(m), hmr, name: () => fed?.name ?? null, decorate: (/** @type {string} */ f, /** @type {string} */ c) => bridgedFooter(f, c), reloadEnv: () => ((env = withRemotes(loadEnv(root, mode, { command: 'serve' }))), writeEnvTypes(root, env), tx.setEnv(env)) })
  const send = (/** @type {any} */ msg) => {
    const data = JSON.stringify(msg)
    for (const c of clients) c.send(data)
  }

  const routes = proxy.map((p) => (typeof p === 'string' ? p.split('=') : [p.path, p.target]))
  /** this server's origin, once it listens (the devtools' budget reads a path endpoint from it) */ let selfOrigin = /** @type {string | null} */ (null)
  let fed = await readFederation(root, env)
  // (a federated party: its shared packages imported by their import-map keys, as a build imports
  // them — one key in dev and in prod, D324; each name stays in the map, at the same URL: one module)
  const fedShared = fed ? sharedPackages(root, fed) : []
  for (const [k, v] of fedShared.length ? Object.entries({ ...map.imports }) : []) if (isShared(fedShared, k.replace(/\/$/, ''))) map.imports[shareKey(k.replace(/\/$/, '')) + (k.endsWith('/') ? '/' : '')] = v
  const keyed = fedShared.length ? (/** @type {string} */ c) => keyedImports(c, (spec) => isShared(fedShared, spec)) : (/** @type {string} */ c) => c
  // (a bridged expose's component registers itself: its next version swaps the mounted ones, B3)
  const bridgedFooter = (/** @type {string} */ file, /** @type {string} */ code) => {
    const exposed = isBridged(fed) ? Object.entries(fed.exposes).find(([, e]) => join(root, String(typeof e === 'string' ? e : /** @type {any} */ (e).file)) === file) : null
    return exposed ? code + (devFooter(fed, exposed[0], code) ?? '') : code
  }
  // the program graph (additions §6.3): .qat/graph.json, each file's part replaced on its transform
  const { devGraph } = await import('./program-graph.js')
  const graph = devGraph(root, { name: fed && !existsSync(join(root, 'index.html')) ? fed.name : null, remotes: Object.keys(fed?.remotes ?? {}), exposes: fed ? Object.fromEntries(Object.entries(fed.exposes ?? {}).map(([k, e]) => [k, String(typeof e === 'string' ? e : /** @type {any} */ (e).file).replace(/^\.\//, '')])) : undefined })
  tx.onProgram = (file, g) => graph.update(file, g)
  /** @type {((path: string) => Promise<any>) | null} */ let prod = null
  const prodViewOf = async () => {
    const [{ prodView }, compiler] = await Promise.all([import('./bundle/dev-view.js'), import('@qatjs/compiler')])
    return prodView({ root, env, compileRoutes: compiler.compileRoutes, compile: async (/** @type {string} */ code, /** @type {any} */ o) => (await pool?.compile(code, o)) ?? compiler.compile(code, o) })
  }
  let boot
  /** @type {any} */ const middlewares = []
  /** @type {any} */ const handler = async (/** @type {any} */ req, /** @type {any} */ res) => {
    // Vite plugins' configureServer middlewares first
    for (const [prefix, fn] of middlewares) {
      if (!req.url?.startsWith(prefix)) continue
      const next = await new Promise((r) => (res.once('finish', () => r(false)), fn(req, res, (/** @type {any} */ e) => r(e ?? true))))
      if (next !== true) return next ? res.writeHead(500).end(String(next)) : undefined
    }
    const url = new URL(req.url ?? '/', 'http://x')
    /** @type {string} */ let path
    try {
      path = decodeURIComponent(url.pathname)
    } catch {
      // (a malformed %-escape names no file — the throw ended the server: the path as written
      // falls back to the page, whose router shows its '*' route)
      path = url.pathname
    }
    // CORS: a federation remote in dev is loaded from the shell's origin — another port of this
    // machine. Any other site gets no permission: with `*`, a page open in the developer's browser
    // read the project's sources and its .env from this server.
    const from = local(req.headers.origin, req.headers.host ?? req.headers[':authority'])
    if (from) res.setHeader('access-control-allow-origin', from), res.setHeader('vary', 'origin')
    const fwd = routes.find(([prefix]) => path.startsWith(prefix))
    if (fwd) return forward(req, res, fwd[1])
    // a dot file of the project is never served (.env, .git, .qat): the server's secrets are not
    // the page's (a proxied path, above, is the backend's own)
    if (/(^|\/)\.(?!well-known(\/|$))/.test(path)) return notFound(res)
    // the app's live hub, server/live.js (12 B2, D313)
    if (path === '/__qat/live' && (await (await import('./live-server.js')).serveLive(root, req, res, `${scheme}://${req.headers.host ?? req.headers[':authority']}`))) return
    // the vault's server copy, server/vault.js — or the developer's own (13.2, D319)
    if (path.startsWith('/__qat/vault/') && (await (await import('./vault-server.js')).serveVault(root, req, res, `${scheme}://${req.headers.host ?? req.headers[':authority']}`, { dev: true }))) return
    try {
      // a remote's dev manifest: per-file exposes, its socket, and its own (non-shared) packages
      if (path === '/qat.json' && (fed = await readFederation(root, env))) {
        const origin = `${scheme}://${req.headers.host ?? req.headers[':authority']}`
        const bridged = isBridged(fed) ? (await import('./federation-bridged.js')).devBridged(root, fed) : null
        return send200(res, '.json', JSON.stringify(devManifest(root, fed, { origin, imports: map.imports, bridged })))
      }
      // a bridged remote's expose in dev: its component behind the bridge, remounted on a change (B3)
      if (path.startsWith('/@qatjs/expose/') && isBridged(fed)) {
        const key = Object.keys(fed.exposes).find((k) => `/@qatjs/expose/${k.slice(2).replace(/[^\w]+/g, '-')}.js` === path)
        if (!key) return notFound(res)
        const e = fed.exposes[key]
        const { devExpose } = await import('./federation-bridged.js')
        return send200(res, '.js', keyed(devExpose(fed, key, '/' + String(typeof e === 'string' ? e : e.file).replace(/^\.\//, ''))))
      }
      // the production view of a route (bundle/dev-view.js): the dev overlay and __qat.explain() ask for it
      if (path === '/@qatjs/prod') {
        try {
          const v = await (prod ??= await prodViewOf())(url.searchParams.get('path') ?? '/')
          return send200(res, '.json', JSON.stringify({ ...v, text: (await import('./bundle/dev-view.js')).viewText(v) }), true)
        } catch (e) {
          return send200(res, '.json', JSON.stringify({ error: String(/** @type {any} */ (e)?.message ?? e) }), true)
        }
      }
      // @qatjs/core/i18n in dev: where each key is written, per locale — the devtools' key overlay links there
      if (path === '/@qatjs/i18n-index') {
        const { catalogs } = await import('@qatjs/language')
        const c = catalogs(root)
        return send200(res, '.json', JSON.stringify(c ? { root, source: c.source, locales: Object.fromEntries([...c.locales].map(([l, cat]) => [l, { file: cat.file, lines: Object.fromEntries(cat.lines) }])) } : null), true)
      }
      // @qatjs/core/i18n in dev (Phase 9a B4): a locale's whole catalog, ICU compiled (no chunks in dev)
      if (path.startsWith('/@qatjs/i18n/') && path.endsWith('.json')) {
        const l = path.slice('/@qatjs/i18n/'.length, -5)
        const dicts = (await import('./bundle/locale.js')).readLocales(root)
        if (!dicts?.[l]) return notFound(res)
        const { compileDictionary } = await import('./icu.js')
        const { stamp } = await import('@qatjs/schemas')
        return send200(res, '.json', JSON.stringify(stamp('messages', { locale: l, messages: compileDictionary(dicts[l]).messages })), true)
      }
      // `--count` (10b B4, D289): the session's counters, added to the app's local profile
      if (count && path === '/@qatjs/count.js') return send200(res, '.js', keyed(readFileSync(join(dirname(CLIENT), 'count.js'), 'utf8')))
      if (count && path === '/@qatjs/count' && req.method === 'POST') {
        // (this machine's pages only: the counters are written to the project's profile)
        if (req.headers.origin && !from) return res.writeHead(403).end()
        let body = ''
        for await (const chunk of req) body += chunk
        addCounts(root, JSON.parse(body || '{}'))
        res.writeHead(204).end()
        return
      }
      // (the dev client too: inside a built shell, whose import map has the keys alone)
      if (path === '/@qatjs/hmr.js') return send200(res, '.js', keyed(readFileSync(CLIENT, 'utf8').replace('__QAT_HMR__', JSON.stringify(hmr && !url.searchParams.has('reload')))))
      // --devtools: the drawer (agent, then the panel when it opens), and the seam for `qatjs budget`
      if (devtools && path.startsWith('/@qatjs/devtools/')) {
        const f = fileOfURL(devtoolsDir(), path.slice('/@qatjs/devtools'.length))
        return f && existsSync(f) ? send200(res, '.js', /\.m?js$/.test(f) ? keyed(readFileSync(f, 'utf8')) : readFileSync(f), true) : notFound(res)
      }
      if (devtools && path === '/@qatjs/budget') return send200(res, '.json', JSON.stringify(await budgetRows(root, selfOrigin)), true)
      if (path.startsWith('/@id/')) {
        const code = await tx.virtual(path.slice(5).replace(/^__x00__/, '\0') + url.search)
        return code == null ? notFound(res) : send200(res, '.js', keyed(code))
      }
      // (a worker's modules: `?worker`, bare specifiers resolved here — a worker has no import map)
      const forWorker = url.searchParams.has('worker') ? (/** @type {string} */ c) => workerModule(keyed(c), map) : keyed
      if (path.startsWith('/@deps/')) {
        // (null: the path leaves the folder — `..%2F..%2F` reached any file of the machine, readable
        // from any page since these answers allow every origin)
        const f = fileOfURL(join(root, 'node_modules/.qat/deps'), path.slice(7))
        if (!f || !existsSync(f) || !statSync(f).isFile()) return notFound(res)
        return send200(res, '.js', forWorker(readFileSync(f, 'utf8')))
      }
      if (path.startsWith('/@modules/')) {
        const f = moduleFile(pkgs, path)
        if (!f || !existsSync(f)) return notFound(res)
        // (a package's stylesheet imported by a module — `import 'pkg/dist/main.css'` — is a JS module
        // that adds it, as an app's own is; Phase 10 B1)
        if (url.searchParams.has('import')) return send200(res, '.js', await importModule(f, path))
        // (a package that ships its sources — @qatjs/ui's `.ts`, `.qx` — transformed as the app's own are)
        if (/\.(ts|tsx|mts|qx)$/.test(f) && isModule(f)) return send200(res, '.js', forWorker((await tx.transform(f)).code), true)
        // (process.env.NODE_ENV: packages written for bundlers read it; pre-bundled ones get it defined, these too)
        return send200(res, extname(f), extname(f) === '.js' || extname(f) === '.mjs' ? forWorker(envPrelude(readFileSync(f, 'utf8').replace(/\bprocess\.env\.NODE_ENV\b/g, '"development"').replace(/\b__VUE_(OPTIONS_API|PROD_DEVTOOLS|PROD_HYDRATION_MISMATCH_DETAILS)__\b/g, (k) => VUE_FLAGS[/** @type {keyof typeof VUE_FLAGS} */ (k)]), env.client, env.runtime)) : readFileSync(f))
      }
      // (null: the path leaves the project — `..`, or `%5C..` on Windows)
      let file = fileOfURL(root, path)
      if (!file) return notFound(res)
      // public/ is served at the root, as `qatjs compress` copies it there
      const pub = fileOfURL(join(root, 'public'), path)
      if (!(existsSync(file) && statSync(file).isFile()) && pub && path !== '/' && path !== '/index.html' && existsSync(pub) && statSync(pub).isFile()) file = pub
      const isFile = existsSync(file) && statSync(file).isFile()
      if (url.searchParams.has('import') && isFile) return send200(res, '.js', hot.versioned(file, await importModule(file, path)))
      if (isFile && isModule(file) && url.searchParams.has('worker')) return send200(res, '.js', workerModule(keyed((await tx.transform(file)).code), map), true)
      if (isFile && isModule(file)) {
        // (the HMR graph reads the module's imports as compiled; the page gets them by their keys)
        const code = bridgedFooter(file, (await tx.transform(file)).code)
        hot.record(file, code)
        return send200(res, '.js', keyed(hot.versioned(file, code)), true)
      }
      if (isFile && /\.(css|scss|sass)$/.test(file)) return hot.sheet(file), send200(res, '.css', await stylesheet(file))
      if (isFile && extname(file) !== '.html') return send200(res, extname(file), readFileSync(file))
      // pages: index.html for anything else (single-page fallback)
      const html = isFile ? file : join(root, 'index.html')
      if (!existsSync(html)) return notFound(res)
      let page = injectHTML(readFileSync(html, 'utf8'), map, { hmr, replay, devtools, count })
      // (a preload of a package's file: served from /@modules/, as its CSS imports are)
      for (const [tag, spec] of preloadsOf(page)) page = page.replace(tag, tag.replace(spec, '/@modules/' + spec))
      // the first page's modules, all asked for at once (a federated shell's own import map comes later: no hints there)
      if (!(fed && Object.keys(fed.remotes).length)) page = preloadHTML(page, await firstPage(page, path))
      // a federated shell: the boot runs before the app's modules (the shared packages are in the map above)
      if (fed && Object.keys(fed.remotes).length) {
        const shared = Object.fromEntries(sharedPackages(root, fed).map((/** @type {any} */ p) => [p.name, { version: p.version, imports: {} }]))
        page = bootHTML(page, { code: (boot ??= await bootCode(root, { env: env.client })), options: { name: fed.name, remotes: fed.remotes, shared, env: shellEnv(fed, env), ...(fed.overrides ? { overrides: fed.overrides } : {}), ...(fed.pin ? { pin: fed.pin } : {}) } })
      }
      // runtime variables in dev: the same bootstrap, filled from the process environment (QAT_PUBLIC_X or PUBLIC_X)
      if (env.runtime.length) {
        /** @type {Record<string, string>} */
        const filled = {}
        for (const k of env.runtime) {
          const v = process.env['QAT_' + k] ?? process.env[k]
          if (v !== undefined && v !== 'runtime') filled[k] = v
        }
        page = envBootHTML(page, env, { filled, loader: !(fed && Object.keys(fed.remotes).length) })
      }
      return send200(res, '.html', await plugins.html(page, path))
    } catch (e) {
      if (e instanceof TransformError) {
        send({ kind: 'error', file: urlPathOf(root, e.file), diagnostics: e.diagnostics })
        // the module reports the error to the overlay and fails, so the previous version stays running
        return send200(res, '.js', `import { overlay } from '/@qatjs/hmr.js'\noverlay(${JSON.stringify({ file: urlPathOf(root, e.file), diagnostics: e.diagnostics })})\nthrow new Error(${JSON.stringify(e.message)})\n`)
      }
      res.writeHead(500, { 'content-type': 'text/plain' }).end(String(/** @type {any} */ (e)?.stack ?? e))
    }
  }
  // --https: HTTP/2, so a first page of hundreds of modules is not six requests at a time
  // (browsers speak HTTP/2 over TLS only); HTTP/1.1 stays on for the HMR socket
  /** @type {any} */ const safe = (/** @type {any} */ req, /** @type {any} */ res) =>
    handler(req, res).catch((/** @type {any} */ e) => {
      // (a request the handler cannot answer is a 500, never the end of the dev server)
      console.error(e)
      res.headersSent || res.writeHead(500, { 'content-type': 'text/plain' })
      res.end('internal error')
    })
  /** @type {any} */ const server = https ? createSecureServer({ ...(await devCertificate(root, https)), allowHTTP1: true }, safe) : createServer(safe)
  const scheme = https ? 'https' : 'http'

  /** the module set of the page at `path`: the entry's static imports, and the route's layouts and page with theirs */
  async function firstPage(/** @type {string} */ html, /** @type {string} */ path) {
    const entries = [...html.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']\/(?!@qatjs\/)([^"']+)["']/g)].map((m) => join(root, m[1]))
    const files = (/** @type {string} */ u) => moduleFile(pkgs, u)
    const code = (/** @type {string} */ f) => tx.cache.get(f)?.result.code ?? null
    let urls = moduleSet(root, entries, map, files, code)
    const routesFile = urls.map((u) => join(root, u)).find((f) => /(^|[\\/])routes\.js$/.test(f))
    if (routesFile) {
      try {
        const { routes } = await tx.transform(routesFile)
        urls = [...new Set([...urls, ...moduleSet(root, matchRoute(routes ?? [], routesFile, path), map, files, code)])]
      } catch {} // (a broken route table shows its error when the browser imports it)
    }
    // compile them now, all at once (the pool's workers in parallel): the browser's requests,
    // which arrive a few at a time, then find each result ready or in flight
    for (const u of urls) if (!u.startsWith('/@')) tx.transform(join(root, u)).catch(() => {})
    return urls
  }

  /** CSS and assets imported from JS */
  async function importModule(/** @type {string} */ file, /** @type {string} */ path) {
    if (/\.(css|scss|sass)$/.test(file)) {
      hot.sheet(file)
      const css = await stylesheet(file)
      return `const id = ${JSON.stringify(path)}\nlet s = document.querySelector(\`style[data-qat-css="\${id}"]\`)\nif (!s) (s = document.createElement('style')), s.setAttribute('data-qat-css', id), document.head.append(s)\ns.textContent = ${JSON.stringify(css)}\nexport default ${JSON.stringify(css)}\n`
    }
    if (file.endsWith('.json')) return `export default ${readFileSync(file, 'utf8')}\n`
    return `export default ${JSON.stringify(path)}\n`
  }

  // import.meta.glob: glob.d.ts follows the app's patterns; a file added or removed re-runs the globs it matches
  const globTypes = debounce(() => void writeGlobTypes(root).catch(() => {}), 50)
  tx.onGlobs = globTypes
  const watcher = watch(root, { recursive: true }, (event, name) => {
    if (!name || /(^|[\\/])(node_modules|\.git|\.qat|dist|test-results)([\\/]|$)/.test(name) || /routes\.d\.ts$|env\.d\.ts$|glob\.d\.ts$|policy\.d\.ts$|i18n\.d\.ts$/.test(name)) return
    if (event === 'rename')
      for (const [f, { result }] of tx.cache)
        if (result.globs?.length && f !== join(root, name) && matchesGlob(result.globs, f, root, join(root, name))) tx.invalidate(f), hot.change(f), globTypes()
    hot.change(join(root, name))
    // (a removed module leaves the graph)
    if (event === 'rename' && !existsSync(join(root, name))) graph.update(join(root, name), null)
  })

  await plugins.configureServer({
    config: plugins.config,
    httpServer: server,
    middlewares: { use: (/** @type {any} */ a, /** @type {any} */ b) => middlewares.push(typeof a === 'string' ? [a, b] : ['/', a]) },
    watcher: { on() {}, add() {}, unwatch() {} },
    ws: { send: (/** @type {any} */ m) => m?.type === 'full-reload' && send({ kind: 'reload' }), on() {} },
    hot: { send: (/** @type {any} */ m) => m?.type === 'full-reload' && send({ kind: 'reload' }), on() {} },
    moduleGraph: { getModulesByFile: () => undefined, getModuleById: () => undefined, invalidateModule() {}, idToModuleMap: new Map() },
    environments: {},
    restart() {},
  })

  // the page's channel (with --no-hmr it only carries reloads and errors)
  const { WebSocketServer } = await import('ws')
  const wss = new WebSocketServer({ noServer: true })
  server.on('upgrade', (/** @type {any} */ req, /** @type {any} */ socket, /** @type {any} */ head) => {
    // (the HMR socket is this machine's pages' too: another site's is refused)
    if (req.headers.origin && !local(req.headers.origin, req.headers.host)) return socket.destroy()
    if (new URL(req.url, 'http://x').pathname === '/__qat/hmr') wss.handleUpgrade(req, socket, head, (c) => wss.emit('connection', c, req))
  })
  // @qatjs/core/sync's relay (12 B1, D312): rooms at /__qat/sync, kept in node_modules/.qat/sync across restarts
  const sync = await import('@qatjs/sync-server')
  // (and the live hub's WebSocket, beside it: @qatjs/core/live/ws, 12 B2)
  sync.attach(server, sync.relay({ store: sync.file(join(root, 'node_modules/.qat/sync')) }), { onJoin: () => true, live: async () => (await import('./live-server.js')).liveHub(root) }) // (this machine's dev server: anyone on it joins)
  wss.on('connection', (c, req) => {
    req.socket.setNoDelay(true)
    clients.add(c)
    c.on('close', () => clients.delete(c))
  })
  await new Promise((r) => server.listen(port, r))
  const ready = performance.now() - t0
  // a large project compiles in worker threads; they start now, off the path to `ready`
  pool = createCompilePool({ files: countComponents(root) })
  const actual = server.address().port
  selfOrigin = `${scheme}://localhost:${actual}`
  log?.(`qatjs dev on ${scheme}://localhost:${actual} (${ready.toFixed(0)} ms${https ? ', HTTP/2' : ''})`)
  // (a dependency not installed: the import map leaves it out and the page is blank, the error in the
  // browser's console only — said here, 14 D Q2)
  if (log)
    import('./deps.js').then(({ missingDeps }) => {
      const missing = missingDeps(root)
      if (missing.length) log(`  not installed: ${missing.join(', ')} — package.json lists ${missing.length === 1 ? 'it' : 'them'}; run npm install (pnpm install)`)
    })
  // package.json#qat.vitals on another origin: said once, as qatjs check and qatjs budget say it (D207)
  if (log)
    import('./budget.js')
      .then(({ checkVitals }) => {
        for (const d of checkVitals(root, { origin: selfOrigin })) log(`  ${d.file}:${d.line}:${d.col} ${d.severity} ${d.code} ${d.message}`)
      })
      .catch(() => {})
  // routes with `mode` other than 'client' render in the browser here: the same app, without the
  // server's first paint (Phase 7; `qatjs compress && qatjs preview` serves them server-rendered)
  if (log)
    import('./server-build.js')
      .then((s) => s.needsServer(root))
      .then((s) => s && log(`  server-rendered routes run client-side in qatjs dev; qatjs compress && qatjs preview renders them on the server`))
      .catch(() => {})
  // --shell: the real shell, with this remote pointed at this server (the shell must accept overrides)
  let shellURL = null
  if (shell) {
    if (!fed) throw new Error('qatjs dev --shell: this app has no qat.federate.js (it is not a remote)')
    const u = new URL(shell)
    const t = token ?? env.client.PUBLIC_QAT_OVERRIDE_TOKEN
    if (!t) throw new Error('qatjs dev --shell needs the shell’s override token: --token <token> or PUBLIC_QAT_OVERRIDE_TOKEN in .env.development')
    u.searchParams.set('__qat_override', t)
    u.searchParams.append('__qat_remote', `${fed.name}=${scheme}://localhost:${actual}/qat.json`)
    shellURL = u.href
    log?.(`shell with ${fed.name} from this server: ${shellURL}`)
  }
  return {
    shellURL,
    url: `${scheme}://localhost:${actual}`,
    port: actual,
    ready,
    server,
    send,
    /** the program graph dev keeps (.qat/graph.json) */
    graph,
    // (and the open streams, a live hub's or a relay socket: a close waits for none of them)
    close: () => (watcher.close(), hot.close(), pool?.close(), graph.flush(), [...clients].forEach((c) => c.terminate()), wss.close(), new Promise((r) => (server.close(r), server.closeAllConnections?.()))),
  }
}

/**
 * The --https certificate: the one given, else node_modules/.qat/dev-cert/{key,cert}.pem, made
 * once with openssl (self-signed for localhost: the browser asks to trust it; `mkcert` writes a
 * trusted one to the same two files).
 * @param {string} root
 * @param {boolean | { key: any, cert: any }} https
 */
async function devCertificate(root, https) {
  if (typeof https === 'object') return https
  const dir = join(root, 'node_modules/.qat/dev-cert')
  const key = join(dir, 'key.pem')
  const cert = join(dir, 'cert.pem')
  if (!existsSync(key) || !existsSync(cert)) {
    mkdirSync(dir, { recursive: true })
    const { execFileSync } = await import('node:child_process')
    try {
      execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', cert, '-days', '365', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' })
    } catch {
      throw new Error(`qatjs dev --https: no certificate in ${dir} and openssl is not available: write key.pem and cert.pem there (mkcert -key-file key.pem -cert-file cert.pem localhost)`)
    }
  }
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

/** `.qx`/`.tsx`/`.jsx` files outside node_modules (the compile pool's size follows it) */
function countComponents(/** @type {string} */ root) {
  let n = 0
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true }))
      if (e.isDirectory()) e.name !== 'node_modules' && e.name !== 'dist' && !e.name.startsWith('.') && walk(join(d, e.name))
      else if (/\.(qx|tsx|jsx)$/.test(e.name)) n++
  }
  try {
    walk(root)
  } catch {}
  return n
}

/**
 * the origin a request may be answered to across origins, or '': this machine's own (localhost,
 * 127.0.0.1, [::1], any port) and the host the request itself names (a phone on the LAN, `--host`)
 */
function local(/** @type {unknown} */ origin, /** @type {unknown} */ host) {
  try {
    const o = new URL(String(origin))
    const name = o.hostname.replace(/^\[|\]$/g, '')
    return name === 'localhost' || name.endsWith('.localhost') || name === '127.0.0.1' || name === '::1' || o.hostname === new URL('http://' + host).hostname ? o.origin : ''
  } catch {
    return ''
  }
}

/**
 * @param {any} res
 * @param {string} ext
 * @param {any} body
 * @param {boolean} [noCache]
 */
function send200(res, ext, body, noCache) {
  // (CORS is the handler's, by the request's origin)
  res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': noCache || ext === '.js' ? 'no-cache' : 'max-age=0' })
  res.end(body)
}
const notFound = (/** @type {any} */ res) => res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')

/** --proxy /api=http://localhost:3000 */
function forward(/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ target) {
  const t = new URL(target)
  // (an HTTP/2 request's pseudo-headers, and HTTP/1-only response headers, do not cross over)
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !k.startsWith(':')))
  const p = request({ hostname: t.hostname, port: t.port, path: req.url, method: req.method, headers: { ...headers, host: t.host } }, (r) => {
    const out = req.httpVersionMajor === 2 ? Object.fromEntries(Object.entries(r.headers).filter(([k]) => !/^(connection|keep-alive|transfer-encoding|upgrade|proxy-connection)$/.test(k))) : r.headers
    res.writeHead(r.statusCode ?? 502, out)
    r.pipe(res)
  })
  p.on('error', (e) => res.writeHead(502, { 'content-type': 'text/plain' }).end('proxy: ' + e.message))
  req.pipe(p)
}
