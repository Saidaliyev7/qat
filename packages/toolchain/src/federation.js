// Federation in the toolchain (main spec §8, fix prompt B7). The convention is `qat.federate.js` in
// the app's root (no config file beyond it):
//
//   export default {
//     name: 'payments',
//     exposes: { './routes': './src/routes.js' },        // what other apps may import
//     remotes: { crm: 'https://crm.example/qat.json' },  // a shell: the remotes it boots with
//     shared: ['dayjs'],                                 // besides qat and @qatjs/*, always shared
//     framework: 'qat',                                  // or 'react' (exposes are React components)
//   }
//
// A federated build keeps shared packages out of the app's chunks: each is built once into
// assets/shared/ and imported by its bare name, which the import map resolves — so every app on the
// page uses one `qat`. `qat.json` lists the exposes and the shared versions; a shell's index.html
// gets the boot inline (`federate()` from @qatjs/federate/boot), which injects the import map and
// then imports the entry.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stamp } from '@qatjs/schemas'
import { entriesOf, packageDir } from './modules.js'

/**
 * qat.federate.js, or null (re-read on every call: dev reloads when it changes)
 * @param {string} root
 * @param {{ all: Record<string, string>, client: Record<string, any>, runtime?: string[] }} [env]
 * @returns {Promise<any>}
 */
export async function readFederation(root, env = { all: {}, client: {} }) {
  const file = join(root, 'qat.federate.js')
  if (!existsSync(file)) return null
  let cfg = (await import(pathToFileURL(file).href + '?t=' + statSync(file).mtimeMs)).default
  // a function gets the env: `({ env }) => ({ …, overrides: { token: env.PUBLIC_QAT_OVERRIDE_TOKEN } })`
  if (typeof cfg === 'function') cfg = await cfg({ env: { ...env.all, ...env.client }, mode: env.client.MODE })
  if (!cfg?.name || !/^[a-z][a-z0-9-]*$/.test(cfg.name)) throw new Error(`qat.federate.js: \`name\` must be a lowercase identifier (it becomes the import prefix: ${cfg?.name}/…)`)
  // a remote has no page of its own: what it needs from the deployment comes from the shell (federate({ env }))
  if (Object.keys(cfg.exposes ?? {}).length && env.runtime?.length) throw new Error(`qat.federate.js: a remote cannot have runtime variables (${env.runtime.join(', ')}): the shell passes values with federate({ env }) and the remote reads them with inject(ShellEnv)`)
  // an expose with a server entry (`{ client, server }`, additions §6.2.0): its client module is the `file`
  const exposes = Object.fromEntries(Object.entries(cfg.exposes ?? {}).map(([k, e]) => [k, e && typeof e === 'object' && e.client && !e.file ? { ...e, file: e.client } : e]))
  return { framework: 'qat', remotes: {}, shared: [], env: [], ...cfg, exposes }
}

/** the packages of a framework's runtime: shared as singletons by the framework remotes qat builds (B3) */
export const FRAMEWORK_RUNTIME = /^(vue|@vue\/[^/]+|@angular\/[^/]+|rxjs|tslib)(\/.*)?$/

/** the packages a party shares: qat, every @qatjs/* dependency (forced singletons, B7), and `shared` */
export function sharedPackages(/** @type {string} */ root, /** @type {any} */ cfg) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })
  // (@qatjs/federate's boot is inlined, the rest of it is bundled; a bridge is shared: federate() imports it)
  // (a shell that uses Vue or Angular itself shares it, the same singleton as its framework remotes')
  const own = deps.filter((d) => /^(vue|@angular\/(core|common|platform-browser|compiler)|rxjs|tslib)$/.test(d))
  const names = [...new Set(['@qatjs/core', ...deps.filter((d) => d.startsWith('@qatjs/') && d !== '@qatjs/federate'), ...own, ...(cfg.shared ?? [])])]
  return names
    .map((name) => {
      const dir = packageDir(name, root)
      if (!dir) return null
      const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
      // (only entries that are modules, and files: a package of subpaths alone — @qatjs/ui's components —
      // has no `.`, and its stylesheets are the page's, not shared modules — Phase 14 C)
      const entries = Object.fromEntries(Object.entries(entriesOf(p)).filter(([, f]) => /\.([cm]?js|[cm]?ts|jsx|tsx)$/.test(f) && existsSync(join(dir, f))).map(([sub, f]) => [sub === '.' ? name : name + sub.slice(1), join(dir, f)]))
      return { name, version: p.version, dir, entries, singleton: name.startsWith('@qatjs/') || FRAMEWORK_RUNTIME.test(name) }
    })
    .filter(Boolean)
}

/**
 * A shared module's import-map key (14 D, D324): what a federated build imports a shared package
 * by, and what the import map maps. Derived from the specifier alone — a shell and its remotes are
 * built apart and agree with no coordination — and invertible:
 *   @qatjs/core          → #q            @qatjs/core/<entry>   → #q/<entry>
 *   @qatjs/<pkg>         → #<pkg>        @qatjs/<pkg>/<entry>  → #<pkg>/<entry>
 *   anything else (vue, rxjs, a shared dayjs) → itself
 * (`#` starts no package name and no URL, so no key is ever another specifier; `q` is no
 * @qatjs package's name. Shorter than any name it stands for: a federated page no longer carries
 * the runtime's package names in every module that imports them — +135 B on examples/everything
 * after the @qatjs rename, 0 with the keys.)
 * @param {string} spec
 */
export const shareKey = (spec) => (spec === '@qatjs/core' ? '#q' : spec.startsWith('@qatjs/core/') ? '#q/' + spec.slice('@qatjs/core/'.length) : spec.startsWith('@qatjs/') ? '#' + spec.slice('@qatjs/'.length) : spec)
/** the specifier a key stands for (the inverse of shareKey) */
export const keyedSpec = (/** @type {string} */ key) => (key === '#q' ? '@qatjs/core' : key.startsWith('#q/') ? '@qatjs/core/' + key.slice(3) : key.startsWith('#') ? '@qatjs/' + key.slice(1) : key)

/**
 * A module's imports of shared packages, by their keys (qatjs dev: the modules it serves to a
 * federated page, as a build writes them — one key, dev and prod)
 * @param {string} code @param {(spec: string) => boolean} shared
 */
export const keyedImports = (code, shared) =>
  code.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*|\bexport\s*\*\s*from\s*)(['"])([^'"./][^'"]*)\2/g, (m, pre, q, spec) => (shared(spec) && shareKey(spec) !== spec ? `${pre}${q}${shareKey(spec)}${q}` : m))

/** a Rolldown plugin: each import of a shared package, external by its key (a federated build) */
export const keyedExternals = (/** @type {(spec: string) => boolean} */ shared) => ({
  name: 'qat-federation-keys',
  resolveId: (/** @type {string} */ id, /** @type {string | undefined} */ importer) => (importer && /^[^./]/.test(id) && shared(id) ? { id: shareKey(id), external: true } : null),
})

/** is `id` (a bare specifier) one of the shared packages or their entries? */
export const isShared = (/** @type {any} */ packages, /** @type {string} */ id) => packages.some((/** @type {any} */ p) => id === p.name || id.startsWith(p.name + '/'))

/**
 * Build the shared packages, each entry as its own module (other shared specifiers stay imports),
 * into <out>/assets/shared/. Returns the manifest's `shared`: { name: { version, imports } }.
 */
export async function buildShared(/** @type {string} */ root, /** @type {any} */ packages, /** @type {any} */ outDir, /** @type {{ minify?: boolean, units?: { cat: import('./units.js').Catalogue, trim: import('./units.js').Trim | null } | null }} */ { minify = true, units = null } = {}) {
  if (!packages.length) return {}
  const { rolldown } = await import('rolldown')
  const { fullDefine, trimmedOf } = await import('./units.js')
  /** @type {Record<string, any>} */
  const input = {}
  /** @type {Record<string, any>} */
  const specOf = {}
  for (const p of packages)
    for (const [spec, file] of Object.entries(p.entries)) {
      const key = spec.replace(/^@/, '').replace(/[^\w]+/g, '-')
      // (qat from dist/units, its unit flags defined: the shell's trimmed core, or the full one)
      input[key] = (p.name === '@qatjs/core' && units?.cat.exports[spec]) || file
      specOf[key] = spec
    }
  const bundle = await rolldown({
    input,
    cwd: root,
    platform: 'browser',
    // a shared module imports the other shared ones by their keys (one instance each on the page); a
    // framework's runtime too (a bridge's Vue or Angular is the import map's: the remotes' singleton)
    plugins: [keyedExternals((id) => isShared(packages, id) || FRAMEWORK_RUNTIME.test(id))],
    transform: { define: { ...(units ? (units.trim ? units.trim.define : fullDefine(units.cat)) : {}), 'import.meta.env.DEV': 'false' } },
    preserveEntrySignatures: 'strict',
    logLevel: 'silent',
  })
  const out = await bundle.write({ dir: join(outDir, 'assets/shared'), format: 'esm', minify, entryFileNames: '[name]-[hash].js', chunkFileNames: '[name]-[hash].js' })
  await bundle.close()
  /** @type {Record<string, any>} */
  const shared = {}
  for (const c of out.output)
    if (c.type === 'chunk' && c.isEntry) {
      const spec = specOf[c.name]
      const p = packages.find((/** @type {any} */ x) => spec === x.name || spec.startsWith(x.name + '/'))
      // a trimmed core names the units it left out (the boot refuses a remote that uses one)
      const trimmed = p.name === '@qatjs/core' && units?.trim ? { trimmed: trimmedOf(units.cat, units.trim), ...(units.trim.events ? { events: units.trim.events } : {}) } : {}
      shared[p.name] ??= { version: p.version, imports: {}, ...(p.singleton ? {} : { singleton: false }), ...trimmed }
      shared[p.name].imports[shareKey(spec)] = 'assets/shared/' + c.fileName
    }
  return shared
}

/**
 * Core trimming in a federated build: what the shared packages (all their entries, as built for
 * the page) use of the runtime.
 * @returns {Promise<import('./units.js').Finding[]>}
 */
export async function scanShared(/** @type {string} */ root, /** @type {any[]} */ packages, /** @type {import('./units.js').Catalogue} */ cat) {
  const { rolldown } = await import('rolldown')
  const { trimPlugins } = await import('./units.js')
  const units = trimPlugins(cat, root)
  /** @type {Record<string, string>} */
  const input = {}
  for (const p of packages) if (p.name !== '@qatjs/core') for (const [spec, file] of Object.entries(p.entries)) input[spec.replace(/^@/, '').replace(/[^\w]+/g, '-')] = /** @type {string} */ (file)
  if (!Object.keys(input).length) return []
  const b = await rolldown({ input, cwd: root, platform: 'browser', plugins: [units.scan], external: (id, importer) => !!importer && !id.startsWith('.') && !id.startsWith('/') && (isShared(packages, id) || FRAMEWORK_RUNTIME.test(id)), logLevel: 'silent' })
  await b.generate({ format: 'esm' })
  await b.close()
  // a shared @qatjs/resume (server-rendered routes) passes the app's own renderer calls to `dom`: it
  // needs no unit the parties' own code does not already declare
  const passThrough = /(^|\/)(packages\/resume|@qatjs\/resume)\/dist\//
  return units.findings.filter((f) => !(f.unit === '*' && passThrough.test(f.at.file) && /`dom` renderer/.test(f.syntax)))
}

/**
 * A shell's remotes' declared `uses` (their qat.json, read at build time). A remote that cannot be
 * read, or whose qat.json predates `uses`, is `missing`: the shell then keeps the full core.
 * @returns {Promise<{ uses: Record<string, string[]>, missing: string[] }>}
 */
export async function remoteUses(/** @type {Record<string, string>} */ remotes) {
  /** @type {Record<string, string[]>} */
  const uses = {}
  /** @type {string[]} */
  const missing = []
  await Promise.all(
    Object.entries(remotes).map(async ([name, url]) => {
      try {
        const r = await fetch(new URL(String(url)), { signal: AbortSignal.timeout(3000) })
        if (!r.ok) throw Error(String(r.status))
        const m = await r.json()
        if ((m.framework ?? 'qat') !== 'qat') return // (shares no qat: its bridge is a shared package of the shell)
        if (!Array.isArray(m.uses)) throw Error('no `uses` in its qat.json')
        uses[name] = m.uses
      } catch (e) {
        missing.push(`remote ${name} (${url}): ${/** @type {any} */ (e)?.message ?? e}`)
      }
    }),
  )
  return { uses, missing }
}

/**
 * What a shell's framework remotes cost (B3): their qat.json, read at build time; per framework, its
 * runtime once (the page loads one copy: per package, the largest any remote declares), the remotes
 * and exposes that use it. A remote built by its own tooling declares no runtime (it carries its own:
 * its exposes' size is its cost). Remotes that cannot be read are listed, not counted.
 * @returns {Promise<{ frameworks: { framework: string, runtime: number, remotes: string[], components: string[] }[], missing: string[] }>}
 */
export async function remoteFrameworks(/** @type {Record<string, string>} */ remotes) {
  /** @type {Map<string, { runtime: Map<string, number>, remotes: string[], components: string[] }>} */
  const by = new Map()
  /** @type {string[]} */
  const missing = []
  await Promise.all(
    Object.entries(remotes).map(async ([name, url]) => {
      try {
        const r = await fetch(new URL(String(url)), { signal: AbortSignal.timeout(3000) })
        if (!r.ok) throw Error(String(r.status))
        const m = await r.json()
        const fw = m.framework ?? 'qat'
        if (fw === 'qat') return
        // (one that shares its runtime, and one that carries its own, are two rows)
        const key = Object.values(m.shared ?? {}).some((/** @type {any} */ x) => x.gzip) ? fw : fw + ':own'
        const e = by.get(key) ?? { runtime: new Map(), remotes: /** @type {string[]} */ ([]), components: /** @type {string[]} */ ([]) }
        by.set(key, e)
        e.remotes.push(name)
        e.components.push(...Object.keys(m.exposes ?? {}).map((k) => name + k.slice(1)))
        for (const [pkg, s] of Object.entries(m.shared ?? {})) if (/** @type {any} */ (s).gzip) e.runtime.set(pkg, Math.max(e.runtime.get(pkg) ?? 0, /** @type {any} */ (s).gzip))
      } catch (e) {
        missing.push(`remote ${name} (${url}): ${/** @type {any} */ (e)?.message ?? e}`)
      }
    }),
  )
  const label = (/** @type {string} */ k) => { const [f, own] = k.split(':'); return ((/** @type {any} */ ({ vue: 'Vue', angular: 'Angular', react: 'React' }))[f] ?? f) + (own ? ' (own copy each)' : '') }
  const frameworks = [...by].map(([fw, e]) => ({ framework: label(fw), runtime: [...e.runtime.values()].reduce((a, b) => a + b, 0), remotes: e.remotes.sort(), components: e.components.sort() }))
  return { frameworks: frameworks.sort((a, b) => a.framework.localeCompare(b.framework)), missing }
}

/**
 * remotes.d.ts (`qatjs check` on a shell, B3): each remote's elements typed from its
 * custom-elements.json (beside its qat.json) — `interface QatRemoteElements { 'vuewidgets-stars':
 * RemoteElement<props, events> }` — so a prop or an event a bridged expose does not declare is a type
 * error in the shell. A type naming the remote's own types (`Order[]`) is kept as its shape's
 * outline (`any[]`): the shell does not have them. Returns the remotes read, and those that could not be.
 * @param {string} root
 */
export async function writeRemoteTypes(root) {
  const cfg = await readFederation(root)
  const file = join(root, 'remotes.d.ts')
  if (!cfg || !Object.keys(cfg.remotes ?? {}).length) return null
  const KNOWN = new Set(['string', 'number', 'boolean', 'null', 'undefined', 'unknown', 'any', 'object', 'Date', 'Record', 'Array', 'Promise', 'readonly', 'true', 'false', 'never', 'void'])
  const outline = (/** @type {string} */ t) => t.replace(/\b[A-Za-z_$][\w$]*\b/g, (n) => (KNOWN.has(n) ? n : 'any'))
  /** @type {string[]} */ const rows = []
  /** @type {string[]} */ const read = []
  /** @type {string[]} */ const missing = []
  await Promise.all(
    Object.entries(cfg.remotes).map(async ([name, url]) => {
      try {
        const r = await fetch(new URL('custom-elements.json', String(url)), { signal: AbortSignal.timeout(3000) })
        if (r.status === 404) return // (a remote without elements)
        if (!r.ok) throw Error(String(r.status))
        const m = await r.json()
        for (const mod of m.modules ?? [])
          for (const d of mod.declarations ?? []) {
            if (!d.customElement || !d.tagName) continue
            // (declared without a type, a React or a CLI-built remote's: any — its value is not known)
            const props = (d.members ?? []).filter((/** @type {any} */ x) => x.kind === 'field').map((/** @type {any} */ x) => `${JSON.stringify(x.name)}: ${x.type?.text ? outline(x.type.text) : 'any'}`)
            const events = (d.events ?? []).map((/** @type {any} */ e) => `${JSON.stringify(e.name)}: ${outline(/^CustomEvent<(.*)>$/.exec(e.type?.text ?? '')?.[1] ?? 'any').replace(/^unknown$/, 'any')}`)
            rows.push(`  ${JSON.stringify(d.tagName)}: import('@qatjs/core').RemoteElement<{ ${props.join('; ')} }, { ${events.join('; ')} }>`)
          }
        read.push(name)
      } catch (e) {
        missing.push(`${name} (${url}): ${/** @type {any} */ (e)?.message ?? e}`)
      }
    }),
  )
  // (a remote not reachable now — offline, not started — keeps the elements it had: its tags are
  // `<remote>-…`; dropping them would make every use of them a type error, Phase 14 C)
  const unread = Object.keys(cfg.remotes).filter((n) => !read.includes(n))
  if (unread.length && existsSync(file))
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const tag = /^ {2}"([^"]+)":/.exec(line)?.[1]
      if (tag && unread.some((n) => tag.startsWith(n + '-'))) rows.push(line)
    }
  const text = `// Generated by qatjs check from the remotes' custom-elements.json: do not edit.\n// (${read.sort().join(', ') || 'no remote'} read${missing.length ? `; not read: ${missing.sort().join('; ')}${unread.length && rows.length ? ' — their elements as they were' : ''}` : ''})\ninterface QatRemoteElements {\n${rows.sort().join('\n')}\n}\n`
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) (await import('node:fs')).writeFileSync(file, text)
  return { read, missing }
}

/** the boot code of @qatjs/federate as a classic script (it runs before any module) */
export async function bootCode(/** @type {string} */ root, { env = null } = {}) {
  const dir = packageDir('@qatjs/federate', root) ?? packageDir('@qatjs/federate', join(import.meta.dirname, '..'))
  if (!dir) throw new Error('qat federation: a shell with `remotes` needs @qatjs/federate as a dependency')
  const { build } = await import('esbuild')
  // dev: import.meta.env is the page's (remote URL overrides, the override panel); builds: DEV is false
  /** @type {Record<string, string>} */
  const define = env ? { 'import.meta.env': JSON.stringify(env) } : { 'import.meta.env.DEV': 'false', 'import.meta.env': '{}' }
  const r = await build({ entryPoints: [join(dir, 'dist/boot.js')], bundle: true, format: 'iife', globalName: '__qatFederate', minify: true, write: false, define, logLevel: 'error' })
  return (r.outputFiles ?? [])[0].text.trim()
}

/**
 * index.html of a federated shell: the boot inline in place of the entry's module script; it
 * imports the entry once the import map is in, after checking the remotes' units against a trimmed
 * core. A boot error (QatFederationError) is shown on the page: the app is not started in an
 * inconsistent state.
 */
/**
 * The shell's guard over the import map the boot makes (14 D, H2), run just before the boot appends
 * it: the shell's own shared packages stay the shell's (a remote that claims a newer `qat` no longer
 * replaces the runtime every module imports), a scope over the shell's own files is dropped (a
 * remote served at the shell's root could remap them), and `integrity` holds the shell's files'
 * hashes. Written by the toolchain around @qatjs/federate's boot, whose bytes are frozen.
 * @param {{ pin: Record<string, string>, base: string, integrity: Record<string, string> }} g
 */
export const bootGuard = (/** @type {{ pin: Record<string, string>, base: string, integrity: Record<string, string> }} */ g) =>
  `(function(g){var h=document.head,a=h.append;h.append=function(s){if(s&&s.type=='importmap'){h.append=a;var m=JSON.parse(s.textContent),u=function(x){return new URL(x,location.href).href},b=u(g.base);for(var k in g.pin)m.imports[k]=u(g.pin[k]);for(var c in m.scopes||{})if(b.indexOf(c)==0)delete m.scopes[c];m.integrity=g.integrity;s.textContent=JSON.stringify(m)}return a.apply(this,arguments)}})(${JSON.stringify(g)});`

export function bootHTML(/** @type {string} */ html, /** @type {any} */ { code, options, entries, shield }) {
  const scripts = [...html.matchAll(/<script\b[^>]*type=["']module["'][^>]*src=["']([^"']+)["'][^>]*><\/script>\s*/gi)]
  // in document order, one after the other (the dev client first: packages look for it)
  const imports = (entries ?? scripts.map((m) => m[1])).reduce((/** @type {any} */ chain, /** @type {any} */ src) => `${chain}.then(function(){return import(${JSON.stringify(src)})})`, '.then(function(){if(globalThis.__qat_env_error)throw globalThis.__qat_env_error})') // (a runtime env error stops the boot)
  const boot = `<script>${code}\n${shield ? bootGuard(shield) : ''}(function(o){globalThis.__qat_federation_pin=o.pin;return __qatFederate.federate(o).then(function(r){__qatFederate.checkUnits&&__qatFederate.checkUnits(o.shared,r)})})(${JSON.stringify(options)})${imports}.catch(function(e){console.error(e);document.body.insertAdjacentHTML('afterbegin','<pre data-qat-federation-error style="color:#b00;white-space:pre-wrap">'+String(e&&e.message||e).replace(/</g,'&lt;')+'</pre>')})</script>`
  for (const m of scripts) html = html.replace(m[0], '')
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, () => boot + '\n</head>') : boot + html
}

/** qat.json in dev: exposes point at the sources; shared packages come from the shell's import map */
export function devManifest(/** @type {string} */ root, /** @type {any} */ cfg, /** @type {any} */ { origin, imports = {}, bridged = null }) {
  // a bridged remote (B3): its exposes are the dev wrappers, its runtime shared from this server
  if (bridged) return { ...manifest(cfg, { exposes: bridged.exposes, shared: bridged.shared(origin, imports) }), dev: true, hmr: origin.replace(/^http/, 'ws') + '/__qat/hmr', imports: Object.fromEntries(Object.entries(imports).filter(([k, v]) => v && !FRAMEWORK_RUNTIME.test(k.replace(/\/$/, '')) && !k.startsWith('@qatjs/bridge-')).map(([k, v]) => [k, origin + v])) }
  const exposes = Object.fromEntries(Object.entries(cfg.exposes).map(([k, e]) => [k, typeof e === 'string' ? e.replace(/^\.\//, '') : { ...e, file: e.file.replace(/^\.\//, '') }]))
  const packages = sharedPackages(root, cfg)
  const shared = Object.fromEntries(packages.map((/** @type {any} */ p) => [p.name, { version: p.version, imports: {} }]))
  // this remote's own packages, from its dev server (federate() scopes them to this origin)
  // (a key, #q…, is a shared one's: the shell's map has it)
  const own = Object.fromEntries(Object.entries(imports).filter(([k]) => !k.startsWith('#') && !isShared(packages, k.replace(/\/$/, ''))).map(([k, v]) => [k, origin + v]))
  return { ...manifest(cfg, { exposes, shared: cfg.framework === 'qat' ? shared : {} }), dev: true, hmr: origin.replace(/^http/, 'ws') + '/__qat/hmr', imports: own }
}

/** qat.json */
export function manifest(/** @type {any} */ cfg, /** @type {any} */ { exposes, shared, uses }) {
  // `uses`: the runtime units this party's code needs (core trimming: a shell's core keeps the union)
  // (a framework remote qat builds shares its runtime: B3; one built by its own tooling passes none)
  // (`keys`: each import-map key its shared imports use, and the specifier it stands for — for tools
  // that show names: qatjs explain, devtools; the boot reads `imports` alone)
  const keys = Object.fromEntries(Object.values(shared ?? {}).flatMap((/** @type {any} */ s) => Object.keys(s.imports ?? {})).filter((k) => k.startsWith('#')).map((k) => [k, keyedSpec(k)]))
  return stamp('qat', { name: cfg.name, framework: cfg.framework, exposes, shared, ...(Object.keys(keys).length ? { keys } : {}), ...(cfg.framework === 'qat' && uses ? { uses } : {}), ...(cfg.env?.length && !Object.keys(cfg.remotes ?? {}).length ? { env: cfg.env } : {}) })
}

/**
 * What a shell gives its remotes (`env: ['PUBLIC_API_URL']` in its qat.federate.js): each name's
 * build-time value, or null for a runtime one (federate() reads it from #qat-env at boot).
 */
export function shellEnv(/** @type {any} */ cfg, /** @type {import('./types').Env} */ env) {
  /** @type {Record<string, unknown>} */
  const out = {}
  for (const k of cfg.env ?? []) {
    if (!k.startsWith('PUBLIC_')) throw new Error(`qat.federate.js: env ${k}: only PUBLIC_ variables can be given to remotes`)
    if (!(k in env.client) && !env.runtime.includes(k)) throw new Error(`qat.federate.js: env ${k} is not defined by any .env file`)
    out[k] = k in env.client ? env.client[k] : null
  }
  return out
}

/**
 * `qatjs check` on a shell: a remote's qat.json names what it expects from the shell (`env`); one
 * the shell does not give is an error. Remotes that cannot be reached are a warning.
 * @returns {Promise<import('@qatjs/compiler').Diagnostic[]>}
 */
export async function checkFederationEnv(/** @type {string} */ root) {
  const cfg = await readFederation(root)
  /** @type {any[]} */
  const out = []
  if (!cfg || !Object.keys(cfg.remotes).length) return out
  const given = new Set(cfg.env ?? [])
  // the remotes a route table mounts with `ssr: 'import'`
  const tables = ['src/routes.js', 'routes.js'].map((f) => join(root, f)).filter(existsSync).map((f) => readFileSync(f, 'utf8')).join('\n')
  const importsSSR = new Set([...tables.matchAll(/remote\(\s*['"]([\w-]+)['"][^)]*?ssr\s*:\s*['"]import['"]/g)].map((x) => x[1]))
  const at = { file: 'qat.federate.js', line: 1, col: 1, endLine: 1, endCol: 1, start: 0, end: 0 }
  for (const [name, url] of Object.entries(cfg.remotes)) {
    let m
    try {
      const r = await fetch(String(url), { signal: AbortSignal.timeout(2000) })
      m = await r.json()
    } catch {
      out.push({ ...at, code: 'QX-FEDERATION-UNREACHABLE', severity: 'warning', message: `remote ${name} (${url}) did not answer: what it expects from the shell is not checked` })
      continue
    }
    for (const k of m.env ?? []) if (!given.has(k)) out.push({ ...at, code: 'QX-FEDERATION-ENV', severity: 'error', message: `remote ${name} expects ${k} from the shell: add it to env in qat.federate.js (env: [${JSON.stringify(k)}])` })
    // (a bridged remote has no server entry: in a server-rendered route it is a fragment of its own server, or the browser's — B3)
    if ((m.framework ?? 'qat') !== 'qat' && importsSSR.has(name)) out.push({ ...at, code: 'QX-FEDERATION-SSR', severity: 'error', message: `remote ${name} is a ${m.framework} remote: \`ssr: 'import'\` is Qat-only (the shell's server imports a Qat remote's server entry). Use \`ssr: 'fragment'\` (its own server's HTML), or no \`ssr\` (the browser renders it)` })
  }
  return out
}

export const relativeTo = (/** @type {string} */ root, /** @type {any} */ f) => relative(root, f)

/**
 * What a React module exports: whether it has a default, every name, and the names that are
 * components (a function or a class whose name starts with a capital, a `const` of one).
 * @param {any} program
 * @returns {{ default: boolean, names: string[], components: string[] }}
 */
export function reactExports(program) {
  const out = { default: false, names: /** @type {string[]} */ ([]), components: /** @type {string[]} */ ([]) }
  const add = (/** @type {string} */ n, component = false) => (out.names.push(n), component && /^[A-Z]/.test(n) && out.components.push(n))
  for (const s of program.body) {
    if (s.type === 'ExportDefaultDeclaration') out.default = true
    if (s.type !== 'ExportNamedDeclaration') continue
    const d = s.declaration
    if (d?.type === 'FunctionDeclaration' || d?.type === 'ClassDeclaration') add(d.id.name, true)
    else if (d?.type === 'VariableDeclaration') for (const v of d.declarations) if (v.id.type === 'Identifier') add(v.id.name, /Function|Class|Call/.test(v.init?.type ?? ''))
    for (const sp of s.specifiers ?? []) {
      const n = sp.exported.name ?? sp.exported.value
      n === 'default' ? (out.default = true) : add(n, true)
    }
  }
  return out
}

/**
 * A `framework: 'react'` remote: each expose is wrapped as a bridge module (@qatjs/bridge-react's
 * `adapter`, with this remote's own React), built with React's JSX; nothing is shared.
 */
export async function compressReact(/** @type {string} */ root, /** @type {any} */ cfg, /** @type {any} */ { outDir, log, t0 }) {
  const { rmSync, writeFileSync, mkdirSync } = await import('node:fs')
  const { gzipSync } = await import('node:zlib')
  rmSync(outDir, { recursive: true, force: true })
  /** @type {Record<string, any>} */
  const wrappers = {}
  /** @type {Record<string, any>} */
  const input = {}
  const { parseSync } = await import('oxc-parser')
  const { readFileSync } = await import('node:fs')
  for (const [key, e] of Object.entries(cfg.exposes)) {
    const file = join(root, typeof e === 'string' ? e : e.file)
    const name = key.slice(2).replace(/[^\w]+/g, '-')
    // which export is the component (D375): the one `export` names; else the file's default; else
    // its one exported component. The wrapper imported the default, so `export function Rating`
    // failed the build with MISSING_EXPORT "default" — and a Vue or an Angular expose could name its own.
    const found = reactExports(parseSync(file, readFileSync(file, 'utf8')).program)
    const at = relative(root, file).replaceAll('\\', '/')
    const asked = typeof e === 'string' ? undefined : e.export
    let pick = 'default'
    if (asked) {
      if (asked !== 'default' ? !found.names.includes(asked) : !found.default) throw new Error(`qatjs federate: expose ${key}: ${at} exports no ${JSON.stringify(asked)} (it exports ${[...(found.default ? ['default'] : []), ...found.names].join(', ') || 'nothing'})`)
      pick = asked
    } else if (!found.default) {
      if (found.components.length !== 1) throw new Error(`qatjs federate: expose ${key}: ${at} has no default export and ${found.components.length ? 'more than one component' : 'no component'} (${found.names.join(', ') || 'no exports'}) — name it: exposes: { ${JSON.stringify(key)}: { file: ${JSON.stringify(typeof e === 'string' ? e : e.file)}, export: 'Name' } }`)
      pick = found.components[0]
    }
    wrappers['\0qat-expose:' + name] = `import { ${pick} as Component } from ${JSON.stringify(file)}\nimport { createElement } from 'react'\nimport { createRoot } from 'react-dom/client'\nimport { adapter } from '@qatjs/bridge-react/remote'\nexport default adapter(Component, { createElement, createRoot })\n`
    input[name] = '\0qat-expose:' + name
  }
  const { rolldown } = await import('rolldown')
  const bundle = await rolldown({
    input,
    cwd: root,
    platform: 'browser',
    plugins: [{ name: 'qat-expose', resolveId: (id) => (wrappers[id] ? id : null), load: (id) => wrappers[id] ?? null }],
    transform: { jsx: { runtime: 'automatic' }, define: { 'process.env.NODE_ENV': '"production"' } },
    logLevel: 'silent',
  })
  const out = await bundle.write({ dir: join(outDir, 'assets'), format: 'esm', minify: true, entryFileNames: '[name]-[hash].js', chunkFileNames: '[name]-[hash].js' })
  await bundle.close()
  /** @type {Record<string, any>} */
  const exposes = {}
  for (const [key, e] of Object.entries(cfg.exposes)) {
    const c = out.output.find((o) => o.type === 'chunk' && o.isEntry && o.name === key.slice(2).replace(/[^\w]+/g, '-'))
    if (!c) throw new Error(`qatjs federate: expose ${key} was not built`)
    exposes[key] = { ...(typeof e === 'string' ? {} : e), file: 'assets/' + c.fileName }
  }
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'qat.json'), JSON.stringify(manifest(cfg, { exposes, shared: {} }), null, 2))
  const chunks = out.output.filter((o) => o.type === 'chunk').map((c) => ({ file: c.fileName, entry: c.isEntry, route: null, gzip: gzipSync(c.code).length, css: null, packages: [], imports: c.imports }))
  const initial = chunks.filter((c) => c.entry).reduce((n, c) => n + c.gzip, 0)
  const ms = performance.now() - t0
  log?.(`qatjs compress (react remote ${cfg.name}) → ${relative(root, outDir)}/ in ${(ms / 1000).toFixed(2)} s: ${chunks.length} chunks, exposes ${(initial / 1000).toFixed(2)} kB gzip`)
  return { chunks, initial, ms, outDir }
}

/**
 * A remote of another framework built by its own tooling (`framework: 'angular'`, built by the
 * Angular CLI): qatjs federate compiles nothing — it finds each expose's file in `build` (a hashed
 * `main-ABC123.js` matches `main.js`) and writes qat.json next to it. The build stays as it is.
 */
export async function federateBuilt(/** @type {string} */ root, /** @type {any} */ cfg, /** @type {any} */ { outDir, log, t0 }) {
  const { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } = await import('node:fs')
  const { gzipSync } = await import('node:zlib')
  const build = join(root, cfg.build ?? 'dist')
  if (!existsSync(build)) throw new Error(`qatjs federate: no ${relative(root, build)} — build the ${cfg.framework} app first (its own CLI), then run qatjs federate`)
  const files = readdirSync(build)
  /** @type {Record<string, any>} */
  const exposes = {}
  for (const [key, e] of Object.entries(cfg.exposes)) {
    const want = typeof e === 'string' ? e : e.file
    const m = /^(.*?)(\.[^.]+)$/.exec(want)
    const hit = files.find((f) => f === want) ?? files.find((f) => m && new RegExp(`^${m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-[\\w-]+${m[2].replace('.', '\\.')}$`).test(f))
    if (!hit) throw new Error(`qatjs federate: expose ${key} (${want}) is not in ${relative(root, build)}`)
    exposes[key] = { ...(typeof e === 'string' ? {} : e), file: relative(outDir, join(build, hit)).replaceAll('\\', '/') }
  }
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'qat.json'), JSON.stringify(manifest(cfg, { exposes, shared: {} }), null, 2))
  const chunks = Object.values(exposes).map((e) => ({ file: e.file, entry: true, route: null, gzip: gzipSync(readFileSync(join(outDir, e.file))).length, css: null, packages: [], imports: [] }))
  const ms = performance.now() - t0
  log?.(`qatjs federate (${cfg.framework} remote ${cfg.name}, built by its own CLI) → ${relative(root, outDir)}/qat.json: ${chunks.length} exposes, ${(chunks.reduce((n, c) => n + c.gzip, 0) / 1000).toFixed(2)} kB gzip`)
  return { chunks, initial: chunks.reduce((n, c) => n + c.gzip, 0), ms, outDir }
}
