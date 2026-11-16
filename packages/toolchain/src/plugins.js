// Plugins (main spec §9: "Rollup-compatible, so most Vite plugins work"). Listed by convention in
// package.json — no config file:
//
//   "qat": { "plugins": ["@tailwindcss/vite", ["unplugin-icons/vite", { "compiler": "raw" }]] }
//
// Each entry is a package (or a path) whose default export is a plugin factory, called with the
// options. What is supported of the Vite plugin API: `apply` (serve | build | function), `enforce`
// (pre | post), `config` and `configResolved` (with a resolved config: root, mode, command, build,
// css, resolve, env, `createResolver`), `configureServer` (a minimal server), `resolveId`, `load`,
// `transform` (functions or `{ handler, filter, order }` with id/code filters), and
// `transformIndexHtml`. The context has `addWatchFile`, `resolve`, `emitFile` (build), `warn`,
// `error`, `meta`. `qatjs compress` hands the same plugins to Rolldown as Rollup plugins; stylesheets
// always go through `css()` here, so CSS plugins (Tailwind) see CSS in dev and in compress alike.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { packageDir } from './modules.js'

/** @type {Record<string, number>} */
const ORDER = { pre: 0, undefined: 1, post: 2 }
const CSS_ID = /\.(css|scss|sass)(\?|$)/

/** a hook as a function plus its filter and order */
const hookOf = (/** @type {any} */ p, /** @type {any} */ name) => {
  const h = p[name]
  if (!h) return null
  return typeof h === 'function' ? { fn: h, filter: null, order: null } : { fn: h.handler, filter: h.filter ?? null, order: h.order ?? null }
}

/** string patterns are globs (`*`, `**`), as in Rollup's createFilter */
const glob = (/** @type {any} */ s) => new RegExp('^' + s.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*') + '$')
const toTest = (/** @type {any} */ x) => (x instanceof RegExp ? (/** @type {any} */ s) => ((x.lastIndex = 0), x.test(s)) : typeof x === 'string' ? ((r) => (/** @type {any} */ s) => r.test(s))(glob(x)) : () => false)
function matches(/** @type {any} */ spec, /** @type {any} */ value) {
  if (!spec) return true
  if (spec instanceof RegExp || typeof spec === 'string' || Array.isArray(spec)) spec = { include: spec }
  const list = (/** @type {any} */ x) => (x == null ? [] : [x].flat()).map(toTest)
  const exclude = list(spec.exclude)
  const include = list(spec.include)
  if (exclude.some((t) => t(value))) return false
  return !include.length || include.some((t) => t(value))
}
/**
 * @param {any} filter
 * @param {string} id
 * @param {string} [code]
 */
const passes = (filter, id, code) => !filter || (matches(filter.id, id) && (code == null || matches(filter.code, code)))

/** resolve like Vite's `createResolver`: relative, absolute, packages (with `exports` conditions and main fields) */
/** @returns {any} */ function resolver(/** @type {string} */ root, /** @type {any} */ opts = {}) {
  const conditions = [...(opts.conditions ?? []).flatMap((/** @type {any} */ c) => c.split('|')), 'browser', 'import', 'module', 'default']
  const extensions = opts.extensions ?? ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json']
  const mainFields = [...(opts.mainFields ?? []), 'module', 'main']
  const file = (/** @type {any} */ f) => [f, ...extensions.map((/** @type {any} */ e) => f + e), ...(opts.tryIndex === false ? [] : extensions.map((/** @type {any} */ e) => join(f, 'index' + e)))].find((x) => existsSync(x) && !isDir(x))
  /** @type {(t: any) => any} */
  const target = (t) => {
    if (typeof t === 'string') return t
    if (Array.isArray(t)) return t.map(target).find(Boolean)
    if (t && typeof t === 'object') for (const c of [...conditions, ...Object.keys(t).filter((k) => !conditions.includes(k) && k !== 'require' && k !== 'types')]) if (c in t && conditions.includes(c)) return target(t[c])
    return null
  }
  return async (/** @type {string} */ id, /** @type {any} */ importer) => {
    id = id.split('?')[0]
    const from = importer ? dirname(importer) : root
    if (id.startsWith('.') || (opts.preferRelative && !id.startsWith('@') && existsSync(join(from, id)))) return file(resolve(from, id))
    if (isAbsolute(id)) return file(id) ?? file(join(root, id))
    const m = /^((?:@[^/]+\/)?[^/]+)(\/.*)?$/.exec(id)
    if (!m) return undefined
    const dir = packageDir(m[1], from) ?? packageDir(m[1], root)
    if (!dir) return undefined
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    const sub = '.' + (m[2] ?? '')
    if (pkg.exports) {
      const ex = typeof pkg.exports === 'string' || Array.isArray(pkg.exports) || !Object.keys(pkg.exports)[0]?.startsWith('.') ? { '.': pkg.exports } : pkg.exports
      const t = target(ex[sub])
      if (t) return file(join(dir, t))
    }
    if (sub === '.') for (const f of mainFields) if (typeof pkg[f] === 'string') return file(join(dir, pkg[f]))
    return file(join(dir, sub))
  }
}
const isDir = (/** @type {any} */ f) => statSync(f).isDirectory()

/** merge a `config` hook's result into the config (objects deeply, the rest replaced) */
function merge(/** @type {any} */ into, /** @type {any} */ from) {
  for (const [k, v] of Object.entries(from ?? {})) into[k] = v && typeof v === 'object' && !Array.isArray(v) && into[k] && typeof into[k] === 'object' ? merge({ ...into[k] }, v) : v
  return into
}

/**
 * The project's plugins for `command` ('serve' in qatjs dev, 'build' in qatjs compress).
 * `onWatch(dep, id)`: a plugin declared that `id`'s output depends on `dep` (addWatchFile).
 */
export async function createPlugins(/** @type {string} */ root, /** @type {any} */ { command, mode, onWatch = null, env = {} }) {
  let specs = []
  try {
    specs = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).qat?.plugins ?? []
  } catch {}
  const req = createRequire(join(root, 'package.json'))
  const loaded = []
  for (const spec of specs) {
    const [name, options] = Array.isArray(spec) ? spec : [spec]
    let path
    try {
      path = name.startsWith('.') ? resolve(root, name) : req.resolve(name)
    } catch {
      path = (await resolver(root, { conditions: ['import'] })(name)) ?? name
    }
    const mod = await import(pathToFileURL(path).href)
    const factory = mod.default ?? mod
    loaded.push(...[typeof factory === 'function' ? await factory(options) : factory].flat(Infinity).filter(Boolean))
  }
  const env0 = { command, mode, isPreview: false, isSsrBuild: false }
  const plugins = loaded.filter((p) => !p.apply || (typeof p.apply === 'function' ? p.apply({}, env0) : p.apply === command)).sort((a, b) => ORDER[a.enforce] - ORDER[b.enforce])

  // the resolved config Vite plugins expect
  /** @type {any} */
  let config = {
    root,
    base: '/',
    mode,
    command,
    isProduction: command === 'build',
    publicDir: join(root, 'public'),
    cacheDir: join(root, 'node_modules/.qat'),
    env: { ...env, BASE_URL: '/', MODE: mode, DEV: command === 'serve', PROD: command === 'build' },
    build: { outDir: 'dist', assetsDir: 'assets', ssr: false, cssMinify: true, minify: true, sourcemap: false, rollupOptions: {} },
    css: { devSourcemap: false },
    resolve: { alias: [], conditions: [], mainFields: ['browser', 'module', 'jsnext:main', 'jsnext'], extensions: ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'], dedupe: [] },
    server: { hmr: command === 'serve' },
    optimizeDeps: {},
    experimental: {},
    logger: { info: console.log, warn: console.warn, warnOnce: console.warn, error: console.error, clearScreen() {}, hasWarned: false },
    plugins,
  }
  for (const p of plugins) if (p.config) config = merge(config, await (hookOf(p, 'config')?.fn.call(null, config, env0) ?? {}))
  config.createResolver = (/** @type {any} */ opts) => {
    const r = resolver(root, { ...config.resolve, ...opts })
    return (/** @type {string} */ id, /** @type {any} */ importer) => r(id, importer)
  }
  for (const p of plugins) await hookOf(p, 'configResolved')?.fn.call(null, config)

  const resolveId = async (/** @type {string} */ id, /** @type {any} */ importer) => {
    for (const p of plugins) {
      const h = hookOf(p, 'resolveId')
      if (!h || !passes(h.filter, id)) continue
      const r = await h.fn.call(context(importer), id, importer, { isEntry: false, attributes: {} })
      if (r != null && r !== false) return typeof r === 'string' ? r : r.id
    }
    return null
  }
  const context = (/** @type {string} */ id) => ({
    meta: { watchMode: command === 'serve', rollupVersion: '4.40.0', framework: 'qat' },
    environment: undefined,
    addWatchFile: (/** @type {any} */ dep) => onWatch?.(dep, id),
    getWatchFiles: () => [],
    resolve: async (/** @type {string} */ spec, importer = id) => {
      const r = (await resolveId(spec, importer)) ?? (await resolver(root, config.resolve)(spec, importer))
      return r ? { id: r, external: false } : null
    },
    emitFile: () => '',
    getModuleInfo: () => null,
    warn: (/** @type {any} */ m) => console.warn(`[${typeof m === 'string' ? m : m.message}]`),
    error: (/** @type {any} */ e) => {
      throw typeof e === 'string' ? new Error(e) : e
    },
    debug() {},
    info() {},
  })
  /**
   * @param {string} name
   * @param {string} value
   * @param {string} id
   * @param {(p: any) => boolean} [keep]
   */
  const run = async (name, value, id, keep = () => true) => {
    let code = value
    let changed = false
    for (const p of plugins) {
      const h = hookOf(p, name)
      if (!h || !keep(p) || !passes(h.filter, id, code)) continue
      const r = await h.fn.call(context(id), code, id, {})
      if (r == null || r === false) continue
      code = typeof r === 'string' ? r : r.code
      changed = true
    }
    return changed ? code : null
  }

  return {
    list: plugins,
    config,
    /** Rollup plugins for Rolldown: Vite-only hooks are inert there; stylesheets are left to css() */
    rollup: plugins.map((p) => {
      const q = { ...p }
      for (const k of ['config', 'configResolved', 'configureServer', 'transformIndexHtml', 'handleHotUpdate', 'hotUpdate', 'apply', 'enforce']) delete q[k]
      const t = hookOf(p, 'transform')
      if (t)
        q.transform = {
          ...(t.order ? { order: t.order } : {}),
          handler(/** @type {string} */ code, /** @type {string} */ id, /** @type {any} */ o) {
            return CSS_ID.test(id) || !passes(t.filter, id, code) ? null : t.fn.call(this, code, id, o)
          },
        }
      return q
    }),
    resolveId,
    /** a module only plugins know (a virtual id) */
    async load(/** @type {string} */ id) {
      for (const p of plugins) {
        const h = hookOf(p, 'load')
        if (!h || !passes(h.filter, id)) continue
        const r = await h.fn.call(context(id), id)
        if (r != null) return typeof r === 'string' ? r : r.code
      }
      return null
    },
    /** JS: `pre` plugins see the source (before the .qx compiler), the others the compiled module */
    transform: (/** @type {string} */ code, /** @type {string} */ id, stage = 'post') => (CSS_ID.test(id) ? null : run('transform', code, id, (/** @type {any} */ p) => (stage === 'pre') === (p.enforce === 'pre'))),
    /** a stylesheet through the transform hooks of the plugins that take CSS ids */
    css: async (/** @type {string} */ text, /** @type {string} */ file) => (await run('transform', text, file)) ?? text,
    async html(/** @type {string} */ html, /** @type {string} */ path) {
      for (const p of plugins) {
        const h = hookOf(p, 'transformIndexHtml')
        if (!h) continue
        const r = await h.fn.call(null, html, { path, filename: join(root, 'index.html') })
        if (typeof r === 'string') html = r
        else if (Array.isArray(r) || r?.tags) html = injectTags(r.html ?? html, r.tags ?? r)
      }
      return html
    },
    /** Vite's `configureServer`, with what plugins commonly touch */
    async configureServer(/** @type {any} */ server) {
      const posts = []
      for (const p of plugins) {
        const r = await hookOf(p, 'configureServer')?.fn.call(null, server)
        if (typeof r === 'function') posts.push(r)
      }
      posts.forEach((f) => f())
    },
  }
}

function injectTags(/** @type {string} */ html, /** @type {any} */ tags) {
  const render = (/** @type {any} */ t) => `<${t.tag}${Object.entries(t.attrs ?? {}).map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${v}"`)).join('')}>${t.children ?? ''}</${t.tag}>`
  for (const t of tags) {
    const where = t.injectTo ?? 'head-prepend'
    const s = render(t)
    if (where === 'head') html = html.replace('</head>', () => s + '</head>')
    else if (where === 'head-prepend') html = html.replace(/<head[^>]*>/, (/** @type {any} */ m) => m + s)
    else if (where === 'body') html = html.replace('</body>', () => s + '</body>')
    else html = html.replace(/<body[^>]*>/, (/** @type {any} */ m) => m + s)
  }
  return html
}
