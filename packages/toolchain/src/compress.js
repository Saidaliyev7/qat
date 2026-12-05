// `qatjs compress` (main spec §9, Phase 4): the production build on Rolldown. `page()`/`remote()`
// boundaries are dynamic imports, so each becomes a chunk (the hook for `lazy()` is the same);
// qat and @qatjs/* are one shared chunk; minified, content-hashed; CSS extracted per chunk with the
// entry route's CSS inlined into index.html; a modulepreload manifest; dev-only code stripped.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createRequire } from 'node:module'
import { envBootHTML, envManifest, loadEnv } from './env.js'
import { REACT_ISLAND, instrument, reactJSX } from './transform.js'
import { ANGULAR_DEFS, VUE_FLAGS, bridgeReport, bridgesFor, bridgesOf } from './bridges.js'
import { angularJit, isAngularComponent } from './angular.js'
import { AOT_DEFS, angularAot, angularAotPlugin } from './angular-aot.js'
import { intlImports, intlLocales } from './intl.js'
import { addIntegrity, addNonce, auditOf, cspOf } from './secure.js'
import { relativeURL, toURLPath } from './paths.js'
import { duplicateErrors, resolveQat } from './singletons.js'
import { stamp } from '@qatjs/schemas'
import { bootCode, bootHTML, buildShared, compressReact, federateBuilt, keyedExternals, shellEnv, isShared, manifest as fedManifest, readFederation, remoteFrameworks, remoteUses, scanShared, sharedPackages } from './federation.js'
import { baseOf, cssURLs, publicURLs, RELATIVE, routeBase, urlOf } from './base.js'
import { runStatics } from './static-eval.js'
import { staticPropsPlan } from './static-props.js'
import { decisions, readProfile } from './profile.js'
import { autoModes, hasAuto } from './auto-mode.js'
import { analysisText, catalogue, coreSize, decide, fullDefine, trimPlugins, usesFindings } from './units.js'
import { chunking, layoutsOver, verify } from './bundle/graph.js'
import { address, plain } from './bundle/address.js'
import { outputs, writeBundle } from './bundle/output.js'
import { incremental } from './bundle/incremental.js'
import { previousReport, regression, writeProof } from './bundle/gate.js'
import { unitCoster } from './bundle/unit-cost.js'
import { analyzeRoutes } from './bundle/report.js'
import { earlyGraphWorker, graphJob, programOf } from './bundle/program.js'

const hash8 = (/** @type {any} */ s) => createHash('sha256').update(s).digest('base64url').slice(0, 8)
const ASSET = /\.(svg|png|jpe?g|gif|webp|avif|woff2?|ttf|ico|txt)$/

/**
 * `qatjs compress --devtools`: @qatjs/devtools-panel's drawer copied to assets/qat-devtools/ and loaded
 * before the app's first module. Without the flag nothing of the panel or its hooks is in dist/
 * (test: packages/toolchain/test/devtools-compress.test.ts).
 */
async function withDevtools(/** @type {string} */ page, /** @type {string} */ outDir, /** @type {string} */ base) {
  const { devtoolsDir } = await import('./dev.js')
  const from = devtoolsDir()
  const to = join(outDir, 'assets', 'qat-devtools')
  mkdirSync(to, { recursive: true })
  for (const f of readdirSync(from)) writeFileSync(join(to, f), readFileSync(join(from, f)))
  const tag = `<script type="module" src="${urlOf(base, 'assets/qat-devtools/drawer.js')}"></script>`
  return /<script\b[^>]*type=["']module["']/i.test(page) ? page.replace(/<script\b[^>]*type=["']module["']/i, (m) => tag + m) : page.replace(/<\/head>/i, tag + '</head>')
}

/** a stylesheet of index.html of at most this many bytes, minified, is written into the page (D362) */
const INLINE_SHEET = 4096

/** the module scripts and stylesheets of index.html */
function htmlEntries(/** @type {string} */ html) {
  const scripts = [...html.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)["'][^>]*><\/script>/gi)].map((m) => ({ tag: m[0], src: m[1] }))
  const styles = [...html.matchAll(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*href=["']([^"']+)["'][^>]*>/gi)].map((m) => ({ tag: m[0], href: m[1] }))
  return { scripts, styles }
}

/** Node built-ins and the browser packages webpack 4 put in their place (node-libs-browser) */
const NODE_BROWSER = /** @type {Record<string, string>} */ ({
  assert: 'assert',
  buffer: 'buffer',
  events: 'events',
  util: 'util',
  url: 'url',
  punycode: 'punycode',
  querystring: 'querystring-es3',
  string_decoder: 'string_decoder',
  stream: 'stream-browserify',
  path: 'path-browserify',
  os: 'os-browserify',
  crypto: 'crypto-browserify',
  http: 'stream-http',
  https: 'https-browserify',
  zlib: 'browserify-zlib',
  timers: 'timers-browserify',
  tty: 'tty-browserify',
  vm: 'vm-browserify',
  constants: 'constants-browserify',
  process: 'process',
})

/**
 * A file's name as the name of what the build writes: letters, digits, `.`, `_` and `-`, anything
 * else a `-`. A written file's name is its URL — `icon #1.svg` ended at its `#`, and `50% off.svg`
 * was no URL at all: the build showed neither image (D355).
 */
const urlName = (/** @type {string} */ file) => basename(file, extname(file)).replace(/[^\p{L}\p{N}._-]+/gu, '-')

/**
 * @param {import('./types').CompressOptions} [options]
 * @returns {Promise<import('./types').CompressResult>}
 */
export async function compress({ profile = null, root = process.cwd(), out = 'dist', mode = 'production', sourcemap = false, analyze = false, fullCore = false, pwa = false, audience = null, base: givenBase, lib = false, static: prerenderAll = false, site = null, cache: useCache = true, compare, failOn = [], sign = null, report: recording = false, devtools = false, log = console.log } = {}) {
  // --lib: a package of components (ESM, .d.ts, custom-elements.json), lib.js
  if (lib) return /** @type {any} */ ((await import('./lib.js')).compressLib({ root, out, sourcemap: sourcemap || true, log }))
  const t0 = performance.now()
  // (the real path: module ids are real paths, and what the output holds is relative to the app)
  root = existsSync(resolve(root)) ? realpathSync(resolve(root)) : resolve(root)
  const outDir = resolve(root, out, audience ?? '') // (--audience <name>: dist/<name>/)
  // (--base, package.json#qat.base: the path the app is served from; base.js)
  const base = baseOf(root, givenBase)
  // (Angular ahead of time: the app's components in one ngtsc program, packages linked — made on first use, D269)
  const aot = angularAot(root)
  // the incremental cache (node_modules/.qat/compress; --no-cache reads none of it)
  const inc = incremental(root, { read: useCache })
  // (the program graph's worker, loading while the build runs when the build will need it)
  const graphWorker = earlyGraphWorker(inc.cache.dir, useCache)
  // (the report to diff with: --compare, else the last build's, read before this build replaces it)
  const previous = previousReport(outDir, compare, inc.cache.dir)
  const env = loadEnv(root, mode, { command: 'build', base })
  // (QX-POLICY-UNKNOWN on can(): the permissions policy.json declares, @qatjs/policy)
  const policy = (await import('./policy.js')).loadPolicy(root)?.names
  // (qat/ui's language modules the app is configured for, D241)
  const intl = intlLocales(root)
  // (QX-I18N-MISSING-KEY and QX-I18N-BARE-TEXT: the catalogs' keys, @qatjs/core/i18n)
  const i18n = (await import('./i18n.js')).i18nKeys(root)
  const { compile, compileRoutes, checkEnv, moduleGraph, coldStores: cold, versionStores, vaultStores } = await import('@qatjs/compiler')
  // (a store literal saying `cold:` → @qatjs/core/cold, `version:` → @qatjs/store/version: D288, D300)
  const coldStores = (/** @type {string} */ code, /** @type {string} */ file) => { const v = vaultStores(code, file) ?? code; const c = cold(v, file) ?? v; return versionStores(c, file) ?? (c === code ? null : c) }
  const { css: processCSS, finish: finish0, preprocessStyle: preprocess, inlineImports, styleAssets, preloadsOf } = await import('./css.js')
  // (`at`: the stylesheet's directory in dist/, for its public/ URLs under a relative base)
  const finished = inc.memoCSS((/** @type {string} */ text) => finish0(text, root))
  const finishCSS = async (/** @type {string} */ text, at = 'assets/') => cssURLs(await finished(text), base, join(root, 'public'), at)
  const { createPlugins } = await import('./plugins.js')
  const user = await createPlugins(root, { command: 'build', mode, env: env.client })
  // federation (qat.federate.js): exposes are entries too; shared packages stay imports (built apart)
  const fed = await readFederation(root, env)
  if (fed?.framework === 'react') return compressReact(root, fed, { outDir, log, t0 })
  // a Vue or Angular remote qat builds (its runtime shared, B3); one built by its own CLI (`build`)
  if (fed && (fed.framework === 'vue' || fed.framework === 'angular') && !fed.build) return (await import('./federation-bridged.js')).compressFramework(root, fed, { outDir, log, t0 })
  if (fed && fed.framework !== 'qat') return federateBuilt(root, fed, { outDir, log, t0 })
  const shared = fed ? sharedPackages(root, fed) : []
  const html = existsSync(join(root, 'index.html')) ? readFileSync(join(root, 'index.html'), 'utf8') : null
  if (!html && !Object.keys(fed?.exposes ?? {}).length) throw new Error(`qatjs compress: ${root} has no index.html (and no exposes in qat.federate.js)`)
  const { scripts, styles } = html ? htmlEntries(html) : { scripts: [], styles: [] }
  const input = Object.fromEntries(scripts.map((s, i) => [basename(s.src).replace(/\.\w+$/, '') + (i ? i : ''), join(root, s.src)]))
  // (module ids compared with `/` separators: on Windows a plugin's id may use either)
  const pageEntries = new Set(Object.values(input).map((f) => toURLPath(f)))
  const isPage = (/** @type {any} */ c) => c.isEntry && !!c.facadeModuleId && pageEntries.has(toURLPath(c.facadeModuleId))
  const isEntryOf = (/** @type {any} */ c, /** @type {string} */ file) => c.isEntry && !!c.facadeModuleId && toURLPath(c.facadeModuleId) === toURLPath(file)
  for (const [key, e] of Object.entries(fed?.exposes ?? {})) input[key.slice(2).replace(/[^\w]+/g, '-')] = join(root, typeof e === 'string' ? e : e.file)
  const moduleCSS = new Map() // module id → its CSS
  /** @type {Map<string, string>} the sources the build read, by path */ const sourceText = new Map()
  /** @type {Set<string>} sources the build did not read, known not to mention import.meta.glob */ const noGlob = new Set()
  /** @type {Map<string, string | undefined>} module id → what identifies the code its load returned */ const codeKeys = new Map()
  /** @type {{ file: string, routes: any[], loaders?: string[] }[]} */ const routeTables = [] // (route budgets, D133)
  /** @type {Map<string, { key?: string, text: () => string, fresh: boolean }>} each module's program graph, as JSON, and whether this build made it (additions §6.3) */ const programs = new Map()
  /** @type {Map<string, { key?: string }>} the route tables (their graphs are among `programs`) */ const graphTables = new Map()
  /** @type {any} */ const errors = []
  const fail = (/** @type {string} */ file, /** @type {any} */ ds) => errors.push(...ds.map((/** @type {any} */ d) => `${relative(root, file).replaceAll('\\', '/')}:${d.line}:${d.col} ${d.code} ${d.message}`))
  // a route rendered on the server (Phase 7): the client build resumes it, and dist/server/ is built.
  // A federation remote with server entries resumes in its shells' pages: its route numbers carry its name.
  const remoteSSR = !!fed && !html && Object.values(fed.exposes).some((/** @type {any} */ e) => e && typeof e === 'object' && e.server)
  const serverBuild = (html || remoteSSR) && (await import('./server-build.js'))
  // 10b B5, D290: each route table's `mode: 'auto'` routes, decided once (auto-mode.js)
  /** @type {Map<string, ReturnType<typeof autoModes>>} */ const autoOf = new Map()
  const autoFor = (/** @type {string} */ file, /** @type {string} */ src) => {
    if (!hasAuto(src)) return undefined
    if (!autoOf.has(file)) autoOf.set(file, autoModes(root, file))
    return autoOf.get(file)
  }
  const resumable = !!serverBuild && (remoteSSR || (await serverBuild.needsServer(root, { routesOf: (file, src) => inc.compile('route-table', file, src, {}, () => compileRoutes(src, { filename: file, autoModes: autoFor(file, src)?.modes })).routes })))
  // (11b B2, D302: a live build — the app imports @qatjs/core/version/live, or a store says `version:` —
  // is compiled as a recording build is, its `hot` from @qatjs/core/version/live; server-rendered routes too
  // since 12 A1, D310: their wrappers are claimed with the server's nodes, and each module's markup
  // is in versions.json — a switch needs it unchanged)
  const live = !recording && (await import('./versions.js')).liveWanted(root, versionStores)
  // (13.1: an app with secrets shows them revealed in their own view)
  const secrets = await (await import('./secrets.js')).usesSecrets(root)
  /** @type {Map<string, string>} a resumable live build's modules: their templates' hash */ const markup = new Map()
  /** a recording build's options: --report's, or a live build's */
  // (a remote's: its name first, as the shell's page holds its components and the shell's under one
  // registry — 12 A2, D311)
  const hotId = (/** @type {string} */ file) => (fed && !html ? fed.name + ':' : '') + relativeURL(root, file)
  const recorded = (/** @type {string} */ file) => (recording ? { record: relativeURL(root, file) } : live ? { record: hotId(file), hotFrom: '@qatjs/core/version/live' } : {})
  const prefix = remoteSSR ? fed.name : undefined
  if (resumable && base === RELATIVE) throw new Error('qatjs compress: a relative base (./) cannot serve server-rendered routes: the server needs the path (--base /shop/)')

  /**
   * A component's compile, as the build makes it: from the incremental cache by the source's digest
   * or its text (the build's options, and the plan's static props when it has some for the file).
   * @param {string} file @param {{ digest: string, text: string | null }} src @param {any} [staticProps] @param {string[]} [deferred] @param {string[]} [domData]
   * @returns {Promise<import('@qatjs/compiler').CompileResult>}
   */
  const compileQx = async (file, src, staticProps, deferred, domData) => {
    // (this build's own results: the plan's compile of a file, with its source map, is the one the
    // transform then uses — the cache's copy keeps no map, and the core-trimming scan places its
    // findings by it)
    const k = file + (staticProps || deferred || domData ? '\0' + JSON.stringify([staticProps, deferred, domData]) : '')
    const done = thisBuild.get(k)
    if (done) return done
    const r = await compileQxOnce(file, src, staticProps, deferred, domData)
    thisBuild.set(k, r)
    return r
  }
  /** @type {Map<string, import('@qatjs/compiler').CompileResult>} */ const thisBuild = new Map()
  /** @param {string} file @param {{ digest: string, text: string | null }} src @param {any} [staticProps] @param {string[]} [deferred] @param {string[]} [domData] */
  const compileQxOnce = async (file, src, staticProps, deferred, domData) => {
    const text = () => src.text ?? readFileSync(file, 'utf8')
    // 10b B2, D287: a file with static() calls — known by its digest — has them run first (their results
    // are part of what it compiles to, so of its cache key: an import they read may have changed)
    const hasStatics = src.text !== null ? /\bstatic\s*\(/.test(src.text) : inc.bySource('qx-statics', file, src.digest, {}) === true
    if (src.text !== null) inc.rememberSource('qx-statics', file, src.digest, {}, hasStatics)
    /** @type {Record<string, { code: string, value?: unknown }> | undefined} */
    let statics
    if (hasStatics) {
      const pre = await preprocessStyle(text(), file)
      const probe = compile(pre, { filename: file, env: env.names, policy, i18n })
      const found = /** @type {any} */ (probe.meta).statics
      if (found?.length && !probe.diagnostics.some((d) => d.severity === 'error')) {
        const { results, errors } = await runStatics(file, found, { root, cache: { get: (k) => inc.bySource('static', k, k, {}), set: (k, v) => inc.rememberSource('static', k, k, {}, v) } })
        if (errors.length) return { ...probe, diagnostics: [...probe.diagnostics, ...errors.map((e) => /** @type {any} */ ({ file, line: e.line, col: 1, endLine: e.line, endCol: 1, code: e.code, severity: 'error', message: e.message, args: e.args }))] }
        statics = results
      }
    }
    // (the frameworks of what it imports: part of what it compiles to, so of its key — D357)
    const bridges = bridgesFor(inc, file, src)
    const options = { env: env.names, policy, i18n, resume: resumable, program: true, ...(secrets ? { secrets } : {}), ...recorded(file), ...(staticProps ? { staticProps } : {}), ...(deferred ? { deferred } : {}), ...(domData ? { domData } : {}), ...(statics ? { statics } : {}), ...(Object.keys(bridges).length ? { bridges } : {}) }
    /** @type {import('@qatjs/compiler').CompileResult | undefined} */
    let r = src.text === null ? inc.bySource('qx', file, src.digest, options) : undefined
    if (!r) {
      const source = text()
      const pre = await preprocessStyle(source, file)
      r = /** @type {import('@qatjs/compiler').CompileResult} */ (inc.compile('qx', file, pre, options, () => compile(pre, { filename: file, scopeKey: relativeURL(root, file), env: env.names, policy, i18n, extractCss: true, resume: resumable, program: true, secrets, record: options.record, hotFrom: /** @type {any} */ (options).hotFrom, staticProps, deferred, domData, statics, bridges })))
      // (a style with nothing to preprocess: the result depends on the source alone, and a later
      // build finds it by the source's digest)
      const key = inc.keyOf(r)
      if (key && pre === source) inc.rememberSource('qx', file, src.digest, options, { compiled: key })
    }
    // (--sourcemap: the incremental cache keeps no maps, so a cached result — found by the source's
    // digest or, above, by its text — is compiled again for its map. Found by its text it went on
    // without one, and the chunk's map gave the compiled code as the source, D346)
    const again = async () => compile(await preprocessStyle(text(), file), { filename: file, scopeKey: relativeURL(root, file), env: env.names, policy, i18n, extractCss: true, resume: resumable, program: true, secrets, record: options.record, hotFrom: /** @type {any} */ (options).hotFrom, staticProps, deferred, domData, statics, bridges })
    if (sourcemap && !r.map) r = await again()
    // (a result from the cache has no map, and what is read off its code — the core's units, for
    // core.json — would be placed in the compiled code, not in the source: whoever needs the
    // places asks for the map then. Found by the random walk: a module compiled in a build that
    // skipped the scan, scanned in a later one, D348)
    else if (!r.map) Object.defineProperty(r, 'mapLater', { value: async () => (await again()).map, enumerable: false })
    return r
  }
  const qat = {
    name: 'qat',
    /**
     * @this {any}
     * @param {string} id
     * @returns {Promise<any>}
     */
    async load(id) {
      const file = id.split('?')[0]
      if (/\.(css|scss|sass)$/.test(file)) {
        // (its @imports inlined — the theme `qatjs add` says to import from the global CSS — and the files
        // their url()s name emitted, as a linked sheet's are: an @import left among other rules is
        // invalid, Phase 14 C)
        const { css: inlined, assets: urls } = inlineImports(readFileSync(file, 'utf8'), file, root)
        let css = await processCSS(inlined, file, { root, build: true, plugins: user })
        urls.forEach((f, i) => (css = css.replaceAll(`__QAT_ASSET_${i}__`, urlOf(base, emitAsset(f)))))
        moduleCSS.set(file, css)
        // (a JS module: Rolldown takes a .css id for CSS by its extension, and bundles none)
        return { code: 'export default undefined', moduleSideEffects: true, moduleType: 'js' }
      }
      if (ASSET.test(file)) {
        // (named by its content as a stylesheet's url() names it: one file in dist/ for an image a
        // module imports and a sheet shows — they were two, under two hashes, D346)
        const bytes = readFileSync(file)
        /** @type {any} */ const ref = this.emitFile({ type: 'asset', fileName: `${urlName(file)}-${hash8(bytes)}${extname(file)}`, source: bytes })
        return `export default import.meta.ROLLUP_FILE_URL_${ref}`
      }
      // (user plugins' own resolveId/load/transform run in Rolldown; stylesheets go through css())
      const qx = /\.(qx|tsx|jsx)$/.test(file) || /\.qx\.(ts|js)$/.test(file)
      const routes = !qx && /(^|[\\/])routes\.js$/.test(file)
      const js = !qx && !routes && /\.(m?js|ts)$/.test(file) && !file.includes('node_modules')
      if (REACT_ISLAND.test(file) || !(qx || routes || js)) {
        const code = existsSync(file) ? readFileSync(file, 'utf8') : null
        if (code === null) return null
        sourceText.set(toURLPath(file), code) // (glob.d.ts reads the same sources after the build)
        return REACT_ISLAND.test(file) ? { code: await reactJSX(code, file, false), moduleType: 'js' } : null
      }
      // the source, or only its digest when the file has not changed since the build that read it
      // (incremental.js): what it gave is then found by the digest, and the file is not read
      const src = inc.source(file)
      if (!src) return null
      if (src.text !== null) sourceText.set(toURLPath(file), src.text) // (glob.d.ts reads the same sources after the build)
      else if (!src.glob) noGlob.add(toURLPath(file))
      const text = () => src.text ?? readFileSync(file, 'utf8')
      if (qx) {
        // (compiled once: the core-trimming scan pass and the build share it; and kept across
        // builds: the incremental cache, keyed by the source)
        // (--report: a recording build — state, handlers and nodes named by graph id through @qatjs/devtools/hot, §6.3)
        // (10a (f): the props no call site passes a changing value, from the plan made before the build)
        const staticProps = propsPlan.plan.get(file)
        const deferred = propsPlan.deferred.get(file)
        // (10b B1, D286: the route data the seed leaves out, which its element holds on resume)
        const domData = resumable ? propsPlan.dataOmit.get(file) : undefined
        // (compiled once: the core-trimming scan pass and the build share it — and (f)'s plan, for
        // a file the plan gives no static props: the same options, the same cached result)
        /** @type {import('@qatjs/compiler').CompileResult} */
        const r = (staticProps || deferred || domData ? undefined : compiled.get(file)) ?? (await compileQx(file, src, staticProps, deferred, domData))
        compiled.set(file, r)
        const bad = r.diagnostics.filter((d) => d.severity === 'error')
        if (bad.length) return fail(file, bad), 'export {}'
        if (r.css) {
          // (the files its relative url()s name: emitted and named by their content, as a sheet's)
          const { css: held, assets: urls } = styleAssets(r.css, file)
          let css = held
          urls.forEach((f, i) => (css = css.replaceAll(`__QAT_ASSET_${i}__`, urlOf(base, emitAsset(f)))))
          moduleCSS.set(file, css)
        }
        if (live && resumable) markup.set(relativeURL(root, file), createHash('sha256').update((r.code.match(/^const _tpl\$\d+ = .*$/gm) ?? []).join('\n')).digest('hex').slice(0, 12))
        codeKeys.set(id, inc.keyOf(r))
        const frag = programOf(r)
        if (frag) programs.set(file, { key: inc.keyOf(r), text: frag, fresh: !!(/** @type {any} */ (r).programText) })
        // (--sourcemap: the compiler's map under Rolldown's, so a build's maps reach the .qx line)
        return { code: intlImports(r.code, intl), ...(sourcemap && r.map ? { map: /** @type {any} */ (r.map) } : {}), moduleType: 'js' }
      }
      if (routes) {
        const auto = autoFor(file, text())
        const routeOptions = { resume: !!resumable, mode: resumable ? serverBuild.defaultMode() : undefined, base: routeBase(base), prefix, program: true, ...(recording ? { record: relativeURL(root, file) } : {}), ...(auto ? { autoModes: auto.modes } : {}) }
        // (found by the digest: it passed the env check with these names; an audience build strips it first)
        const byDigest = { ...routeOptions, env: env.names }
        let table = src.text === null && !aud ? inc.bySource('routes', file, src.digest, byDigest) : undefined
        if (!table) {
          const code = text()
          const bad = checkEnv(code, file, env.names)
          if (bad.length) return fail(file, bad), 'export {}'
          const stripped = aud ? aud.strip(code, file) : code
          table = inc.compile('routes', file, stripped, routeOptions, () => compileRoutes(stripped, { filename: file, ...routeOptions }))
          const key = inc.keyOf(table)
          if (key && !aud) inc.rememberSource('routes', file, src.digest, byDigest, { compiled: key })
        }
        routeTables.push({ file, routes: table.routes, loaders: table.loaders })
        codeKeys.set(id, inc.keyOf(table))
        const frag = programOf(table)
        if (frag) programs.set(file, { key: inc.keyOf(table), text: frag, fresh: !!(/** @type {any} */ (table).programText) }), graphTables.set(file, { key: inc.keyOf(table) })
        return { code: table.code, moduleType: 'js' }
      }
      // a plain module: its text (kept by its digest, so an unchanged one is not read; it passed the
      // env check with these names)
      // (and its program graph: the compiler's plain-module analysis, kept with the text)
      const known = src.text === null ? inc.bySource('js', file, src.digest, env.names) : undefined
      /** @type {string | undefined} */ let code = known?.text
      if (code === undefined) {
        code = text()
        const bad = checkEnv(code, file, env.names)
        if (bad.length) return fail(file, bad), 'export {}'
      }
      /** @type {string | null | undefined} */ let g = known?.program
      const fresh = g === undefined
      if (g === undefined) {
        const m = moduleGraph(file, code)
        g = m ? JSON.stringify(m) : null
        inc.rememberSource('js', file, src.digest, env.names, { text: code, program: g })
      }
      if (g) programs.set(file, { key: 'js:' + src.digest, text: () => /** @type {string} */ (g), fresh })
      // (a resumable page's entry loads @qatjs/resume before the app's modules)
      // (federated: the shared copy every party resumes with)
      const first = resumable && pageEntries.has(toURLPath(file)) ? `import ${JSON.stringify(fed ? '@qatjs/resume' : serverBuild.resumePath('@qatjs/resume', root))}\n` : ''
      // (an Angular component: compiled ahead of time with the app's others, as the Angular CLI does — D269)
      if (isAngularComponent(file, code)) return { code: await aot.component(file), moduleType: 'js' }
      const moduleType = file.endsWith('.ts') ? 'ts' : 'js'
      // (--report: its stores and signals are told to @qatjs/devtools by graph id, and its awaits carry
      // their events — the app's own modules only: a package's code resolves no @qatjs/devtools)
      const rec = (recording || live) && file.startsWith(root) && !file.includes('node_modules') ? (live ? hotId(file) : relativeURL(root, file)) : ''
      codeKeys.set(id, inc.cache.key('js', moduleType, src.digest, first + (rec && (live ? '\0live' : '\0report')) + intl.join()))
      // (qat/ui's language modules, as for a component: a plain module of the app may read the registry too, D248)
      return { code: first + intlImports(rec ? instrument(code, rec, live ? '@qatjs/core/version/live' : undefined) : code, intl), moduleType }
    },
    // (@qatjs/resume comes with the toolchain: an app need not depend on it; filtered in Rolldown,
    // so other imports do not reach the hook)
    // one copy of each @qatjs/* package, the one the app resolves, whoever imports it: the
    // toolchain's own @qatjs/resume, a library installed above the app (a monorepo's root) — each
    // imported the @qatjs/core beside it, a second core in the page (D373)
    resolveId: {
      filter: { id: /^@qatjs\// },
      /** @this {any} */
      handler(/** @type {string} */ id, /** @type {string | undefined} */ importer) {
        if (resumable && /^@qatjs\/resume(\/|$)/.test(id) && !(fed && isShared(shared, id))) return serverBuild.resumePath(id, root)
        return resolveQat(this, id, importer, root)
      },
    },
    // per chunk: its modules' CSS as one hashed file; a lazy chunk loads its own
    /** @this {any} */
    async renderChunk(/** @type {string} */ code, /** @type {any} */ chunk, /** @type {any} */ _o, /** @type {any} */ meta) {
      // (its modules' CSS, and the stylesheets they import: an imported .css is an empty module,
      // which the bundler leaves out of the chunk, so it is found through its importer)
      const ids = new Set(chunk.moduleIds.flatMap((/** @type {string} */ m) => [m, ...(this.getModuleInfo?.(m)?.importedIds ?? []).filter((/** @type {string} */ i) => /\.(css|scss|sass)(\?|$)/.test(i))]))
      const parts = [...ids].map((m) => [m.split('?')[0], moduleCSS.get(m.split('?')[0])]).filter(([, c]) => c)
      const css = parts.map(([, c]) => c).join('\n')
      if (!css) return null
      // a page's entry and what it imports statically (per-route sets split it into several chunks):
      // their CSS is the first paint's, inlined into index.html; a lazy chunk loads its own
      const first = isPage(chunk) || initialOf(meta?.chunks).has(chunk.fileName)
      // (a sheet that is written is named by what is written — the finished text: for the build's
      // browsers, its public/ URLs under the build's base. Named by the text before that, the
      // build after `--base /az/` with `--base /en/` found "the same file" in dist/ and kept
      // url(/az/…), and a changed browsers list gave other bytes under one immutable name: D351)
      const done = first ? undefined : await finishCSS(css)
      const name = `assets/${chunk.name}-${hash8(done ?? css)}.css`
      // (file names are not final yet here: keyed by the chunk's modules)
      chunkCSS.set(chunkKey(chunk), { name, css, parts, entry: first, done })
      if (first) return null // inlined into index.html
      // next to the chunk (assets/): right on any route, and from another origin (a remote's expose)
      return `(function(h){if(!document.querySelector('link[href="'+h+'"]')){var l=document.createElement('link');l.rel='stylesheet';l.href=h;document.head.append(l)}})(new URL(${JSON.stringify('./' + basename(name))},import.meta.url).href);\n` + code
    },
  }
  // (the facts plugin's reader, from the load hook: see factsPlugin below)
  const loadOnly = qat.load
  let factsLive = false
  qat.load = async function (/** @type {string} */ id) {
    const r = await loadOnly.call(this, id)
    if (factsLive) await facts.loaded(id, r, codeKeys.get(id))
    return r
  }
  const chunkCSS = new Map()
  /** the chunks a page's entry imports statically, transitively (by file name), per render */
  let initial = { of: /** @type {any} */ (null), set: new Set() }
  const initialOf = (/** @type {Record<string, any> | undefined} */ all) => {
    if (!all || initial.of === all) return initial.set
    const set = new Set()
    const walk = (/** @type {string} */ f) => { if (set.has(f) || !all[f]) return; set.add(f); for (const i of all[f].imports ?? []) walk(i) }
    for (const c of Object.values(all)) if (isPage(c)) for (const i of c.imports ?? []) walk(i)
    return (initial = { of: all, set }).set
  }
  /** @type {Map<string, any>} compiled components (their source maps place what the core-trimming scan finds) */
  const compiled = new Map()
  const chunkKey = (/** @type {any} */ c) => c.moduleIds.join('\n')
  const cssOf = (/** @type {any} */ c) => chunkCSS.get(chunkKey(c))

  const preprocessStyle = (/** @type {string} */ code, /** @type {string} */ file) => preprocess(code, file, { root, build: true, plugins: user })
  // 10a (f), D280: cross-component constancy — every call site read before the build (static-props.js)
  // (what the plan reads of each file, through the incremental cache: by its digest, so an unchanged
  // file is neither read nor compiled again — a changed one is read once, the transform shares it)
  const planInfo = (/** @type {string} */ f, /** @type {(text: string) => any} */ compute) => {
    const src = inc.source(f)
    if (!src) return null
    const known = src.text === null ? inc.bySource('props-plan', f, src.digest, {}) : undefined
    if (known !== undefined) return known
    const v = compute(src.text ?? readFileSync(f, 'utf8'))
    inc.rememberSource('props-plan', f, src.digest, {}, v)
    return v
  }
  // (a component's graph, as much of it as the plan reads — its exports, components, sites, values,
  // lazy imports — kept by the file's digest: an unchanged file costs neither a compile nor its whole
  // graph's parse. A changed one: its build compile, which the build then reuses — the plan costs a
  // compile only for the files it gives static props)
  const graphOf = async (/** @type {string} */ f) => {
    const src = inc.source(f)
    if (!src) return null
    const known = src.text === null ? inc.bySource('props-plan-graph', f, src.digest, {}) : undefined
    if (known !== undefined) return known
    const r = await compileQx(f, src)
    if (r.diagnostics.some((d) => d.severity === 'error')) return null
    const p = /** @type {any} */ (r).programText ?? /** @type {any} */ (r).program ?? r.meta?.program
    const g = typeof p === 'string' ? JSON.parse(p) : p
    const part = g && { exports: g.exports, nodes: g.nodes.filter((/** @type {any} */ n) => n.kind === 'component').map((/** @type {any} */ n) => ({ id: n.id, kind: n.kind })), sites: g.sites, values: g.values, imports: g.imports.filter((/** @type {any} */ i) => i.dynamic), ...(g.dataOmit ? { dataOmit: g.dataOmit } : {}) }
    inc.rememberSource('props-plan-graph', f, src.digest, {}, part ?? null)
    return part ?? null
  }
  const propsPlan = await staticPropsPlan(root, { exposes: Object.values(fed?.exposes ?? {}).map((e) => (typeof e === 'string' ? e : e.file)), info: planInfo, graphOf })
  // additions §6.2.1: audience builds, semantic shaking (qat.shake.json), locale-split messages (src/bundle/)
  const aud = audience ? await (await import('./bundle/audience.js')).audienceBuild(root, audience, { compiled, fail }) : null
  const shake = await (await import('./bundle/shake.js')).shakePlan(root, { compiled })
  const locale = await (await import('./bundle/locale.js')).localePlan(root, { compiled })

  // (dist/ is updated in place, --no-cache too: a file already there with the same bytes stays,
  // what this build does not produce goes)
  const files = outputs(outDir)
  /** a package's file a sheet or a preload names: emitted once, named by its content */
  const emitAsset = (/** @type {string} */ f) => {
    const bytes = readFileSync(f)
    const out = `assets/${urlName(f)}-${hash8(bytes)}${extname(f)}`
    // (a module's sheet emits during the bundle, before anything else made dist/assets: a fresh build, 14 C)
    mkdirSync(join(outDir, 'assets'), { recursive: true })
    writeFileSync(join(outDir, out), bytes)
    files.keep(join(outDir, out))
    return out
  }
  // (11b B2: the earlier builds versions.json lists — their chunks stay, their entries follow this one)
  const { entryOf, idOf, liveVariants, migrationsNeeded, readVersions, retainOf, retained, storeShapes, versionsOf } = await import('./versions.js')
  const earlier = readVersions(outDir)
  const keepBuilds = retainOf(root)
  // (a store the kept builds' sessions hold that this build cannot migrate by itself: stopped here)
  const needed = migrationsNeeded(storeShapes(root), earlier ? [earlier.current, ...(earlier.previous ?? [])].slice(0, keepBuilds) : [], live)
  if (needed.length) throw new Error(`qatjs compress: QX-STORE-MIGRATION-NEEDED\n${needed.map((n) => '  ' + n.message).join('\n')}`)
  // (13.1, D318: where every secret flows — a flow to a sink stops the build, before anything is written)
  const leaks = await (await import('./secrets.js')).secretErrors(root)
  if (leaks.length) throw new Error(`qatjs compress: a secret leaves its view\n${leaks.map((l) => '  ' + l).join('\n')}`)
  // (13.2, D319: a vault store's page — index.html may not weaken the policy the build writes)
  const vaultPage = await (await import('./secrets.js')).checkVaultPage(root)
  if (vaultPage.length) throw new Error(`qatjs compress: QX-VAULT-NO-CSP\n${vaultPage.map((d) => `  ${d.file}:${d.line}:${d.col} ${d.message}`).join('\n')}`)
  const vaultApp = (await import('@qatjs/compiler')).usesVault((await import('./secrets.js')).appSources(root))
  const { rolldown } = await import('rolldown')
  // build-time values inlined; runtime ones (and the whole object) read from the page (#qat-env)
  /** @type {Record<string, string>} */
  const define = { 'import.meta.env': env.runtime.length ? 'globalThis.__qat_env' : JSON.stringify(env.client), 'process.env.NODE_ENV': '"production"', ...VUE_FLAGS, ...ANGULAR_DEFS, ...AOT_DEFS } // (a build is production whatever the mode: React's CommonJS reads it; Vue's bundler build reads its flags)
  for (const [k, v] of Object.entries(env.client)) define['import.meta.env.' + k] = JSON.stringify(v)
  for (const k of env.runtime) define['import.meta.env.' + k] = 'globalThis.__qat_env.' + k
  // import.meta.glob and workers (glob.js, workers.js): after compress's own load, in every pass
  const { globPlugin, writeGlobTypes } = await import('./glob.js')
  const workers = (await import('./workers.js')).workerPlugin({ root, outDir, build: (file, format) => buildWorker(file, format) })
  // (the modules these change after the load: their code is no longer what the load's key names)
  /** @type {Set<string>} */ const changedLater = new Set()
  const noting = (/** @type {any} */ p) => ({
    ...p,
    transform: {
      ...p.transform,
      async handler(/** @type {string} */ code, /** @type {string} */ id, /** @type {any} */ meta) {
        const r = await p.transform.handler.call(this, code, id, meta)
        if (r != null) changedLater.add(id)
        return r
      },
    },
  })
  // 10b B3 (D288): a module with a `store({ … cold: true })` uses @qatjs/core/cold's store
  const coldPlugin = { name: 'qat-cold', transform: { handler: (/** @type {string} */ code, /** @type {string} */ id) => (id.includes('node_modules') || !/\b(cold|version|vault)\b/.test(code) ? null : coldStores(code, id.split('?')[0].replace(/\.(qx|vue)$/, '.js'))) } }
  const after = [noting(globPlugin({ root })), noting(workers.plugin), noting(coldPlugin)]
  /** @type {Map<string, { i: number, more: number }>} */ const unresolvedSeen = new Map()
  // (a dependency's Node built-in — PouchDB's `stream` — is its browser package when the app has it
  // installed, as webpack 4 and CRA ≤ 4 did; not installed, the build says which package, 14 D)
  const builtinAlias = /** @type {Record<string, string>} */ ({})
  const installed = (/** @type {string} */ pkg) => {
    try {
      return !!createRequire(join(root, 'package.json')).resolve(pkg + '/package.json')
    } catch {
      return false
    }
  }
  for (const [b, pkg] of Object.entries(NODE_BROWSER)) if (b !== pkg && installed(pkg)) builtinAlias[b] = pkg
  // (and its globals: `process.nextTick`, `Buffer` — the packages', when installed)
  const builtinInject = /** @type {Record<string, string | [string, string]>} */ ({ ...(installed('process') ? { process: 'process' } : {}), ...(installed('buffer') ? { Buffer: ['buffer', 'Buffer'] } : {}) })
  const options = (/** @type {any[]} */ plugins, /** @type {Record<string, string>} */ more = {}) => ({
    input,
    cwd: root,
    // (a federated party: each shared package external, imported by its import-map key, D324)
    plugins: [...(shared.length ? [keyedExternals((id) => isShared(shared, id))] : []), ...user.rollup, ...plugins, angularAotPlugin(aot), ...after],
    platform: /** @type {const} */ ('browser'),
    transform: { define: { ...define, ...more }, ...(Object.keys(builtinInject).length ? { inject: builtinInject } : {}) },
    // ('style': a package's stylesheet is exported under it — Angular Material's themes)
    resolve: { conditionNames: ['browser', 'import', 'module', 'style', 'default'], ...(Object.keys(builtinAlias).length ? { alias: builtinAlias } : {}) },
    // (a bare import nothing resolves — `react` once migrate took it out — is an error: Rolldown
    // leaves it in the output as written and the built app fails in the browser, 14 D HospitalRun)
    logLevel: /** @type {const} */ ('warn'),
    onLog: (/** @type {string} */ _level, /** @type {any} */ l) => {
      if (l.code !== 'UNRESOLVED_IMPORT') return
      const what = l.exporter ?? /"([^"]+)"/.exec(l.message)?.[1] ?? l.message
      const at = l.id ? relative(root, l.id).replaceAll('\\', '/') : '?'
      // (one line a package: its first importer, and how many more)
      const seen = unresolvedSeen.get(what)
      if (seen) return void (errors[seen.i] = errors[seen.i].replace(/(?: \(and \d+ more\))?$/, ` (and ${++seen.more} more)`))
      unresolvedSeen.set(what, { i: errors.length, more: 0 })
      const bare = what.replace(/^node:/, '')
      errors.push(`${at} QX-COMPRESS-UNRESOLVED "${what}" is imported but nothing resolves it: ${NODE_BROWSER[bare] ? `a Node built-in, which the browser has none of — install its browser package: npm i ${NODE_BROWSER[bare]} (the build uses it for "${bare}")` : bare in NODE_BROWSER || /^(fs|child_process|net|tls|dgram|worker_threads)$/.test(bare) ? 'a Node built-in with no browser package: the importing package does not run in a browser' : /^(qat|@qatjs\/[^/]+)/.test(bare) ? `a Qat package the compiled code uses (\`load\` is @qatjs/load, a form @qatjs/form): npm i ${/^(qat|@qatjs\/[^/]+)/.exec(bare)?.[0]}` : 'add it to package.json and install it'}`)
    },
  })

  // a worker: its own entry, one file with what it imports (its own realm: the full core, no shared packages)
  const buildWorker = async (/** @type {string} */ file, /** @type {'esm' | 'iife'} */ format) => {
    const b = await rolldown({ ...options([qat]), input: { worker: file }, external: undefined })
    const r = await b.generate({ format, minify: true, codeSplitting: false })
    await b.close()
    return r.output[0]
  }

  // core trimming (additions §6.2): a first pass reads what every module uses of the runtime; the
  // build then gets the core with only those units. A remote shares the shell's core (its qat.json
  // declares `uses`); a shell's core is the union of its own and every remote's.
  const cat = fullCore ? null : catalogue(root)
  /** @type {import('./units.js').Trim | null} */
  let trim = null
  /** @type {string | undefined} */
  let trimNote
  const units = cat ? trimPlugins(cat, root, compiled) : null
  // (each module's findings, env names and i18n keys: units.js's reader, cached per module)
  const facts = inc.plugin(cat, compiled)
  // (no other plugin loads or transforms a module before the facts are read: compress's load reads
  // them, one hook call per module less; else the facts plugin's transform does)
  const factsInLoad = !user.rollup.some((/** @type {any} */ p) => p.load || p.transform)
  const factsPlugin = () => ((factsLive = factsInLoad), factsInLoad ? { name: facts.name } : { name: facts.name, transform: facts.transform })
  // the last build's trim, when nothing says it cannot hold: the scan pass is skipped, and the
  // build below checks it against this build's findings (a mismatch builds again). Semantic
  // shaking reads its calls in the scan pass: with it, the pass always runs.
  const reuse = cat && units && !fed && !shake && inc.cache.trim?.version === cat.version ? inc.cache.trim : null
  const probed = !!(cat && units && !reuse)
  if (probed && cat && units) {
    const probe = await rolldown(options([units.resolve, qat, factsPlugin(), ...(shake ? [shake.scan] : [])]))
    await probe.generate({ format: 'esm' })
    await probe.close()
    if (errors.length) throw new Error('qatjs compress: \n' + errors.join('\n'))
    chunkCSS.clear()
    routeTables.length = 0
    const findings = inc.findings().findings
    if (fed && shared.length) findings.push(...(await scanShared(root, shared, cat)))
    if (fed && html && Object.keys(fed.remotes).length) {
      const r = await remoteUses(fed.remotes)
      if (r.missing.length) trimNote = `not trimmed: ${r.missing.join('; ')} (every remote's qat.json must be readable at build time)`
      else for (const [name, uses] of Object.entries(r.uses)) findings.push(...usesFindings(uses, `remote ${name} (qat.json)`))
    }
    trim = decide(cat, findings)
    // a remote (no page of its own) builds its shared copy full: whichever party's copy the boot picks serves everyone
    if (trimNote || (fed && !html)) trimNote ??= 'a remote shares the full core (its qat.json declares what it uses)'
  }
  factsLive = false
  if (shake && !(cat && units)) await shake.probe(rolldown, options([qat, shake.scan])), chunkCSS.clear(), (routeTables.length = 0)
  // exact per-route chunk sets (bundle/plan.js) and, outside a federation (whose import map is
  // built at boot), chunks addressed through the import map (bundle/address.js)
  // (a module's size is found by what identifies its code when nothing changed it after the load)
  const codeKeyOf = (/** @type {string} */ id) => (factsInLoad && !aud && !shake && !locale && !changedLater.has(id) ? codeKeys.get(id) : undefined)
  // (a page comes with its layouts — where the browser renders a route, and where it resumes one
  // whole: setup runs again for the layouts and the page alike, D362. Not where a page resumes in
  // parts (`resume: […]`, islands): a part's chunk is loaded alone there, and what a layout shares
  // with it stays a chunk of its own; nor in a remote, whose pages are another app's)
  const chunker = chunking({ root, sizes: /** @type {any} */ (inc.sizes()), cache: inc.cache, codeKeyOf, under: resumable === 'later' || remoteSSR ? undefined : () => layoutsOver(routeTables) })
  const addressed = !fed
  const build = async (/** @type {Record<string, string>} */ flags) => {
    chunkCSS.clear()
    routeTables.length = 0
    // (the facts were read by the scan pass when there was one: the build reads them only without it)
    const bundle = await rolldown(options([...(units ? [units.resolve] : []), qat, ...(probed ? [] : [factsPlugin()]), ...[aud?.plugin, shake?.apply, locale?.plugin].filter(Boolean), chunker.plugin], flags))
    const output = await bundle.generate({
      format: 'esm',
      minify: true,
      sourcemap: sourcemap === 'hidden' ? 'hidden' : !!sourcemap,
      entryFileNames: addressed ? '[name].js' : '[name]-[hash].js',
      chunkFileNames: addressed ? '[name].js' : '[name]-[hash].js',
      assetFileNames: '[name]-[hash][extname]',
      codeSplitting: chunker.codeSplitting,
    })
    await bundle.close()
    // (what no resolution made one: a package the app has none of, in two dependencies' own installs)
    errors.push(...duplicateErrors(output.output.flatMap((/** @type {any} */ c) => c.moduleIds ?? []), root))
    if (errors.length) throw new Error('qatjs compress: \n' + errors.join('\n'))
    return { output: plain(output.output) }
  }
  let result = await build(reuse ? reuse.define : trim && !trimNote ? trim.define : cat ? fullDefine(cat) : {})
  if (reuse && cat) {
    // (remembered by the modules' facts; --analyze lists every finding)
    trim = analyze ? decide(cat, inc.findings().findings) : inc.decision(cat).trim
    if (JSON.stringify(trim.define) !== JSON.stringify(reuse.define)) result = await build(trim.define)
  }
  if (cat && trim && !fed) inc.cache.trim = { version: cat.version, define: trim.define }
  // (after the build: it reads the sources the build read)
  if (await writeGlobTypes(root, { read: (f) => sourceText.get(toURLPath(f)) ?? (noGlob.has(toURLPath(f)) ? '' : readFileSync(f, 'utf8')) })) log?.('  glob.d.ts: import.meta.glob typed')
  // (the chunks are the plan: any difference is said, never silent)
  const unplanned = chunker.state.plan ? verify(chunker.state.plan, result.output.filter((o) => o.type === 'chunk')) : []
  if (unplanned.length) log?.(`qatjs compress: Rolldown's chunks differ from the plan (bundle/plan.js):\n  ${unplanned.join('\n  ')}`)
  const importMap = addressed ? address(result.output, { base: urlOf(base, 'assets/') }).imports : null
  /** @type {Map<string, string>} sha256 of what was written, for proof.json */ const digests = new Map()
  await writeBundle(files, join(outDir, 'assets'), result.output, digests, inc.cache.gzip)

  /** @type {{ fileName: string, name: string, code: string, imports: string[], dynamicImports: string[], moduleIds: string[], facadeModuleId: string | null, isEntry: boolean }[]} */
  const chunks = result.output.filter((o) => o.type === 'chunk')
  locale?.write(outDir)
  // (Node's `process` read by a dependency, with no `process` package to stand for it: undefined in the browser)
  if (!builtinInject.process) {
    const users = chunks.filter((c) => readsProcess(/** @type {any} */ (c).code ?? ''))
    if (users.length) log?.(`  warn QX-COMPRESS-NODE-GLOBAL Node's \`process\` is read by ${users.slice(0, 3).map((c) => c.fileName).join(', ')}${users.length > 3 ? ` and ${users.length - 3} more` : ''}, and the browser has none of it — install it, \`npm i process\`: the build then gives them its browser copy`)
  }
  // the program graph (additions §6.3): dist/graph.json, a slice per route under dist/graph/
  const graph = graphJob({
    root,
    outDir,
    files,
    digests,
    cacheDir: inc.cache.dir,
    useCache,
    modules: programs,
    chunks: html ? chunks.map((c) => ({ fileName: c.fileName, name: c.name, imports: c.imports, facadeModuleId: c.facadeModuleId, page: isPage(c), moduleIds: c.moduleIds })) : null,
    tables: [...graphTables].map(([file, t]) => ({ file, key: t.key })),
    exposes: fed ? Object.fromEntries(Object.entries(fed.exposes).map(([k, e]) => [k, relativeURL(root, join(root, typeof e === 'string' ? e : e.file))])) : undefined,
    name: fed && !html ? fed.name : null,
    remotes: Object.keys(fed?.remotes ?? {}),
    worker: graphWorker,
  })

  // (an entry chunk's CSS is inlined into index.html, not written)
  for (const { name, done } of [...chunkCSS.values()].filter((c) => !c.entry)) files.write(join(outDir, name), done)
  // (what an earlier build left in assets/ goes before the integrity map lists the files — but the
  // chunks of the builds versions.json keeps: a session opened on one of them still loads its own)
  const ownChunks = [...files.kept].filter((p) => p.startsWith('assets/') && !p.startsWith('assets/live/') && /\.(js|css)$/.test(p))
  // (with its source map, when the build that wrote it made one)
  for (const p of retained(earlier, keepBuilds)) for (const f of [p, p + '.map']) if (!files.kept.has(f) && existsSync(join(outDir, f))) files.keepPath(f)
  // (a live build: its chunks written again for each kept build, to switch into a page running it — D302)
  const keptBuilds = earlier ? [earlier.current, ...(earlier.previous ?? [])].filter((e) => e.id !== idOf(ownChunks)).slice(0, keepBuilds) : []
  const variants = live ? liveVariants({ outDir, own: ownChunks, earlier: keptBuilds, write: (p, d) => files.write(join(outDir, p), d) }) : {}
  files.prune(join(outDir, 'assets'))
  // (the app reads which build it runs from the page when it uses @qatjs/core/version)
  const versionId = idOf(ownChunks)
  // (a federation shell's @qatjs/core/version is a shared module, not one of its chunks: the app's imports
  // say it — Phase 14 C)
  const usesVersion = live || (!!(html && fed) && Object.values((await import('./secrets.js')).appSources(root)).some((c) => /['"]@qatjs\/core\/version(\/live)?['"]/.test(c))) || ownChunks.some((p) => p.endsWith('.js') && readFileSync(join(outDir, p), 'utf8').includes('meta[name=qat-version]'))

  // the server's own transform: the same compile, CSS and assets left to the client build
  // (with the client's static props, 10a (f): what a static prop writes, the server writes as the
  // client resumes it — a range the client would not claim would put its later nodes out of step)
  const transform = async (/** @type {string} */ id) => {
    const file = id.split('?')[0]
    if (/\.(css|scss|sass)$/.test(file) || ASSET.test(file)) return { code: 'export default undefined', moduleType: 'js' }
    if (!existsSync(file) || !resolve(file).startsWith(root) || file.includes('node_modules')) return null
    let code = readFileSync(file, 'utf8')
    if (/\.(qx|tsx|jsx)$/.test(file) || /\.qx\.(ts|js)$/.test(file)) {
      const pre = await preprocessStyle(code, file)
      // (a recording or live build's client keeps a never-written state a signal, and a derived one: the
      // server makes the same markup — folded into text here, a hole there, and the browser would make
      // the whole element again — 14 C)
      const same = recording || live ? { optimize: { constState: false, inlineDerived: false } } : {}
      // (and an app with secrets compiles its view sinks through reveal() on both sides: without it
      // here, a prop the client reads through reveal() was static on the server — the Button's
      // iconEnd, no range there, one in the browser, which took the next branch's marker: 14, admin)
      const opts = { filename: file, scopeKey: relativeURL(root, file), env: env.names, extractCss: true, resume: /** @type {const} */ ('later'), staticProps: propsPlan.plan.get(file), deferred: propsPlan.deferred.get(file), bridges: bridgesOf(file, code), secrets, ...same }
      // (static() as the client's build has it, 10b B2: the markup the browser resumes)
      let r = compile(pre, opts)
      const found = /** @type {any} */ (r.meta).statics
      if (found?.length) r = compile(pre, { ...opts, statics: (await runStatics(file, found, { root })).results })
      code = r.code
    }
    else if (/(^|[\\/])routes\.js$/.test(file)) code = compileRoutes(aud ? aud.strip(code, file) : code, { filename: file, resume: true, speculate: false, mode: /** @type {any} */ (serverBuild).defaultMode(), base: routeBase(base), prefix, seedOmit: (spec) => propsPlan.dataOmit.get(resolve(dirname(file), spec)), autoModes: autoFor(file, code)?.modes }).code
    else if (isAngularComponent(file, code)) return { code: await angularJit(code, file, root), moduleType: 'js' }
    else if (file.endsWith('.ts')) return { code: coldStores(code, file) ?? code, moduleType: 'ts' }
    else if (!/\.(m?js)$/.test(file)) return null
    return { code: coldStores(code, file.replace(/\.(qx|tsx|jsx)$/, '.js')) ?? code, moduleType: 'js' }
  }

  // federation: the shared packages, built once; qat.json
  // (whenever the shared packages were left out of the bundle, the page needs the import map the
  // boot builds: a shell with no remotes yet, as `qatjs init --shell` writes it, too)
  const boot = html && fed && shared.length
  /** @type {Record<string, any>} */
  let sharedFiles = {}
  if (fed) {
    sharedFiles = await buildShared(root, shared, outDir, { units: cat ? { cat, trim: trim && !trimNote ? trim : null } : null })
    /** @type {Record<string, any>} */
    const exposes = {}
    for (const [key, e] of Object.entries(fed.exposes)) {
      const c = chunks.find((c) => isEntryOf(c, join(root, typeof e === 'string' ? e : e.file)))
      if (!c) throw new Error(`qatjs federate: expose ${key} was not built`)
      exposes[key] = typeof e === 'string' ? 'assets/' + c.fileName : { ...e, file: 'assets/' + c.fileName }
    }
    // server entries (`{ client, server }`): one module each for shells' servers, and the remote's own server
    if (remoteSSR && serverBuild) Object.assign(exposes, await serverBuild.buildRemote({ root, outDir, fed, tables: routeTables, chunks, cssOf, transform, define, client: Object.fromEntries(Object.entries(exposes).map(([k, e]) => [k, typeof e === 'string' ? e : e.file])) }))
    writeFileSync(join(outDir, 'qat.json'), JSON.stringify(fedManifest(fed, { exposes, shared: sharedFiles, uses: trim?.uses }), null, 2))
  }

  // index.html: hashed entry, modulepreload for what it imports, the entry route's CSS inlined, global sheets hashed
  let page = html ?? ''
  /** @type {Record<string, any>} */
  const manifest = {}
  // (a module outside the app — a package's, as a lazily loaded @qatjs/ui/intl/az.js — by its package and
  // its path in it: a path from the app would differ with where the app is, D284)
  const keyOf = (/** @type {string} */ file) => {
    const rel = relativeURL(root, file)
    if (!rel.startsWith('../')) return rel
    for (let d = dirname(file); dirname(d) !== d; d = dirname(d)) {
      const pj = join(d, 'package.json')
      const name = existsSync(pj) ? JSON.parse(readFileSync(pj, 'utf8')).name : null
      if (name) return `${name}/${toURLPath(relative(d, file))}`
    }
    return rel
  }
  for (const c of chunks) manifest[c.facadeModuleId ? keyOf(c.facadeModuleId) : c.fileName] = { file: 'assets/' + c.fileName, imports: c.imports.map((i) => 'assets/' + i), dynamicImports: c.dynamicImports.map((i) => 'assets/' + i), css: cssOf(c)?.entry ? 'inline' : cssOf(c)?.name }
  const builtWorkers = await workers.list()
  for (const w of builtWorkers) manifest[w.file] = { file: w.url.slice(1), imports: [], dynamicImports: [], worker: w.format, integrity: w.integrity }
  for (const s of scripts) {
    const chunk = chunks.find((c) => isEntryOf(c, join(root, s.src)))
    if (!chunk) continue
    // (a federated shell's modules wait for the import map: no preload before it)
    const preload = boot ? '' : chunk.imports.map((i) => `<link rel="modulepreload" href="${urlOf(base, 'assets/' + i)}">`).join('')
    // (the entry's CSS and that of the chunks it imports statically, in import order)
    /** @type {any[]} */ const order = []
    const seen = new Set()
    const visit = (/** @type {any} */ c) => { if (!c || seen.has(c.fileName)) return; seen.add(c.fileName); for (const i of c.imports) visit(chunks.find((x) => x.fileName === i)); order.push(c) }
    visit(chunk)
    // (each stylesheet once: one that several of these chunks import is inlined a single time)
    const once = new Map(order.map((c) => cssOf(c)).filter((x) => x?.entry).flatMap((x) => x.parts))
    const css = [...once.values()].join('\n')
    // (a function: a `$&` or a `$\`` in the stylesheet — a `content:` — is text, not a replacement
    // pattern. As one, it put the page's own HTML into the <style>)
    // (and the route's own files, by the path: D359. Not in a federated shell, whose modules wait for its import map)
    const ahead = boot ? '' : routePreloads(chunks, routeTables, base)
    // (the entry and what it imports are named in the head — D362. A page rendered ahead of time
    // is long, and the script at its end was found when the last of it had arrived: its file and
    // its imports' were a round trip that could have run beside the page's own)
    const first = boot ? '' : `${preload}<link rel="modulepreload" href="${urlOf(base, 'assets/' + chunk.fileName)}">`
    const script = `<script type="module" src="${urlOf(base, 'assets/' + chunk.fileName)}"></script>`
    const inlined = `${css ? `<style>${await finishCSS(css, '')}</style>` : ''}${script}`
    page = page.replace(s.tag, () => inlined)
    // (before the page's first stylesheet: a script after one waits for it to arrive — a round
    // trip in which the files it asks for could have been on their way; with no sheet, at the
    // head's end; in a page with no head, before the script)
    const sheet = /<link\b[^>]*\brel=["']?stylesheet/i.exec(page) ?? /<\/head>/i.exec(page)
    if (ahead || first) page = sheet ? page.slice(0, sheet.index) + ahead + first + page.slice(sheet.index) : page.replace(inlined, () => ahead + first + inlined)
  }
  // (a preload of a package's file — a theme's font — points at the same hashed file its sheet does)
  for (const [tag, spec] of preloadsOf(page)) page = page.replace(tag, tag.replace(spec, urlOf(base, emitAsset(createRequire(join(root, 'package.json')).resolve(spec)))))
  for (const st of styles) {
    if (/^\w+:/.test(st.href)) continue
    const file = join(root, st.href)
    if (!existsSync(file)) continue
    // (its @imports inlined — a package's theme too, 9b B1 — and the files their url()s name emitted, hashed)
    const { css: inlined, assets: urls } = inlineImports(readFileSync(file, 'utf8'), file, root)
    const made = await processCSS(inlined, file, { root, build: true, plugins: user })
    const assets = (/** @type {string} */ text) => urls.reduce((/** @type {string} */ t, /** @type {string} */ f, /** @type {number} */ i) => t.replaceAll(`__QAT_ASSET_${i}__`, urlOf(base, emitAsset(f))), text)
    // A small sheet is written into the page (D362): as a file it is a round trip before anything
    // is painted — 150 ms on a slow connection, for a few hundred bytes — and the page is not
    // shown without it either way. A large one stays a file, cached apart from the page; so does
    // one for another medium, and one whose text would end the element.
    // (nor with --pwa: the offline page is a file with no inline style, and names the sheet's)
    if (made.length <= INLINE_SHEET && !pwa && !/\bmedia=/i.test(st.tag)) {
      // (its public/ URLs from the page, not from assets/: as the entry's own styles)
      const own = assets(await finishCSS(made, ''))
      if (own.length <= INLINE_SHEET && !/<\/style/i.test(own)) {
        page = page.replace(st.tag, () => `<style>${own}</style>`)
        continue
      }
    }
    const css = assets(await finishCSS(made))
    const name = `assets/${basename(file, extname(file))}-${hash8(css)}.css`
    writeFileSync(join(outDir, name), css)
    page = page.replace(st.tag, st.tag.replace(st.href, urlOf(base, name)))
  }
  if (boot) {
    const own = Object.fromEntries(Object.entries(sharedFiles).map(([n, s]) => [n, { ...s, imports: Object.fromEntries(Object.entries(s.imports).map(([k, v]) => [k, urlOf(base, v)])) }]))
    // (a remote's manifest over plain http can be changed on the way, and with it what the page runs:
    // only this machine's may be, 14 D, H2)
    for (const [name, url] of Object.entries(fed.remotes ?? {})) {
      const u = new URL(String(url), 'https://shell.invalid/')
      if (u.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) throw new Error(`qatjs compress: remote ${name} is served over http (${url}): a manifest that can be changed on the way changes what the page runs. Serve it over https.`)
    }
    const shield = { pin: Object.fromEntries(Object.values(own).flatMap((s) => Object.entries(s.imports))), base: urlOf(base, 'assets/'), integrity: (await import('./secure.js')).integrityOf(outDir, base, new Set([...retained(earlier, keepBuilds), ...Object.values(variants).flat()].filter((p) => !ownChunks.includes(p)))) }
    page = bootHTML(page, { code: await bootCode(root), shield, options: { name: fed.name, remotes: fed.remotes, shared: own, env: shellEnv(fed, env), ...(fed.overrides ? { overrides: fed.overrides } : {}), ...(fed.pin ? { pin: fed.pin } : {}) } })
  }
  if (html && env.runtime.length) page = envBootHTML(page, env, { loader: !boot })
  // --devtools (only then): the devtools drawer, before the app's first module
  if (html && devtools) page = await withDevtools(page, outDir, base)
  if (html) {
    // SRI on what the page loads (and an integrity map for lazy chunks), the nonce placeholder on
    // inline scripts and styles, and the CSP that allows exactly those (D132)
    if (pwa) page = (await import('./pwa.js')).pwaPage(page, base) // (--pwa: the manifest link and the worker's registration)
    page = publicURLs(page, base, join(root, 'public'))
    // (and the build a server renders for: its entry is stamped with the same id, and a server
    // beside another build's index.html — whose JavaScript would resume this build's markup and
    // take its loads' values by position — renders nothing, `createHandler`'s `build`)
    if (usesVersion || resumable) page = page.replace(/<head>/i, `$&<meta name="qat-version" content="${versionId}">`)
    const final = addIntegrity(addNonce(await user.html(page, '/')), outDir, { importMap: !boot, base, imports: importMap, known: inc.cache.gzip, skip: new Set([...retained(earlier, keepBuilds), ...Object.values(variants).flat()].filter((p) => !ownChunks.includes(p))) })
    writeFileSync(join(outDir, 'index.html'), final)
    writeFileSync(join(outDir, 'csp.json'), JSON.stringify(cspOf(final, { remotes: boot ? Object.values(fed.remotes).map(String) : [], workers: builtWorkers.length > 0 }), null, 2) + '\n')
  }
  // every package in the bundle, its version and license
  writeFileSync(join(outDir, 'audit.json'), JSON.stringify(auditOf(chunks, root), null, 2) + '\n')
  // every variable the browser sees, and where it comes from (deploy tooling fills the runtime ones)
  writeFileSync(join(outDir, 'env.json'), JSON.stringify(envManifest(env), null, 2) + '\n')
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(stamp('manifest', manifest), null, 2))
  // public/ is copied as it is — and kept: a copy keeps its source's mtime on Windows, and the prune
  // below removes what is older than the build and not this build's
  if (existsSync(join(root, 'public'))) copyDir(join(root, 'public'), outDir, (/** @type {string} */ f) => files.keep(f))

  /** @type {any} */ let server = null
  /** @type {any} */ let serverBundle = null
  if (resumable && html) {
    server = await serverBuild.buildServer({ root, outDir, tables: routeTables, chunks, cssOf, transform, define, plugins: user.rollup, env: { names: env.runtime, build: env.client }, log, base, fed, shellEnv: fed ? shellEnv(fed, env) : undefined })
    serverBundle = { root, transform, define, plugins: user.rollup }
    // the server's pages run the inline event queue: the policy allows it
    const csp = JSON.parse(readFileSync(join(outDir, 'csp.json'), 'utf8'))
    const { BOOT } = await import('@qatjs/server')
    const withBoot = cspOf(readFileSync(join(outDir, 'index.html'), 'utf8') + `<script>${BOOT}</script>`, { remotes: boot ? Object.values(fed.remotes).map(String) : [], workers: builtWorkers.length > 0 })
    writeFileSync(join(outDir, 'csp.json'), JSON.stringify({ ...csp, policy: withBoot.policy, directives: withBoot.directives, inline: withBoot.inline }, null, 2) + '\n')
  }
  // (13.2, D319: a vault build carries its strict policy in the page itself — wherever it is served,
  // it has one; `frame-ancestors` is a header's only, csp.json keeps it)
  if (html && vaultApp) {
    const csp = JSON.parse(readFileSync(join(outDir, 'csp.json'), 'utf8'))
    const meta = Object.entries(/** @type {Record<string, string[]>} */ (csp.directives)).filter(([k]) => k !== 'frame-ancestors').map(([k, v]) => `${k} ${v.join(' ')}`).join('; ')
    writeFileSync(join(outDir, 'index.html'), readFileSync(join(outDir, 'index.html'), 'utf8').replace(/<head[^>]*>/i, (h) => `${h}<meta http-equiv="Content-Security-Policy" content="${meta}">`))
  }
  // the deploy adapter (package.json#qat.adapter) and --static's pages and sitemap (src/adapters/, src/static.js)
  // (a federated shell: only the edge targets, which bundle its remotes' configuration into the worker)
  const adapters = html ? await import('./adapters/index.js') : null
  const deployed = adapters && (!fed || adapters.isEdge(adapters.adapterOf(root).adapter)) ? await adapters.deploy({ root, outDir, server, tables: routeTables, static: prerenderAll, site, base, mode: serverBuild ? serverBuild.defaultMode() : 'client', env, bundle: serverBundle, log, fed, shellEnv: fed ? shellEnv(fed, env) : undefined }) : null
  const report = sizes(outDir, chunks, cssOf, manifest, root, inc.cache.gzip)
  const routeSizes = budgets(report, chunks, routeTables, root)
  const extras = { audience: aud?.write(outDir), shake: shake?.write(outDir), i18n: locale?.manifest(outDir, chunks, routeSizes) }
  // the core's size (the `qat` entry: what the app imports; a federated party's shared copy keeps
  // every export) and the full core's, built the same way
  /** @type {any} */
  let core = null
  /** @type {string[] | null} */ let coreNames = null
  if (cat && trim) {
    const imported = reuse ? inc.decision(cat).names : inc.findings().names
    const names = fed ? null : imported.has('*') ? null : [...imported].filter((n) => cat.names.includes(n))
    const applied = trimNote ? null : trim
    coreNames = names
    const size = inc.memoCore(coreSize)
    core = { units: [...trim.kept.keys()], removed: applied ? applied.removed : [], events: applied ? applied.events : null, uses: trim.uses, gzip: await size(cat, applied, names), full: await size(cat, null, null), note: trimNote ?? null }
    // (what was kept and why: the input of a later report diff, and what tests read)
    writeFileSync(join(outDir, 'core.json'), JSON.stringify(stamp('core', { ...core, why: Object.fromEntries([...trim.kept].map(([u, fs]) => [u, fs.slice(0, 3).map((f) => ({ ...f.at, syntax: f.syntax }))])) }), null, 2) + '\n')
  }
  // --pwa: the service worker (route-aware precache), app.webmanifest, offline.html
  const sw = pwa && html ? (await import('./pwa.js')).writePWA({ root, outDir, routes: routeSizes, manifest, base }) : null
  // the bridges: each framework's runtime, its components, its routes; the routes only bridged (Phase 10 B1)
  const pages = routeTables.flatMap((t) => t.routes.filter((/** @type {any} */ r) => r.file).map((/** @type {any} */ r) => ({ path: r.path, file: resolve(dirname(t.file), r.file) })))
  // (a chunk's packages by the last node_modules of each module: pnpm's store paths hold two)
  const pkgOf = (/** @type {string} */ m) => [...m.matchAll(/node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/g)].pop()?.[1]?.replaceAll('\\', '/')
  const bridgeChunks = report.chunks.map((/** @type {any} */ row, /** @type {number} */ i) => ({ file: row.file, gzip: row.gzip, packages: [...new Set(chunks[i].moduleIds.map(pkgOf).filter(Boolean))] }))
  const bridges = bridgeReport({ compiled, chunks: bridgeChunks, routes: routeSizes, pages, rel: (f) => relativeURL(root, f) })
  // a shell's framework remotes: each framework's runtime once, shared by its remotes (B3)
  const remoteFw = fed && html && Object.keys(fed.remotes).length ? await remoteFrameworks(fed.remotes) : null
  for (const f of remoteFw?.frameworks ?? []) bridges.push({ framework: f.framework, runtime: f.runtime, components: f.components, routes: [], only: [] })
  // dist/report.json and the diff with the previous build's (--compare, --fail-on)
  const gzipOf = new Map(report.chunks.map((/** @type {any} */ c) => [c.file, c.gzip]))
  const gate = await regression({
    root,
    outDir,
    cacheDir: inc.cache.dir,
    chunks,
    routes: routeSizes,
    css: [...chunkCSS.values()].filter((c) => !c.entry).map((c) => c.name),
    gzipOf: (f) => gzipOf.get(f) ?? 0,
    plan: chunker.state.plan,
    facts: inc.facts,
    cat: cat && trim ? cat : null,
    previous,
    failOn,
    bridges,
    // (only of what this build holds: an audience build names nothing it left out — 10b B4)
    decisions: (() => {
      const built = new Set(chunks.flatMap((/** @type {any} */ c) => c.moduleIds ?? []).map((/** @type {string} */ id) => relativeURL(root, id.split('?')[0])))
      const paths = new Set(routeSizes.map((/** @type {any} */ r) => r.path))
      return [.../** @type {import('./profile.js').Decision[]} */ ([...autoOf.values()].flatMap((a) => a.decisions)), ...decisions(root, propsPlan, profile ? readProfile(profile) : null)]
        .filter((d) => (!d.file || built.has(d.file)) && (!d.routes || d.routes.every((r) => paths.has(r))))
        .map((d) => /** @type {import('./profile.js').Decision} */ (Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'file' && k !== 'routes'))))
    })(),
    known: inc.cache.gzip,
    unitCost: cat && trim ? unitCoster(cat, { findings: () => inc.findings().findings, coreSize: inc.memoCore(coreSize), trim: trimNote ? null : trim, names: coreNames, memo: inc.cache.core }) : undefined,
  })
  // what this build did not write is removed; the cache keeps what it used; the proof comes last
  // (the graph's files: written off the main thread while the rest of the build ran)
  // (dist/graph/ is the graph's own: it removes what it no longer writes, and lists what it keeps)
  const waited = performance.now()
  const graphDone = await graph.done
  // (QAT_GRAPH_TIMES=1: the graph's stages, for benchmarks/scale/graph.mjs: the main thread's part, its wait for the worker, the worker's stages)
  if (process.env.QAT_GRAPH_TIMES) process.stderr.write(`qatjs compress: graph times ${JSON.stringify({ main: graph.ms, wait: performance.now() - waited, worker: graphDone.ms, written: graphDone.written, ...(/** @type {any} */ (graphDone).stages ?? {}) })}\n`)
  files.own('graph')
  // dist/versions.json: this build, and the earlier ones it keeps (11b B2, D300)
  const graphFile = join(outDir, 'graph.json')
  const graphNodes = existsSync(graphFile) ? JSON.parse(readFileSync(graphFile, 'utf8')) : { nodes: [] }
  // (only of what this build holds: an audience build names no route or component it left out)
  const builtModules = new Set(chunks.flatMap((/** @type {any} */ c) => c.moduleIds ?? []).map((/** @type {string} */ id) => relativeURL(root, id.split('?')[0])))
  const builtRoutes = new Set(routeSizes.map((/** @type {any} */ r) => r.path))
  const entry = entryOf({ root, manifest, graph: graphNodes, chunks: ownChunks, holds: { modules: builtModules, routes: builtRoutes } })
  // (a live federation build's chunks import each other by their hashed names, so a changed page
  // renames each chunk that imports it: each module's code, those names left out, is what a switch
  // compares — a remote's, 12 A2, D311, and a shell's: its route table's chunk renamed made main.js
  // "changed", and no deploy could switch, 14 C)
  /** @type {Record<string, string>} */ const code = {}
  if (live && fed)
    for (const [m, c] of Object.entries(entry.modules)) if (c.endsWith('.js') && existsSync(join(outDir, c))) code[m] = createHash('sha256').update(readFileSync(join(outDir, c), 'utf8').replace(/-[\w-]{8}(\.js["'`])/g, '$1')).digest('hex').slice(0, 12)
  writeFileSync(join(outDir, 'versions.json'), JSON.stringify(versionsOf({ ...entry, ...(live && { live: variants }), ...(markup.size && { markup: Object.fromEntries([...markup].sort()) }), ...(Object.keys(code).length && { code }) }, earlier, keepBuilds), null, 2) + '\n')
  files.prune()
  const proof = writeProof(outDir, { root, sign, known: inc.cache.gzip, digests, owned: { dir: 'graph', files: graphDone.files } })
  inc.cache.save()
  const ms = performance.now() - t0
  log?.(`qatjs compress → ${relative(root, outDir) || '.'}/ in ${(ms / 1000).toFixed(2)} s: ${chunks.length} chunks, initial JS ${(report.initial / 1000).toFixed(2)} kB gzip${core ? `, core ${(core.gzip / 1000).toFixed(2)} kB of ${(core.full / 1000).toFixed(2)} kB` : ''}`)
  // (what a bridged component brings: always said, as the size is the bridge's real cost)
  for (const b of bridges) {
    const fromRemotes = remoteFw?.frameworks.find((f) => f.framework === b.framework && f.components === b.components)
    if (fromRemotes) {
      log?.(`  remotes: ${b.framework} ${b.runtime ? `${(b.runtime / 1000).toFixed(2)} kB gzip, one copy shared by ${fromRemotes.remotes.join(', ')}` : `carried by each remote (${fromRemotes.remotes.join(', ')}: built by its own tooling)`} for ${b.components.join(', ')}`)
      continue
    }
    log?.(`  bridged: ${b.framework} ${(b.runtime / 1000).toFixed(2)} kB gzip for ${b.components.join(', ')}${b.routes.length ? ` (routes ${b.routes.join(', ')})` : ''}`)
    for (const r of b.only) log?.(`  info QX-BRIDGE-ONLY ${r}: this route's only interactive content is ${b.framework}: the page carries ${b.framework} for it — consider migrating it (qatjs migrate)`)
  }
  if (sw) log?.(`  --pwa: sw.js ${(sw.gzip / 1000).toFixed(2)} kB gzip, ${sw.precache.length} files precached, ${sw.routes} routes`)
  if (analyze) log?.(analysis(report, routeSizes) + remoteAnalysis(remoteFw) + analyzeRoutes(gate.report) + (cat && trim ? analysisText(cat, trim, { size: core?.gzip, fullSize: core?.full, note: trimNote }) : ''))
  if (gate.text) log?.((previous?.file && compare ? `compared with ${relative(root, previous.file)}:\n` : '') + gate.text)
  for (const f of gate.failed) log?.(`--fail-on ${f}`)
  const over = routeSizes.filter((r) => r.budget != null && r.gzip > r.budget)
  if (over.length) throw new Error(`qatjs compress: over budget:\n${over.map((r) => `  ${r.path}: ${(r.gzip / 1000).toFixed(2)} kB of ${(Number(r.budget) / 1000).toFixed(2)} kB (page(…, { budget })) — ${r.files.length} files: ${r.files.join(', ')}`).join('\n')}`)
  return { ...report, routes: routeSizes, bridges, ms, outDir, core, graph: { counts: graphDone.counts, slices: graphDone.slices, ms: graph.ms, worker: graphDone.ms, written: graphDone.written, respanned: graphDone.respanned ?? [], remade: graphDone.remade ?? [] }, report: gate.report, diff: gate.diff, failed: gate.failed, proof, compiled: inc.compiles, read: inc.reads, ...(sw ? { pwa: sw } : {}), ...(deployed ? { deploy: deployed } : {}), ...Object.fromEntries(Object.entries(extras).filter(([, v]) => v)) }
}

/** gzip sizes per chunk, the initial route's JS, and which packages each chunk holds */
function sizes(/** @type {any} */ outDir, /** @type {any} */ chunks, /** @type {any} */ cssOf, /** @type {any} */ manifest, /** @type {string} */ root, /** @type {{ get(k: string): any, set(k: string, v: any): any }} */ memo) {
  // (by file name: the names carry content hashes)
  const gz = (/** @type {string} */ file) => memo.get(file) ?? memo.set(file, gzipSync(readFileSync(join(outDir, 'assets', file))).length)
  const rows = chunks.map((/** @type {any} */ c) => ({
    file: c.fileName,
    entry: c.isEntry,
    route: c.facadeModuleId && !c.isEntry ? relativeURL(root, c.facadeModuleId) : null,
    gzip: gz(c.fileName),
    css: cssOf(c)?.entry ? 'inline' : (cssOf(c)?.name ?? null),
    packages: [...new Set(c.moduleIds.map((/** @type {any} */ m) => /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)|packages[\\/]([^\\/]+)[\\/]/.exec(m)).filter(Boolean).map((/** @type {any} */ m) => (m[1] ?? (m[2] === 'qat' ? '@qatjs/core' : '@qatjs/' + m[2])).replaceAll('\\', '/')))],
    imports: c.imports,
  }))
  const entry = rows.filter((/** @type {any} */ r) => r.entry)
  const initialFiles = new Set(entry.flatMap((/** @type {any} */ e) => [e.file, ...e.imports]))
  const initial = rows.filter((/** @type {any} */ r) => initialFiles.has(r.file)).reduce((/** @type {any} */ n, /** @type {any} */ r) => n + r.gzip, 0)
  void manifest
  return { chunks: rows, initial }
}

/**
 * Each route's initial JavaScript (D133): the entry's chunks, its layouts' and its page's, with
 * what they import statically — what the browser loads to show it — and its `budget`, if any.
 * @returns {{ path: string, gzip: number, budget: number | null, files: string[] }[]}
 */
function budgets(/** @type {any} */ report, /** @type {any[]} */ chunks, /** @type {{ file: string, routes: any[] }[]} */ tables, /** @type {string} */ root) {
  const gz = new Map(report.chunks.map((/** @type {any} */ r) => [r.file, r.gzip]))
  void root
  return routeFiles(chunks, tables).map(({ route, files }) => ({ path: route.path, gzip: files.reduce((n, f) => n + (Number(gz.get(f)) || 0), 0), budget: route.budget ?? null, files }))
}

/**
 * The files each route loads to be shown: the entry's chunks, its layouts' and its page's, with
 * what they import statically.
 * @returns {{ route: any, files: string[], entry: string[] }[]}
 */
function routeFiles(/** @type {any[]} */ chunks, /** @type {{ file: string, routes: any[] }[]} */ tables) {
  const byFile = new Map(chunks.map((c) => [c.fileName, c]))
  const byModule = new Map(chunks.filter((c) => c.facadeModuleId).map((c) => [c.facadeModuleId, c]))
  /** @type {Map<string, Set<string>>} (each file's closure once: a thousand routes share most of theirs) */
  const memo = new Map()
  const one = (/** @type {string} */ f) => {
    let s = memo.get(f)
    if (!s) {
      memo.set(f, (s = new Set([f])))
      for (const i of byFile.get(f)?.imports ?? []) for (const x of one(i)) s.add(x)
    }
    return s
  }
  const closure = (/** @type {string[]} */ files) => {
    const out = new Set()
    for (const f of files) for (const x of one(f)) out.add(x)
    return out
  }
  const entry = chunks.filter((c) => c.isEntry && !c.facadeModuleId?.includes('routes.js')).map((c) => c.fileName)
  const rows = []
  for (const t of tables)
    for (const r of t.routes) {
      const modules = [...(r.layouts ?? []), r.file].map((spec) => byModule.get(join(dirname(t.file), spec)))
      rows.push({ route: r, files: [...closure([...entry, ...modules.filter(Boolean).map((c) => c.fileName)])], entry: [...closure(entry)] })
    }
  return rows
}

/**
 * A route's own files asked for as its page arrives (D359). The page names its entry and what the
 * entry imports; a route's layouts and its page are found only once the route table has run — on
 * a slow connection three round trips, one after another, for files that were known at build
 * time. A script of a few lines in the page reads the path and asks for the matching route's
 * files at once (`<link rel="modulepreload">`). Tables of more than 60 routes are left as they
 * were: the list would outweigh what it saves.
 */
function routePreloads(/** @type {any[]} */ chunks, /** @type {{ file: string, routes: any[] }[]} */ tables, /** @type {string} */ base) {
  const rows = routeFiles(chunks, tables).filter((r) => typeof r.route.path === 'string')
  if (!rows.length || rows.length > 60 || !base.startsWith('/')) return ''
  /** @type {string[]} */ const files = []
  const table = rows
    .map(({ route, files: all, entry }) => {
      const own = all.filter((f) => !entry.includes(f)).map((f) => (files.includes(f) ? files.indexOf(f) : files.push(f) - 1))
      // (the path as an expression, as the router reads it: a param is one segment, `/**` the rest)
      const re = (base.slice(0, -1) + route.path).replace(/\/$/, '').replace(/[^\w/:*-]/g, '\\$&').replace(/:\w+/g, '[^/]+').replace(/\/\*\*$/, '(/.*)?').replace(/\*/g, '.*')
      return own.length ? [`^${re}/?$`, own] : null
    })
    .filter(Boolean)
  if (!table.length) return ''
  const urls = files.map((f) => urlOf(base, 'assets/' + f))
  return `<script>(function(p,f,r){for(var i=0;i<r.length;i++)if(new RegExp(r[i][0]).test(p)){r[i][1].forEach(function(n){var l=document.createElement("link");l.rel="modulepreload";l.href=f[n];document.head.appendChild(l)});break}})(location.pathname,${JSON.stringify(urls)},${JSON.stringify(table)})</script>`
}

/** --analyze on a shell: what its framework remotes' runtimes cost, once each (B3) */
function remoteAnalysis(/** @type {Awaited<ReturnType<typeof remoteFrameworks>> | null} */ r) {
  if (!r?.frameworks.length && !r?.missing.length) return ''
  const lines = ['', 'framework remote            runtime      shared by / exposes']
  for (const f of r.frameworks) lines.push(`${f.framework.padEnd(26)} ${f.runtime ? `${(f.runtime / 1000).toFixed(2).padStart(7)} kB` : '   (own)  '}   ${f.remotes.join(', ')} — ${f.components.join(', ')}`)
  for (const m of r.missing) lines.push(`(not read) ${m}`)
  return lines.join('\n')
}

function analysis(/** @type {any} */ { chunks, initial }, /** @type {{ path: string, gzip: number, budget: number | null }[]} */ routes = []) {
  const lines = ['', 'chunk                                  gzip   route / packages']
  for (const c of [...chunks].sort((a, b) => b.gzip - a.gzip))
    lines.push(`${c.file.padEnd(38)} ${(c.gzip / 1000).toFixed(2).padStart(5)} kB  ${c.entry ? '(entry)' : c.route ?? '(shared)'}${c.packages.length ? '  ← ' + c.packages.join(', ') : ''}`)
  lines.push(`initial route JS: ${(initial / 1000).toFixed(2)} kB gzip`)
  if (routes.length) {
    lines.push('', 'route                          initial JS   budget')
    for (const r of routes) lines.push(`${r.path.padEnd(30)} ${(r.gzip / 1000).toFixed(2).padStart(7)} kB   ${r.budget == null ? '—' : `${(r.budget / 1000).toFixed(2)} kB ${r.gzip > r.budget ? 'OVER' : 'ok'}`}`)
  }
  return lines.join('\n')
}

function copyDir(/** @type {any} */ from, /** @type {any} */ to, /** @type {(file: string) => void} */ copied = () => {}) {
  const { readdirSync, statSync } = require_fs()
  for (const n of readdirSync(from)) {
    const a = join(from, n)
    const b = join(to, n)
    if (statSync(a).isDirectory()) mkdirSync(b, { recursive: true }), copyDir(a, b, copied)
    else copyFileSync(a, b), copied(b)
  }
}
import * as fs from 'node:fs'
const require_fs = () => fs

/**
 * Does `code` read Node's `process` where a browser would fail — `process.nextTick(…)`,
 * `process.platform` — and not behind a test for it? A read after `typeof process` in the same
 * expression is the package asking first (lib0: `typeof process<"u"&&process.release&&…`,
 * `typeof process>"u"?…:process.platform`): it was warned of all the same, with nothing to fix (D375).
 * @param {string} code
 */
export function readsProcess(code) {
  for (const m of code.matchAll(/(?<![\w$.])process\.(nextTick|browser|stdout|stderr|version|emit|cwd|platform)\b/g)) {
    // (the expression it stands in: back to the statement's start, at most a line's worth)
    const before = code.slice(Math.max(0, m.index - 200), m.index)
    const expr = before.slice(Math.max(before.lastIndexOf(';'), before.lastIndexOf('{'), before.lastIndexOf('}')) + 1)
    if (!/typeof process\b/.test(expr)) return true
  }
  return false
}
