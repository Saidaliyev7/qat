// `qat compress` (main spec §9, Phase 4): the production build on Rolldown. `page()`/`remote()`
// boundaries are dynamic imports, so each becomes a chunk (the hook for `lazy()` is the same);
// qat and @qat/* are one shared chunk; minified, content-hashed; CSS extracted per chunk with the
// entry route's CSS inlined into index.html; a modulepreload manifest; dev-only code stripped.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { envBootHTML, envManifest, loadEnv } from './env.js'
import { REACT_ISLAND, reactJSX } from './transform.js'
import { addIntegrity, addNonce, auditOf, cspOf } from './secure.js'
import { relativeURL, toURLPath } from './paths.js'
import { stamp } from '@qat/schemas'
import { bootCode, bootHTML, buildShared, compressReact, federateBuilt, shellEnv, isShared, manifest as fedManifest, readFederation, remoteUses, scanShared, sharedPackages } from './federation.js'
import { baseOf, cssURLs, publicURLs, RELATIVE, routeBase, urlOf } from './base.js'
import { analysisText, catalogue, coreSize, decide, fullDefine, trimPlugins, usesFindings } from './units.js'

const hash8 = (/** @type {any} */ s) => createHash('sha256').update(s).digest('base64url').slice(0, 8)
const ASSET = /\.(svg|png|jpe?g|gif|webp|avif|woff2?|ttf|ico|txt)$/

/** the module scripts and stylesheets of index.html */
function htmlEntries(/** @type {string} */ html) {
  const scripts = [...html.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)["'][^>]*><\/script>/gi)].map((m) => ({ tag: m[0], src: m[1] }))
  const styles = [...html.matchAll(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*href=["']([^"']+)["'][^>]*>/gi)].map((m) => ({ tag: m[0], href: m[1] }))
  return { scripts, styles }
}

/**
 * @param {import('./types').CompressOptions} [options]
 * @returns {Promise<import('./types').CompressResult>}
 */
export async function compress({ root = process.cwd(), out = 'dist', mode = 'production', sourcemap = false, analyze = false, fullCore = false, pwa = false, audience = null, base: givenBase, lib = false, static: prerenderAll = false, site = null, log = console.log } = {}) {
  // --lib: a package of components (ESM, .d.ts, custom-elements.json), lib.js
  if (lib) return /** @type {any} */ ((await import('./lib.js')).compressLib({ root, out, sourcemap: sourcemap || true, log }))
  const t0 = performance.now()
  root = resolve(root)
  const outDir = resolve(root, out, audience ?? '') // (--audience <name>: dist/<name>/)
  // (--base, package.json#qat.base: the path the app is served from; base.js)
  const base = baseOf(root, givenBase)
  const env = loadEnv(root, mode, { command: 'build', base })
  const { compile, compileRoutes, checkEnv } = await import('@qat/compiler')
  const { css: processCSS, finish: finish0, preprocessStyle: preprocess } = await import('./css.js')
  // (`at`: the stylesheet's directory in dist/, for its public/ URLs under a relative base)
  const finishCSS = async (/** @type {string} */ text, at = 'assets/') => cssURLs(await finish0(text, root), base, join(root, 'public'), at)
  const { createPlugins } = await import('./plugins.js')
  const user = await createPlugins(root, { command: 'build', mode, env: env.client })
  // federation (qat.federate.js): exposes are entries too; shared packages stay imports (built apart)
  const fed = await readFederation(root, env)
  if (fed?.framework === 'react') return compressReact(root, fed, { outDir, log, t0 })
  if (fed && fed.framework !== 'qat') return federateBuilt(root, fed, { outDir, log, t0 })
  const shared = fed ? sharedPackages(root, fed) : []
  const html = existsSync(join(root, 'index.html')) ? readFileSync(join(root, 'index.html'), 'utf8') : null
  if (!html && !Object.keys(fed?.exposes ?? {}).length) throw new Error(`qat compress: ${root} has no index.html (and no exposes in qat.federate.js)`)
  const { scripts, styles } = html ? htmlEntries(html) : { scripts: [], styles: [] }
  const input = Object.fromEntries(scripts.map((s, i) => [basename(s.src).replace(/\.\w+$/, '') + (i ? i : ''), join(root, s.src)]))
  // (module ids compared with `/` separators: on Windows a plugin's id may use either)
  const pageEntries = new Set(Object.values(input).map((f) => toURLPath(f)))
  const isPage = (/** @type {any} */ c) => c.isEntry && !!c.facadeModuleId && pageEntries.has(toURLPath(c.facadeModuleId))
  const isEntryOf = (/** @type {any} */ c, /** @type {string} */ file) => c.isEntry && !!c.facadeModuleId && toURLPath(c.facadeModuleId) === toURLPath(file)
  for (const [key, e] of Object.entries(fed?.exposes ?? {})) input[key.slice(2).replace(/[^\w]+/g, '-')] = join(root, typeof e === 'string' ? e : e.file)
  const moduleCSS = new Map() // module id → its CSS
  /** @type {{ file: string, routes: any[], loaders?: string[] }[]} */ const routeTables = [] // (route budgets, D133)
  /** @type {any} */ const errors = []
  const fail = (/** @type {string} */ file, /** @type {any} */ ds) => errors.push(...ds.map((/** @type {any} */ d) => `${relative(root, file)}:${d.line}:${d.col} ${d.code} ${d.message}`))
  // a route rendered on the server (Phase 7): the client build resumes it, and dist/server/ is built.
  // A federation remote with server entries resumes in its shells' pages: its route numbers carry its name.
  const remoteSSR = !!fed && !html && Object.values(fed.exposes).some((/** @type {any} */ e) => e && typeof e === 'object' && e.server)
  const serverBuild = (html || remoteSSR) && (await import('./server-build.js'))
  const resumable = !!serverBuild && (remoteSSR || (await serverBuild.needsServer(root)))
  const prefix = remoteSSR ? fed.name : undefined
  if (resumable && base === RELATIVE) throw new Error('qat compress: a relative base (./) cannot serve server-rendered routes: the server needs the path (--base /shop/)')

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
        moduleCSS.set(file, await processCSS(readFileSync(file, 'utf8'), file, { root, build: true, plugins: user }))
        return { code: 'export default undefined', moduleSideEffects: true }
      }
      if (ASSET.test(file)) {
        /** @type {any} */ const ref = this.emitFile({ type: 'asset', name: basename(file), source: readFileSync(file) })
        return `export default import.meta.ROLLUP_FILE_URL_${ref}`
      }
      // (user plugins' own resolveId/load/transform run in Rolldown; stylesheets go through css())
      let code = existsSync(file) ? readFileSync(file, 'utf8') : null
      if (code === null) return null
      if (REACT_ISLAND.test(file)) return { code: await reactJSX(code, file, false), moduleType: 'js' }
      if (/\.(qx|tsx|jsx)$/.test(file) || /\.qx\.(ts|js)$/.test(file)) {
        // (compiled once: the core-trimming scan pass and the build share it)
        /** @type {import('@qat/compiler').CompileResult} */
        const r = compiled.get(file) ?? compile(await preprocessStyle(code, file), { filename: file, env: env.names, extractCss: true, resume: resumable })
        compiled.set(file, r)
        const bad = r.diagnostics.filter((d) => d.severity === 'error')
        if (bad.length) return fail(file, bad), 'export {}'
        if (r.css) moduleCSS.set(file, r.css)
        code = r.code
      } else if (/(^|[\\/])routes\.js$/.test(file)) {
        const bad = checkEnv(code, file, env.names)
        if (bad.length) return fail(file, bad), 'export {}'
        const compiled = compileRoutes(aud ? aud.strip(code, file) : code, { filename: file, resume: !!resumable, base: routeBase(base), prefix })
        routeTables.push({ file, routes: compiled.routes, loaders: compiled.loaders })
        code = compiled.code
      } else if (/\.(m?js|ts)$/.test(file) && !file.includes('node_modules')) {
        const bad = checkEnv(code, file, env.names)
        if (bad.length) return fail(file, bad), 'export {}'
        // (a resumable page's entry loads @qat/resume before the app's modules)
        // (federated: the shared copy every party resumes with)
        if (resumable && pageEntries.has(toURLPath(file))) code = `import ${JSON.stringify(fed ? '@qat/resume' : serverBuild.resumePath())}\n` + code
        if (file.endsWith('.ts')) return { code, moduleType: 'ts' }
      } else return null
      return { code, moduleType: 'js' }
    },
    // (@qat/resume comes with the toolchain: an app need not depend on it)
    resolveId(/** @type {string} */ id) {
      return resumable && /^@qat\/resume(\/|$)/.test(id) && !(fed && isShared(shared, id)) ? serverBuild.resumePath(id) : null
    },
    // per chunk: its modules' CSS as one hashed file; a lazy chunk loads its own
    renderChunk(/** @type {string} */ code, /** @type {any} */ chunk) {
      const css = chunk.moduleIds.map((/** @type {any} */ m) => moduleCSS.get(m.split('?')[0])).filter(Boolean).join('\n')
      if (!css) return null
      const name = `assets/${chunk.name}-${hash8(css)}.css`
      // (file names are not final yet here: keyed by the chunk's modules)
      chunkCSS.set(chunkKey(chunk), { name, css, entry: isPage(chunk) })
      if (isPage(chunk)) return null // inlined into index.html
      // next to the chunk (assets/): right on any route, and from another origin (a remote's expose)
      return `(function(h){if(!document.querySelector('link[href="'+h+'"]')){var l=document.createElement('link');l.rel='stylesheet';l.href=h;document.head.append(l)}})(new URL(${JSON.stringify('./' + basename(name))},import.meta.url).href);\n` + code
    },
  }
  const chunkCSS = new Map()
  /** @type {Map<string, any>} compiled components (their source maps place what the core-trimming scan finds) */
  const compiled = new Map()
  const chunkKey = (/** @type {any} */ c) => c.moduleIds.join('\n')
  const cssOf = (/** @type {any} */ c) => chunkCSS.get(chunkKey(c))

  const preprocessStyle = (/** @type {string} */ code, /** @type {string} */ file) => preprocess(code, file, { root, build: true, plugins: user })
  // additions §6.2.1: audience builds, semantic shaking (qat.shake.json), locale-split messages (src/bundle/)
  const aud = audience ? await (await import('./bundle/audience.js')).audienceBuild(root, audience, { compiled, fail }) : null
  const shake = await (await import('./bundle/shake.js')).shakePlan(root, { compiled })
  const locale = await (await import('./bundle/locale.js')).localePlan(root, { compiled })

  rmSync(outDir, { recursive: true, force: true })
  const { rolldown } = await import('rolldown')
  // build-time values inlined; runtime ones (and the whole object) read from the page (#qat-env)
  /** @type {Record<string, string>} */
  const define = { 'import.meta.env': env.runtime.length ? 'globalThis.__qat_env' : JSON.stringify(env.client), 'process.env.NODE_ENV': '"production"' } // (a build is production whatever the mode: React's CommonJS reads it)
  for (const [k, v] of Object.entries(env.client)) define['import.meta.env.' + k] = JSON.stringify(v)
  for (const k of env.runtime) define['import.meta.env.' + k] = 'globalThis.__qat_env.' + k
  // import.meta.glob and workers (glob.js, workers.js): after compress's own load, in every pass
  const { globPlugin, writeGlobTypes } = await import('./glob.js')
  const workers = (await import('./workers.js')).workerPlugin({ root, outDir, build: (file, format) => buildWorker(file, format) })
  const after = [globPlugin({ root }), workers.plugin]
  const options = (/** @type {any[]} */ plugins, /** @type {Record<string, string>} */ more = {}) => ({
    input,
    cwd: root,
    plugins: [...user.rollup, ...plugins, ...after],
    platform: /** @type {const} */ ('browser'),
    ...(shared.length ? { external: (/** @type {string} */ id) => isShared(shared, id) } : {}),
    transform: { define: { ...define, ...more } },
    resolve: { conditionNames: ['browser', 'import', 'module', 'default'] },
    logLevel: /** @type {const} */ ('silent'),
  })

  // a worker: its own entry, one file with what it imports (its own realm: the full core, no shared packages)
  const buildWorker = async (/** @type {string} */ file, /** @type {'esm' | 'iife'} */ format) => {
    const b = await rolldown({ ...options([qat]), input: { worker: file }, external: undefined })
    const r = await b.generate({ format, minify: true, codeSplitting: false })
    await b.close()
    return r.output[0]
  }
  if (await writeGlobTypes(root)) log?.('  glob.d.ts: import.meta.glob typed')

  // core trimming (additions §6.2): a first pass reads what every module uses of the runtime; the
  // build then gets the core with only those units. A remote shares the shell's core (its qat.json
  // declares `uses`); a shell's core is the union of its own and every remote's.
  const cat = fullCore ? null : catalogue(root)
  /** @type {import('./units.js').Trim | null} */
  let trim = null
  /** @type {string | undefined} */
  let trimNote
  const units = cat ? trimPlugins(cat, root, compiled) : null
  if (cat && units) {
    const probe = await rolldown(options([units.resolve, qat, units.scan, ...(shake ? [shake.scan] : [])]))
    await probe.generate({ format: 'esm' })
    await probe.close()
    if (errors.length) throw new Error('qat compress: \n' + errors.join('\n'))
    chunkCSS.clear()
    routeTables.length = 0
    const findings = [...units.findings]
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
  if (shake && !(cat && units)) await shake.probe(rolldown, options([qat, shake.scan])), chunkCSS.clear(), (routeTables.length = 0)
  const bundle = await rolldown(options([...(units ? [units.resolve] : []), qat, ...[aud?.plugin, shake?.apply, locale?.plugin].filter(Boolean)], trim && !trimNote ? trim.define : cat ? fullDefine(cat) : {}))
  if (errors.length) throw new Error('qat compress: \n' + errors.join('\n'))
  const result = await bundle.write({
    dir: join(outDir, 'assets'),
    format: 'esm',
    minify: true,
    sourcemap: sourcemap === 'hidden' ? 'hidden' : !!sourcemap,
    entryFileNames: '[name]-[hash].js',
    chunkFileNames: '[name]-[hash].js',
    assetFileNames: '[name]-[hash][extname]',
    // (an opt-in entry stays with the routes that import it: @qat/form/offline is not every route's)
    codeSplitting: { groups: [{ name: 'qat', test: /^(?!.*[\\/]form[\\/]dist[\\/]offline\.js$).*(?:[\\/]node_modules[\\/](qat|@qat)[\\/]|[\\/]packages[\\/](qat|router|store|load|form|head|resume)[\\/])/ }] },
  })
  await bundle.close()
  if (errors.length) throw new Error('qat compress: \n' + errors.join('\n'))

  const chunks = result.output.filter((o) => o.type === 'chunk')
  locale?.write(outDir)
  // (an entry chunk's CSS is inlined into index.html, not written)
  for (const { name, css } of [...chunkCSS.values()].filter((c) => !c.entry)) {
    mkdirSync(dirname(join(outDir, name)), { recursive: true })
    writeFileSync(join(outDir, name), await finishCSS(css))
  }

  // the server's own transform: the same compile, CSS and assets left to the client build
  const transform = async (/** @type {string} */ id) => {
    const file = id.split('?')[0]
    if (/\.(css|scss|sass)$/.test(file) || ASSET.test(file)) return { code: 'export default undefined', moduleType: 'js' }
    if (!existsSync(file) || !resolve(file).startsWith(root) || file.includes('node_modules')) return null
    let code = readFileSync(file, 'utf8')
    if (/\.(qx|tsx|jsx)$/.test(file) || /\.qx\.(ts|js)$/.test(file)) code = compile(await preprocessStyle(code, file), { filename: file, env: env.names, extractCss: true, resume: 'later' }).code
    else if (/(^|[\\/])routes\.js$/.test(file)) code = compileRoutes(aud ? aud.strip(code, file) : code, { filename: file, resume: true, speculate: false, base: routeBase(base), prefix }).code
    else if (file.endsWith('.ts')) return { code, moduleType: 'ts' }
    else if (!/\.(m?js)$/.test(file)) return null
    return { code, moduleType: 'js' }
  }

  // federation: the shared packages, built once; qat.json
  // (whenever the shared packages were left out of the bundle, the page needs the import map the
  // boot builds: a shell with no remotes yet, as `qat init --shell` writes it, too)
  const boot = html && fed && shared.length
  /** @type {Record<string, any>} */
  let sharedFiles = {}
  if (fed) {
    sharedFiles = await buildShared(root, shared, outDir, { units: cat ? { cat, trim: trim && !trimNote ? trim : null } : null })
    /** @type {Record<string, any>} */
    const exposes = {}
    for (const [key, e] of Object.entries(fed.exposes)) {
      const c = chunks.find((c) => isEntryOf(c, join(root, typeof e === 'string' ? e : e.file)))
      if (!c) throw new Error(`qat federate: expose ${key} was not built`)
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
  for (const c of chunks) manifest[c.facadeModuleId ? relativeURL(root, c.facadeModuleId) : c.fileName] = { file: 'assets/' + c.fileName, imports: c.imports.map((i) => 'assets/' + i), dynamicImports: c.dynamicImports.map((i) => 'assets/' + i), css: cssOf(c)?.entry ? 'inline' : cssOf(c)?.name }
  const builtWorkers = await workers.list()
  for (const w of builtWorkers) manifest[w.file] = { file: w.url.slice(1), imports: [], dynamicImports: [], worker: w.format, integrity: w.integrity }
  for (const s of scripts) {
    const chunk = chunks.find((c) => isEntryOf(c, join(root, s.src)))
    if (!chunk) continue
    // (a federated shell's modules wait for the import map: no preload before it)
    const preload = boot ? '' : chunk.imports.map((i) => `<link rel="modulepreload" href="${urlOf(base, 'assets/' + i)}">`).join('')
    const inline = cssOf(chunk)
    page = page.replace(s.tag, `${inline ? `<style>${await finishCSS(inline.css, '')}</style>` : ''}${preload}<script type="module" src="${urlOf(base, 'assets/' + chunk.fileName)}"></script>`)
  }
  for (const st of styles) {
    if (/^\w+:/.test(st.href)) continue
    const file = join(root, st.href)
    if (!existsSync(file)) continue
    const css = await finishCSS(await processCSS(readFileSync(file, 'utf8'), file, { root, build: true, plugins: user }))
    const name = `assets/${basename(file, extname(file))}-${hash8(css)}.css`
    writeFileSync(join(outDir, name), css)
    page = page.replace(st.tag, st.tag.replace(st.href, urlOf(base, name)))
  }
  if (boot) {
    const own = Object.fromEntries(Object.entries(sharedFiles).map(([n, s]) => [n, { ...s, imports: Object.fromEntries(Object.entries(s.imports).map(([k, v]) => [k, urlOf(base, v)])) }]))
    page = bootHTML(page, { code: await bootCode(root), options: { name: fed.name, remotes: fed.remotes, shared: own, env: shellEnv(fed, env), ...(fed.overrides ? { overrides: fed.overrides } : {}) } })
  }
  if (html && env.runtime.length) page = envBootHTML(page, env, { loader: !boot })
  if (html) {
    // SRI on what the page loads (and an integrity map for lazy chunks), the nonce placeholder on
    // inline scripts and styles, and the CSP that allows exactly those (D132)
    if (pwa) page = (await import('./pwa.js')).pwaPage(page, base) // (--pwa: the manifest link and the worker's registration)
    page = publicURLs(page, base, join(root, 'public'))
    const final = addIntegrity(addNonce(await user.html(page, '/')), outDir, { importMap: !boot, base })
    writeFileSync(join(outDir, 'index.html'), final)
    writeFileSync(join(outDir, 'csp.json'), JSON.stringify(cspOf(final, { remotes: boot ? Object.values(fed.remotes).map(String) : [], workers: builtWorkers.length > 0 }), null, 2) + '\n')
  }
  // every package in the bundle, its version and license
  writeFileSync(join(outDir, 'audit.json'), JSON.stringify(auditOf(chunks, root), null, 2) + '\n')
  // every variable the browser sees, and where it comes from (deploy tooling fills the runtime ones)
  writeFileSync(join(outDir, 'env.json'), JSON.stringify(envManifest(env), null, 2) + '\n')
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(stamp('manifest', manifest), null, 2))
  // public/ is copied as it is
  if (existsSync(join(root, 'public'))) copyDir(join(root, 'public'), outDir)

  /** @type {any} */ let server = null
  /** @type {any} */ let serverBundle = null
  if (resumable && html) {
    server = await serverBuild.buildServer({ root, outDir, tables: routeTables, chunks, cssOf, transform, define, plugins: user.rollup, env: { names: env.runtime, build: env.client }, log, base, fed, shellEnv: fed ? shellEnv(fed, env) : undefined })
    serverBundle = { root, transform, define, plugins: user.rollup }
    // the server's pages run the inline event queue: the policy allows it
    const csp = JSON.parse(readFileSync(join(outDir, 'csp.json'), 'utf8'))
    const { BOOT } = await import('@qat/server')
    const withBoot = cspOf(readFileSync(join(outDir, 'index.html'), 'utf8') + `<script>${BOOT}</script>`, { remotes: boot ? Object.values(fed.remotes).map(String) : [], workers: builtWorkers.length > 0 })
    writeFileSync(join(outDir, 'csp.json'), JSON.stringify({ ...csp, policy: withBoot.policy, directives: withBoot.directives, inline: withBoot.inline }, null, 2) + '\n')
  }
  // the deploy adapter (package.json#qat.adapter) and --static's pages and sitemap (src/adapters/, src/static.js)
  const deployed = html && !fed ? await (await import('./adapters/index.js')).deploy({ root, outDir, server, tables: routeTables, static: prerenderAll, site, base, mode: serverBuild ? serverBuild.defaultMode() : 'client', env, bundle: serverBundle, log }) : null
  const report = sizes(outDir, chunks, cssOf, manifest, root)
  const routeSizes = budgets(report, chunks, routeTables, root)
  const extras = { audience: aud?.write(outDir), shake: shake?.write(outDir), i18n: locale?.manifest(outDir, chunks, routeSizes) }
  // the core's size (the `qat` entry: what the app imports; a federated party's shared copy keeps
  // every export) and the full core's, built the same way
  /** @type {any} */
  let core = null
  if (cat && trim) {
    const names = fed ? null : units?.names.has('*') ? null : [...(units?.names ?? [])].filter((n) => cat.names.includes(n))
    const applied = trimNote ? null : trim
    core = { units: [...trim.kept.keys()], removed: applied ? applied.removed : [], events: applied ? applied.events : null, uses: trim.uses, gzip: await coreSize(cat, applied, names), full: await coreSize(cat, null, null), note: trimNote ?? null }
    // (what was kept and why: the input of a later report diff, and what tests read)
    writeFileSync(join(outDir, 'core.json'), JSON.stringify(stamp('core', { ...core, why: Object.fromEntries([...trim.kept].map(([u, fs]) => [u, fs.slice(0, 3).map((f) => ({ ...f.at, syntax: f.syntax }))])) }), null, 2) + '\n')
  }
  // --pwa: the service worker (route-aware precache), app.webmanifest, offline.html
  const sw = pwa && html ? (await import('./pwa.js')).writePWA({ root, outDir, routes: routeSizes, manifest, base }) : null
  const ms = performance.now() - t0
  log?.(`qat compress → ${relative(root, outDir) || '.'}/ in ${(ms / 1000).toFixed(2)} s: ${chunks.length} chunks, initial JS ${(report.initial / 1000).toFixed(2)} kB gzip${core ? `, core ${(core.gzip / 1000).toFixed(2)} kB of ${(core.full / 1000).toFixed(2)} kB` : ''}`)
  if (sw) log?.(`  --pwa: sw.js ${(sw.gzip / 1000).toFixed(2)} kB gzip, ${sw.precache.length} files precached, ${sw.routes} routes`)
  if (analyze) log?.(analysis(report, routeSizes) + (cat && trim ? analysisText(cat, trim, { size: core?.gzip, fullSize: core?.full, note: trimNote }) : ''))
  const over = routeSizes.filter((r) => r.budget != null && r.gzip > r.budget)
  if (over.length) throw new Error(`qat compress: over budget:\n${over.map((r) => `  ${r.path}: ${(r.gzip / 1000).toFixed(2)} kB of ${(Number(r.budget) / 1000).toFixed(2)} kB (page(…, { budget })) — ${r.files.length} files: ${r.files.join(', ')}`).join('\n')}`)
  return { ...report, routes: routeSizes, ms, outDir, core, ...(sw ? { pwa: sw } : {}), ...(deployed ? { deploy: deployed } : {}), ...Object.fromEntries(Object.entries(extras).filter(([, v]) => v)) }
}

/** gzip sizes per chunk, the initial route's JS, and which packages each chunk holds */
function sizes(/** @type {any} */ outDir, /** @type {any} */ chunks, /** @type {any} */ cssOf, /** @type {any} */ manifest, /** @type {string} */ root) {
  const gz = (/** @type {string} */ file) => gzipSync(readFileSync(join(outDir, 'assets', file))).length
  const rows = chunks.map((/** @type {any} */ c) => ({
    file: c.fileName,
    entry: c.isEntry,
    route: c.facadeModuleId && !c.isEntry ? relativeURL(root, c.facadeModuleId) : null,
    gzip: gz(c.fileName),
    css: cssOf(c)?.entry ? 'inline' : (cssOf(c)?.name ?? null),
    packages: [...new Set(c.moduleIds.map((/** @type {any} */ m) => /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)|packages[\\/]([^\\/]+)[\\/]/.exec(m)).filter(Boolean).map((/** @type {any} */ m) => (m[1] ?? (m[2] === 'qat' ? 'qat' : '@qat/' + m[2])).replaceAll('\\', '/')))],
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
  const byFile = new Map(chunks.map((c) => [c.fileName, c]))
  const byModule = new Map(chunks.filter((c) => c.facadeModuleId).map((c) => [c.facadeModuleId, c]))
  const closure = (/** @type {string[]} */ files, /** @type {Set<string>} */ out = new Set()) => {
    for (const f of files) if (!out.has(f)) out.add(f), closure(byFile.get(f)?.imports ?? [], out)
    return out
  }
  const entry = chunks.filter((c) => c.isEntry && !c.facadeModuleId?.includes('routes.js')).map((c) => c.fileName)
  const rows = []
  for (const t of tables)
    for (const r of t.routes) {
      const modules = [...(r.layouts ?? []), r.file].map((spec) => byModule.get(join(dirname(t.file), spec)))
      const files = [...closure([...entry, ...modules.filter(Boolean).map((c) => c.fileName)])]
      rows.push({ path: r.path, gzip: files.reduce((n, f) => n + (Number(gz.get(f)) || 0), 0), budget: r.budget ?? null, files })
    }
  void root
  return rows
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

function copyDir(/** @type {any} */ from, /** @type {any} */ to) {
  const { readdirSync, statSync } = require_fs()
  for (const n of readdirSync(from)) {
    const a = join(from, n)
    const b = join(to, n)
    if (statSync(a).isDirectory()) mkdirSync(b, { recursive: true }), copyDir(a, b)
    else copyFileSync(a, b)
  }
}
import * as fs from 'node:fs'
const require_fs = () => fs
