// A federated remote of another framework that qat builds (Phase 10 B3): `framework: 'vue'` or
// `'angular'` in qat.federate.js, without a `build` of its own tooling.
//
//   export default { name: 'ngorders', framework: 'angular', exposes: { './Orders': './src/orders.component.ts' } }
//
// Each expose is the component behind its bridge's remote adapter (@qatjs/bridge-vue/remote,
// @qatjs/bridge-angular/mount): its module carries the component only. The framework's runtime (vue;
// @angular/*, rxjs, tslib) and the bridge are left out of it and built once into assets/shared/,
// declared in qat.json as singletons with their gzip size: the shell's import map then loads one
// copy for every remote of that framework, and `qatjs compress --analyze` on the shell reports what
// it costs. Each expose's props and events come from the component (Vue's props and emits, an
// Angular class's inputs and outputs) unless qat.federate.js declares them; they go to qat.json (the
// shell's element) and custom-elements.json (the shell's `qatjs check` types the element from it).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { parseSync } from 'oxc-parser'
import { isAngularComponent } from './angular.js'
import { AOT_DEFS, angularAot, angularAotPlugin } from './angular-aot.js'
import { ANGULAR_DEFS, VUE_FLAGS } from './bridges.js'
import { keyedExternals, keyedSpec, manifest, shareKey } from './federation.js'
import { entriesOf, packageDir } from './modules.js'

/** the packages of a framework's runtime (shared, singletons) */
export const RUNTIME = {
  vue: /^(vue|@vue\/[^/]+)(\/.*)?$/,
  angular: /^(@angular\/[^/]+|rxjs|tslib)(\/.*)?$/,
}
// (federation.js's FRAMEWORK_RUNTIME is their union: a shell's shared build leaves them to the import map)
/** a bare specifier the remote shares: its framework's runtime, or a bridge */
const sharedSpec = (/** @type {'vue' | 'angular'} */ fw, /** @type {string} */ id) => RUNTIME[fw].test(id) || /^@qatjs\/bridge-/.test(id)
/** `@angular/core/rxjs-interop` → ['@angular/core', './rxjs-interop'] */
const split = (/** @type {string} */ spec) => {
  const m = /^(@[^/]+\/[^/]+|[^/]+)(\/.*)?$/.exec(spec)
  return [m?.[1] ?? spec, m?.[2] ? '.' + m[2] : '.']
}

/** a CSS file as a module that adds it to the page (a remote's expose brings its own styles) */
const cssModule = (/** @type {string} */ css) => `const s = document.createElement('style')\ns.textContent = ${JSON.stringify(css)}\ndocument.head.append(s)\n`

/**
 * A Vue single-file component, compiled with the app's own Vue (`vue/compiler-sfc`): `<script setup>`
 * with its template inlined, or a script and a template; its styles (scoped ones too) added by the module.
 * @param {string} root @param {string} code @param {string} file
 */
export async function compileSFC(root, code, file) {
  const req = createRequire(join(root, 'package.json'))
  // (a file URL: a bare path is no import specifier on Windows — D:\… — 14, CI)
  const sfc = await import(pathToFileURL(req.resolve('vue/compiler-sfc')).href)
  const { descriptor, errors } = sfc.parse(code, { filename: file })
  if (errors.length) throw new Error(`${file}: ${errors[0].message}`)
  const id = createHash('sha256').update(file).digest('hex').slice(0, 8)
  const scoped = descriptor.styles.some((/** @type {any} */ s) => s.scoped)
  let out = ''
  let lang = 'js'
  if (descriptor.script || descriptor.scriptSetup) {
    const script = sfc.compileScript(descriptor, { id, inlineTemplate: !!descriptor.scriptSetup, genDefaultAs: '_sfc_main' })
    lang = descriptor.scriptSetup?.lang ?? descriptor.script?.lang ?? 'js'
    out += script.content + '\n'
  } else out += 'const _sfc_main = {}\n'
  if (descriptor.template && !descriptor.scriptSetup) {
    const t = sfc.compileTemplate({ source: descriptor.template.content, filename: file, id, scoped, compilerOptions: { scopeId: scoped ? `data-v-${id}` : undefined } })
    out += t.code.replace(/\bexport function render\b/, 'function _sfc_render') + '\n_sfc_main.render = _sfc_render\n'
  }
  if (scoped) out += `_sfc_main.__scopeId = 'data-v-${id}'\n`
  const css = descriptor.styles.map((/** @type {any} */ s) => sfc.compileStyle({ source: s.content, filename: file, id: `data-v-${id}`, scoped: !!s.scoped }).code).join('\n')
  if (css) out += cssModule(css)
  return { code: out + 'export default _sfc_main\n', moduleType: lang === 'ts' ? 'ts' : 'js' }
}

/**
 * An expose's props and events, from its component's source: an Angular class's inputs (`input()`,
 * `input.required()`, `model()`, `@Input`) and outputs (`output()`, `@Output`, a model's
 * `xChange`), each with its type when written; a Vue component's `props` and `emits`
 * (`defineProps`, `defineEmits`, or the options object).
 * @param {string} code @param {string} file @param {'vue' | 'angular'} fw
 * A prop the component cannot do without is `required` (`input.required()`; Vue's `name: T` in
 * `defineProps<{…}>`, `required: true` in the options): `qatjs federate check` reads it (D371).
 * @returns {{ props: { name: string, type: string | null, required?: true }[], events: { name: string, type: string | null }[] }}
 */
export function componentApi(code, file, fw) {
  /** @type {{ name: string, type: string | null, required?: true }[]} */ const props = []
  /** @type {{ name: string, type: string | null }[]} */ const events = []
  const literal = (/** @type {any} */ n) => (!n ? null : n.type === 'Literal' ? (typeof n.value === 'number' ? 'number' : typeof n.value === 'string' ? 'string' : typeof n.value === 'boolean' ? 'boolean' : null) : n.type === 'ArrayExpression' ? 'unknown[]' : null)
  if (fw === 'angular') {
    const { program } = parseSync(file, code, { sourceType: 'module', lang: 'ts' })
    const src = (/** @type {any} */ n) => code.slice(n.start, n.end)
    const walk = (/** @type {any} */ n) => {
      if (!n || typeof n !== 'object') return
      if (Array.isArray(n)) return n.forEach(walk)
      if (n.type === 'PropertyDefinition' || n.type === 'MethodDefinition') {
        const name = n.key?.name
        const v = n.value
        const callee = v?.type === 'CallExpression' ? src(v.callee) : null
        const targ = v?.typeArguments?.params?.[0] ?? v?.typeParameters?.params?.[0]
        const deco = (/** @type {string} */ d) => (n.decorators ?? []).some((/** @type {any} */ x) => (x.expression.callee?.name ?? x.expression.name) === d)
        if (callee === 'input') props.push({ name, type: targ ? src(targ) : literal(v.arguments[0]) })
        else if (callee === 'input.required') props.push({ name, type: targ ? src(targ) : null, required: true })
        else if (callee === 'model') props.push({ name, type: targ ? src(targ) : literal(v.arguments[0]) }), events.push({ name: name + 'Change', type: targ ? src(targ) : literal(v.arguments[0]) })
        else if (callee === 'output') events.push({ name, type: targ ? src(targ) : null })
        else if (deco('Input')) props.push({ name, type: n.typeAnnotation ? src(n.typeAnnotation.typeAnnotation) : n.kind === 'set' && n.value.params[0]?.typeAnnotation ? src(n.value.params[0].typeAnnotation.typeAnnotation) : literal(v) })
        else if (deco('Output')) events.push({ name, type: v?.typeArguments?.params?.[0] ? src(v.typeArguments.params[0]) : null })
      }
      for (const k in n) if (k !== 'parent' && n[k] && typeof n[k] === 'object') walk(n[k])
    }
    walk(program)
    return { props, events }
  }
  // Vue: defineProps / defineEmits (script setup), or the options' props / emits
  const VUE_TYPES = { Number: 'number', String: 'string', Boolean: 'boolean', Array: 'unknown[]', Object: 'Record<string, unknown>', Function: '(...args: any[]) => any', Date: 'Date' }
  const typed = /defineProps<\s*\{([^}]*)\}\s*>/.exec(code)
  if (typed) for (const m of typed[1].matchAll(/([\w$]+)(\??)\s*:\s*([^;,\n]+)/g)) props.push({ name: m[1], type: m[3].trim(), ...(m[2] ? {} : { required: /** @type {true} */ (true) }) })
  // (the props object or array, its braces balanced: a prop's options are an object too)
  const at = /(?:defineProps\(|\bprops\s*:\s*)([{[])/.exec(code)
  let obj = null
  if (at) {
    let depth = 0
    const from = at.index + at[0].length - 1
    for (let i = from; i < code.length; i++) {
      if ('{['.includes(code[i])) depth++
      else if ('}]'.includes(code[i]) && --depth === 0) {
        obj = code.slice(from, i + 1)
        break
      }
    }
  }
  if (!typed && obj) {
    if (obj.startsWith('[')) for (const m of obj.matchAll(/['"]([\w$]+)['"]/g)) props.push({ name: m[1], type: null })
    // (each key with its type: `value: Number`, or `value: { type: Number, … }`)
    else for (const m of obj.slice(1, -1).matchAll(/(?:^|,)\s*([\w$]+)\s*:\s*(\{[^{}]*\}|[A-Z]\w*)/g)) props.push({ name: m[1], type: /** @type {any} */ (VUE_TYPES)[/type\s*:\s*([A-Z]\w*)/.exec(m[2])?.[1] ?? m[2]] ?? null, ...(/\brequired\s*:\s*true\b/.test(m[2]) ? { required: /** @type {true} */ (true) } : {}) })
  }
  const emitsTyped = /defineEmits<\s*\{([\s\S]*?)\}\s*>/.exec(code)
  if (emitsTyped) for (const m of emitsTyped[1].matchAll(/(?:\(\s*e\s*:\s*['"]([\w:-]+)['"]\s*(?:,\s*[\w$]+\s*:\s*([^)]+))?\)|['"]?([\w:-]+)['"]?\s*:\s*\[\s*(?:[\w$]+\s*:\s*)?([^\]]*)\])/g)) events.push({ name: m[1] ?? m[3], type: (m[2] ?? m[4] ?? '').trim() || null })
  const emits = !emitsTyped && /(?:defineEmits\(|\bemits\s*:\s*)\[([^\]]*)\]/.exec(code)
  if (emits) for (const m of emits[1].matchAll(/['"]([\w:-]+)['"]/g)) events.push({ name: m[1], type: null })
  return { props, events }
}

/**
 * The runtime the exposes import (and what that imports), built once into assets/shared/: each
 * specifier its own module, the others imported by name. Grows to the closure.
 * @param {string} root @param {'vue' | 'angular'} fw @param {Set<string>} specs @param {string} outDir
 */
async function buildRuntime(root, fw, specs, outDir, /** @type {ReturnType<typeof angularAot> | null} */ aot = null) {
  const { rolldown } = await import('rolldown')
  /** @type {Record<string, string>} */ const fileOf = {}
  /** @type {string[]} */ const dirs = [root]
  const resolveSpec = (/** @type {string} */ spec) => {
    const [name, sub] = split(spec)
    // (from the remote, else from a runtime package already found: pnpm keeps vue's @vue/* in its own folder)
    let dir = null
    for (const d of dirs) if ((dir = packageDir(name, d))) break
    if (dir && !dirs.includes(dir)) dirs.push(dir)
    if (!dir) throw new Error(`qatjs compress: ${spec} is not installed (the ${fw} remote's runtime)`)
    const entries = entriesOf(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')))
    const f = entries[sub]
    if (!f) throw new Error(`qatjs compress: ${name} has no entry ${sub} (imported as ${spec})`)
    return join(dir, f)
  }
  const options = (/** @type {Record<string, string>} */ input) => ({
    input,
    cwd: root,
    platform: /** @type {const} */ ('browser'),
    transform: { define: { ...(fw === 'vue' ? VUE_FLAGS : { ...ANGULAR_DEFS, ...AOT_DEFS }), 'process.env.NODE_ENV': '"production"' } },
    resolve: { conditionNames: ['browser', 'import', 'module', 'default'] },
    // (each shared one external by its import-map key, D324; Angular's packages linked: Material's
    // partial declarations in full, D269)
    plugins: [keyedExternals((id) => sharedSpec(fw, id)), ...(aot ? [angularAotPlugin(aot)] : [])],
    preserveEntrySignatures: /** @type {const} */ ('strict'),
    logLevel: /** @type {const} */ ('silent'),
  })
  const key = (/** @type {string} */ s) => s.replace(/^@/, '').replace(/[^\w]+/g, '-')
  // (to the closure: what the runtime's modules import of it, too)
  for (;;) {
    for (const s of specs) fileOf[s] ??= resolveSpec(s)
    const b = await rolldown(options(Object.fromEntries([...specs].map((s) => [key(s), fileOf[s]]))))
    const { output } = await b.generate({ format: 'esm' })
    await b.close()
    const more = output.flatMap((c) => (c.type === 'chunk' ? c.imports.map(keyedSpec) : [])).filter((i) => sharedSpec(fw, i) && !specs.has(i))
    if (!more.length) break
    for (const m of more) specs.add(m)
  }
  const b = await rolldown(options(Object.fromEntries([...specs].map((s) => [key(s), fileOf[s]]))))
  const out = await b.write({ dir: join(outDir, 'assets/shared'), format: 'esm', minify: true, entryFileNames: '[name]-[hash].js', chunkFileNames: '[name]-[hash].js' })
  await b.close()
  // each package: its entries' modules, and its gzip (with the chunks of its own code)
  /** @type {Record<string, any>} */ const shared = {}
  for (const c of out.output) {
    if (c.type !== 'chunk') continue
    const spec = c.isEntry ? [...specs].find((s) => key(s) === c.name) : null
    const name = spec ? split(spec)[0] : /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(c.moduleIds[0] ?? '')?.[1] ?? fw
    const dir = dirs.map((d) => packageDir(name, d)).find(Boolean)
    shared[name] ??= { version: dir ? JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version : '0.0.0', imports: {}, singleton: true, gzip: 0 }
    if (spec) shared[name].imports[shareKey(spec)] = 'assets/shared/' + c.fileName
    shared[name].gzip += gzipSync(c.code).length
  }
  return shared
}

/** is this remote one qat builds (a Vue or Angular one without a `build` of its own tooling)? */
export const isBridged = (/** @type {any} */ cfg) => !!cfg && (cfg.framework === 'vue' || cfg.framework === 'angular') && !cfg.build

/**
 * `qatjs dev` on a bridged remote: each expose's module in dev. It mounts the newest version of the
 * component (its module registers itself: devFooter), and remounts every instance it mounted, props
 * kept, when a newer one arrives — the host's HMR re-imports the changed file, its footer swaps.
 * @param {any} cfg @param {string} key the expose ('./Stars') @param {string} url the component's module, from the root
 */
export function devExpose(cfg, key, url) {
  const id = JSON.stringify(`${cfg.name}/${key.slice(2)}`)
  const bridge = cfg.framework === 'vue' ? `import { adapter } from '@qatjs/bridge-vue/remote'` : `import '@angular/compiler'\nimport { adapter } from '@qatjs/bridge-angular/mount'`
  return `// qatjs dev: the ${key} expose of ${cfg.name} (${cfg.framework}), remounted when its component changes
import ${JSON.stringify(url)}
${bridge}
const b = globalThis.__qat_bridged[${id}]
export default {
  mount(host, props, emit, events) {
    const i = { props: { ...props }, m: null, swap: () => (i.m?.unmount(), (i.m = adapter(b.c).mount(host, i.props, emit, events))) }
    i.swap()
    b.mounted.add(i)
    return { update: (p) => (Object.assign(i.props, p), i.m.update(p)), unmount: () => (b.mounted.delete(i), i.m.unmount()) }
  },
}
`
}

/**
 * The line a bridged expose's component module ends with in dev: it registers its component under
 * the expose's name, and swaps the mounted instances to a newer one (HMR). Null when the component's
 * name is not found (a re-import then swaps nothing, and the host reloads).
 * @param {any} cfg @param {string} key @param {string} code the transformed module
 */
export function devFooter(cfg, key, code) {
  const name = /\bexport\s+default\s+([A-Za-z_$][\w$]*)\s*;?\s*$/m.exec(code)?.[1] ?? /\bexport\s+(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/.exec(code)?.[1] ?? /\bexport\s*\{\s*([A-Za-z_$][\w$]*)\s+as\s+default\s*\}/.exec(code)?.[1]
  if (!name) return null
  return `\n;((k, c) => { const b = ((globalThis.__qat_bridged ??= {})[k] ??= { mounted: new Set() }); const swap = b.c && b.c !== c; b.c = c; if (swap) for (const i of b.mounted) i.swap() })(${JSON.stringify(`${cfg.name}/${key.slice(2)}`)}, ${name})\n`
}

/**
 * A bridged remote's dev manifest parts: its exposes (the dev wrappers, with the props and events of
 * their components) and its runtime, shared from this dev server (each package's entries from its
 * import map, absolute, singletons): two Vue remotes in dev load one Vue, as built ones do.
 * @param {string} root @param {any} cfg
 */
export function devBridged(root, cfg) {
  /** @type {'vue' | 'angular'} */ const fw = cfg.framework
  /** @type {Record<string, any>} */ const exposes = {}
  for (const [key, e] of Object.entries(cfg.exposes)) {
    const decl = typeof e === 'string' ? { file: e } : e
    const file = join(root, decl.file)
    const api = decl.file.startsWith('.') && existsSync(file) ? componentApi(readFileSync(file, 'utf8'), file, fw) : { props: [], events: [] }
    exposes[key] = { file: `@qatjs/expose/${key.slice(2).replace(/[^\w]+/g, '-')}.js`, props: decl.props ?? api.props.map((p) => p.name), events: decl.events ?? api.events.map((p) => p.name) }
  }
  const main = packageDir(fw === 'vue' ? 'vue' : '@angular/core', root)
  const versionOf = (/** @type {string} */ name) => {
    const dir = packageDir(name, root) ?? (main ? packageDir(name, main) : null)
    return dir ? JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version : ''
  }
  return {
    exposes,
    shared: (/** @type {string} */ origin, /** @type {Record<string, string>} */ imports) => {
      /** @type {Record<string, any>} */ const out = {}
      for (const [spec, url] of Object.entries(imports)) {
        if (!RUNTIME[fw].test(spec.replace(/\/$/, '')) || spec.endsWith('/')) continue
        const name = split(spec)[0]
        out[name] ??= { version: versionOf(name), imports: {}, singleton: true }
        out[name].imports[shareKey(spec)] = origin + url
      }
      return out
    },
  }
}

/**
 * `qatjs compress` (and `qatjs federate`) on a `framework: 'vue' | 'angular'` remote without a `build`.
 * @param {string} root @param {any} cfg readFederation's @param {{ outDir: string, log?: ((s: string) => void) | null, t0: number }} o
 */
export async function compressFramework(root, cfg, { outDir, log, t0 }) {
  /** @type {'vue' | 'angular'} */ const fw = cfg.framework
  rmSync(outDir, { recursive: true, force: true })
  const aot = angularAot(root)
  /** @type {Record<string, string>} */ const wrappers = {}
  /** @type {Record<string, string>} */ const input = {}
  /** @type {Record<string, any>} */ const api = {}
  for (const [key, e] of Object.entries(cfg.exposes)) {
    const decl = typeof e === 'string' ? { file: e } : e
    const local = decl.file.startsWith('.')
    const file = local ? join(root, decl.file) : decl.file
    const name = key.slice(2).replace(/[^\w]+/g, '-')
    const pick = decl.export ? `m[${JSON.stringify(decl.export)}]` : fw === 'angular' ? `m.default ?? Object.values(m).find((v) => typeof v === 'function' && 'ɵcmp' in v)` : 'm.default'
    wrappers['\0qat-expose:' + name] =
      fw === 'vue'
        ? `import * as m from ${JSON.stringify(file)}\nimport { adapter } from '@qatjs/bridge-vue/remote'\nexport default adapter(${pick})\n`
        : `import * as m from ${JSON.stringify(file)}\nimport { adapter } from '@qatjs/bridge-angular/mount'\nexport default adapter(${pick})\n`
    input[name] = '\0qat-expose:' + name
    api[key] = local && existsSync(file) ? componentApi(readFileSync(file, 'utf8'), file, fw) : { props: [], events: [] }
  }
  const { rolldown } = await import('rolldown')
  const bundle = await rolldown({
    input,
    cwd: root,
    platform: 'browser',
    resolve: { conditionNames: ['style', 'browser', 'import', 'module', 'default'] },
    plugins: [
      keyedExternals((id) => !id.startsWith('\0') && sharedSpec(fw, id)),
      {
        name: 'qat-expose',
        resolveId: (id) => (wrappers[id] ? id : null),
        load: (id) => wrappers[id] ?? null,
      },
      {
        name: 'qat-framework',
        async transform(code, id) {
          if (id.endsWith('.vue')) return compileSFC(root, code, id)
          // (ahead of time, as an app's: D269 — no template compiled in the browser)
          if (fw === 'angular' && isAngularComponent(id, code)) return { code: await aot.component(id), moduleType: 'js' }
          if (id.endsWith('.css')) return { code: cssModule(code), moduleType: 'js' }
          return null
        },
      },
    ],
    transform: { define: { ...(fw === 'vue' ? VUE_FLAGS : { ...ANGULAR_DEFS, ...AOT_DEFS }), 'process.env.NODE_ENV': '"production"' } },
    logLevel: 'silent',
  })
  const out = await bundle.write({ dir: join(outDir, 'assets'), format: 'esm', minify: true, entryFileNames: '[name]-[hash].js', chunkFileNames: '[name]-[hash].js' })
  await bundle.close()
  // the runtime the exposes import, once
  const specs = new Set(out.output.flatMap((c) => (c.type === 'chunk' ? c.imports.map(keyedSpec) : [])).filter((i) => sharedSpec(fw, i)))
  const shared = await buildRuntime(root, fw, specs, outDir, fw === 'angular' ? aot : null)
  /** @type {Record<string, any>} */ const exposes = {}
  for (const [key, e] of Object.entries(cfg.exposes)) {
    const decl = typeof e === 'string' ? { file: e } : e
    const c = out.output.find((o) => o.type === 'chunk' && o.isEntry && o.name === key.slice(2).replace(/[^\w]+/g, '-'))
    if (!c) throw new Error(`qatjs federate: expose ${key} was not built`)
    const { export: _x, ...rest } = decl
    void _x
    exposes[key] = { ...rest, file: 'assets/' + c.fileName, props: decl.props ?? api[key].props.map((/** @type {any} */ p) => p.name), events: decl.events ?? api[key].events.map((/** @type {any} */ p) => p.name) }
  }
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'qat.json'), JSON.stringify(manifest(cfg, { exposes, shared }), null, 2))
  const elements = elementsOf(cfg, exposes, api)
  const chunks = out.output.filter((o) => o.type === 'chunk').map((c) => ({ file: c.fileName, entry: c.isEntry, route: null, gzip: gzipSync(/** @type {any} */ (c).code).length, css: null, packages: [], imports: /** @type {any} */ (c).imports }))
  const initial = chunks.filter((c) => c.entry).reduce((n, c) => n + c.gzip, 0)
  const runtime = Object.values(shared).reduce((n, s) => n + s.gzip, 0)
  const ms = performance.now() - t0
  log?.(`qatjs compress (${fw} remote ${cfg.name}) → ${relative(root, outDir)}/ in ${(ms / 1000).toFixed(2)} s: ${Object.keys(exposes).length} exposes ${(initial / 1000).toFixed(2)} kB gzip; ${fw} runtime ${(runtime / 1000).toFixed(2)} kB gzip, shared (one copy for every ${fw} remote on the page)`)
  return { chunks, initial, ms, outDir, elements, runtime }
}

/** the exposes as custom-elements.json: `<remote-expose>`, its props typed from the component, its events */
function elementsOf(/** @type {any} */ cfg, /** @type {Record<string, any>} */ exposes, /** @type {Record<string, any>} */ api) {
  const kebab = (/** @type {string} */ p) => p.replace(/^\.\//, '').replace(/[A-Z]/g, (c, i) => (i ? '-' : '') + c.toLowerCase()).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const attr = (/** @type {string} */ p) => p.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
  return {
    $schema: 'https://unpkg.com/custom-elements-manifest@2.1.0/schema.json',
    schemaVersion: '2.1.0',
    readme: '',
    modules: Object.entries(exposes).map(([key, e]) => {
      const tag = `${cfg.name}-${kebab(key)}`
      const className = tag.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase())
      const typeOf = (/** @type {any[]} */ list, /** @type {string} */ n) => list.find((x) => x.name === n)?.type ?? null
      const props = e.props.map((/** @type {string} */ n) => ({ name: n, ...(typeOf(api[key].props, n) ? { type: { text: typeOf(api[key].props, n) } } : {}), ...(api[key].props.find((/** @type {any} */ x) => x.name === n)?.required ? { required: true } : {}) }))
      return {
        kind: 'javascript-module',
        path: e.file,
        declarations: [
          {
            kind: 'class',
            name: className,
            tagName: tag,
            customElement: true,
            description: `The ${key} expose of the ${cfg.name} remote (${cfg.framework}), defined in a Qat shell by @qatjs/bridge-${cfg.framework}.`,
            superclass: { name: 'HTMLElement' },
            attributes: props.filter((/** @type {any} */ p) => !p.type || /^(string|number|boolean)$/.test(p.type.text)).map((/** @type {any} */ p) => ({ name: attr(p.name), fieldName: p.name, ...(p.type ? { type: p.type } : {}) })),
            // (`required`: beyond the standard manifest, for qatjs federate check — D371)
            members: props.map((/** @type {any} */ p) => ({ kind: 'field', ...p })),
            events: e.events.map((/** @type {string} */ n) => ({ name: n, type: { text: `CustomEvent<${typeOf(api[key].events, n) ?? 'unknown'}>` } })),
          },
        ],
        exports: [{ kind: 'custom-element-definition', name: tag, declaration: { name: className, module: e.file } }],
      }
    }),
  }
}

