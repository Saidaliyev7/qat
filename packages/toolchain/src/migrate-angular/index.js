// `qatjs migrate` for Angular (Phase 10 B2): an Angular 17+ standalone app to Qat.
//
//   - a component (class + template) → a `.qx` component: signals → `state`/`derived`, inputs →
//     props, outputs → `emit`, `inject()`/constructor services → the service's module singleton,
//     lifecycle hooks → `mount`/`unmount`, `this.` gone; the template's control flow, bindings,
//     events, two-way bindings, pipes and refs → `.qx` blocks and attributes;
//   - a root service → a module whose singleton is the store (`providedIn: 'root'` is one per app);
//     HttpClient → a promise helper; the RxJS it recognizes → promises and signals (an HTTP chain's
//     `pipe(map|tap|catchError|switchMap|finalize)` and `subscribe`, `combineLatest` of requests,
//     `BehaviorSubject` as state, `toSignal`, `takeUntil(Destroyed)`), anything else `// TODO:qat`
//     naming the operator;
//   - reactive forms → @qatjs/form, `translate`/`jhiTranslate` → @qatjs/core/i18n's `t`, Angular Material's
//     common components → HTML and qat/ui, the routes → @qatjs/router.
//
// Each construct met is counted, converted or not: the coverage is what was automatic, and every
// unconverted one names the Angular feature or RxJS pattern.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { parseSync } from 'oxc-parser'
import { compile } from '@qatjs/compiler'
import { PIPES_MODULE, convertExpr, splitTop } from './expr.js'
import { ngForParams, parseTemplate } from './template.js'
import { MATERIAL, materialElement, menusOf } from './material.js'
import { tsAliases, viaAlias } from '../migrate-paths.js'
import { REQUEST_OPS, kindOf, opName, serviceStreams, valueOf } from './streams.js'

const posix = (/** @type {string} */ p) => p.split('\\').join('/')
const camel = (/** @type {string} */ s) => s[0].toLowerCase() + s.slice(1)
const pascal = (/** @type {string} */ s) => s.replace(/(^|[-_.])(\w)/g, (_, __, c) => c.toUpperCase())

/** walk an oxc AST, with the parent */
function walk(/** @type {any} */ n, /** @type {(n: any, parent: any) => void | boolean} */ f, /** @type {any} */ parent = null) {
  if (!n || typeof n !== 'object') return
  if (Array.isArray(n)) return n.forEach((x) => walk(x, f, parent))
  if (typeof n.type === 'string' && f(n, parent) === false) return
  for (const k in n) if (k !== 'parent' && n[k] && typeof n[k] === 'object') walk(n[k], f, n.type ? n : parent)
}

/** the app's source root: angular.json's project sourceRoot, else src */
export function sourceRoot(/** @type {string} */ dir) {
  try {
    const a = JSON.parse(readFileSync(join(dir, 'angular.json'), 'utf8'))
    for (const p of Object.values(/** @type {any} */ (a.projects ?? {}))) if (p.projectType === 'application' && p.sourceRoot) return join(dir, p.sourceRoot)
  } catch {}
  return existsSync(join(dir, 'src')) ? join(dir, 'src') : dir
}

function files(/** @type {string} */ d, /** @type {string[]} */ out = []) {
  for (const f of readdirSync(d)) {
    if (f === 'node_modules' || f.startsWith('.')) continue
    const p = join(d, f)
    if (statSync(p).isDirectory()) files(p, out)
    else if (/\.ts$/.test(f) && !/\.(spec|d)\.ts$|\.test\.ts$/.test(f)) out.push(p)
  }
  return out
}

/** a decorator's call: `@Component({…})` → { name, arg } */
const decoratorOf = (/** @type {any} */ cls, /** @type {string} */ name) => {
  for (const d of cls.decorators ?? []) {
    const e = d.expression
    if (e?.type === 'CallExpression' && e.callee?.name === name) return e.arguments[0] ?? {}
    if (e?.type === 'Identifier' && e.name === name) return {}
  }
  return null
}
/** an object literal's property */
const prop = (/** @type {any} */ obj, /** @type {string} */ key) => obj?.properties?.find((/** @type {any} */ p) => p.type === 'Property' && (p.key.name ?? p.key.value) === key)?.value ?? null

/**
 * The project, indexed: components, services, pipes, directives, route tables, by class and file.
 * @param {string} root
 */
export function indexProject(root) {
  /** @type {Map<string, any>} */ const classes = new Map() // class name → info
  /** @type {Map<string, any>} */ const selectors = new Map() // selector (element) → component
  /** @type {any[]} */ const routeFiles = []
  /** @type {Map<string, { text: string, ast: any }>} */ const parsed = new Map()
  // (tsconfig `paths` — `@shared`, `app/config` — read as the relative imports they name: the
  // converted files' names then apply to them, 14 D ng-matero, jhipster)
  let up = root
  for (let i = 0; i < 4 && !existsSync(join(up, 'tsconfig.json')) && dirname(up) !== up; i++) up = dirname(up)
  const aliases = tsAliases(up)
  for (const file of files(root)) {
    const read = readFileSync(file, 'utf8')
    const text = aliases.length ? read.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])([^'"./][^'"]*)\2/g, (m, pre, q, spec) => { const rel = viaAlias(aliases, file, spec); return rel ? pre + q + rel + q : m }) : read
    let ast
    try {
      ast = parseSync(file, text, { sourceType: 'module', lang: 'ts' }).program
    } catch {
      continue
    }
    parsed.set(file, { text, ast })
    walk(ast, (n) => {
      if (n.type !== 'ClassDeclaration' || !n.id) return
      const comp = decoratorOf(n, 'Component')
      const inj = decoratorOf(n, 'Injectable') ?? decoratorOf(n, 'Service')
      const pipe = decoratorOf(n, 'Pipe')
      const dir = decoratorOf(n, 'Directive')
      const kind = comp ? 'component' : pipe ? 'pipe' : dir ? 'directive' : inj ? 'service' : null
      if (!kind) return
      const info = { name: n.id.name, file, kind, node: n, meta: comp ?? pipe ?? dir ?? inj, root: inj ? prop(inj, 'providedIn')?.value === 'root' || !!decoratorOf(n, 'Service') : false }
      classes.set(n.id.name, info)
      if (comp) {
        const sel = prop(comp, 'selector')?.value
        for (const s of String(sel ?? '').split(',').map((x) => x.trim()).filter(Boolean)) if (/^[a-z][\w-]*$/.test(s)) selectors.set(s, info)
        ;/** @type {any} */ (info).selector = sel
      }
      if (pipe) /** @type {any} */ (info).pipeName = prop(pipe, 'name')?.value
    })
    if (/\bRoutes\b/.test(text) && /\bpath\s*:/.test(text)) routeFiles.push(file)
  }
  return { root, classes, selectors, routeFiles, parsed, /** @type {Map<string, string>} */ singletons: new Map(), /** @type {Map<string, any>} */ streams: new Map(), /** @type {Set<string>} */ provided: new Set(), /** @type {Map<string, boolean>} */ tokens: new Map(), /** @type {Set<string>} */ kept: new Set(), /** @type {string | null} */ bootstrap: /** @type {string | null} */ (null), /** @type {string | null} */ mainFile: /** @type {string | null} */ (null) }
}

/**
 * Convert an Angular app. Returns the files it would write and the coverage, in migrate's report shape.
 * @param {string} dir
 * @param {{ write?: boolean, keepUnconverted?: boolean }} [o]
 */
export function migrateAngularProject(dir, o = {}) {
  if (!o.keepUnconverted) return convertAll(resolve(dir), o, new Set())
  // --keep-unconverted: a component not converted in full stays Angular (bridged), with the app's
  // components its template uses (an Angular template renders Angular components only)
  const first = convertAll(resolve(dir), { ...o, write: false }, new Set())
  /** @type {Set<string>} */ const kept = new Set(first.partial)
  const uses = first.uses
  for (let grew = true; grew; ) {
    grew = false
    for (const k of [...kept]) for (const u of uses.get(k) ?? []) if (!kept.has(u)) kept.add(u), (grew = true)
  }
  return convertAll(resolve(dir), o, kept)
}

/**
 * @param {string} dir @param {{ write?: boolean }} o @param {Set<string>} kept the components left Angular
 * @returns {any}
 */
function convertAll(dir, o, kept) {
  const root = sourceRoot(dir)
  const project = indexProject(root)
  project.kept = kept
  project.singletons = new Map([...project.classes.values()].filter((c) => c.kind === 'service').map((c) => [camel(c.name), c.name]))
  project.streams = serviceStreams(project)
  // services a component provides (one instance each: provide/inject), tokens (by their factory)
  for (const c of project.classes.values()) if (c.kind === 'component') for (const p of providersList(c.meta)) if (project.classes.get(p)?.kind === 'service') project.provided.add(p)
  for (const [, { text }] of project.parsed) for (const m of text.matchAll(/export const ([\w$]+)\s*=\s*new InjectionToken\b[^(]*\(([^;]*)\)/g)) project.tokens.set(m[1], /\bfactory\s*:/.test(m[2]))
  // the component bootstrapApplication starts with: the routes' root layout
  for (const [file, { text, ast }] of project.parsed) {
    const m = /bootstrapApplication\(\s*([\w$]+)/.exec(text)
    if (!m) continue
    project.mainFile = file
    const imp = ast.body.find((/** @type {any} */ st) => st.type === 'ImportDeclaration' && st.specifiers.some((/** @type {any} */ sp) => sp.local.name === m[1]))
    if (imp) project.bootstrap = resolve(dirname(file), String(imp.source.value))
  }
  /** @type {any[]} */ const results = []
  const pipesOf = new Map([...project.classes.values()].filter((c) => c.kind === 'pipe' && c.pipeName).map((c) => [c.pipeName, camel(c.pipeName) + 'Pipe']))
  for (const [file, { text, ast }] of project.parsed) {
    const here = [...project.classes.values()].filter((c) => c.file === file)
    let r
    try {
      if (here.some((c) => c.kind === 'component' && project.kept.has(c.name))) r = { out: null, code: null, constructs: [], todos: [], bridged: here.filter((c) => c.kind === 'component').map((c) => c.name) }
      else if (here.filter((c) => c.kind === 'component').length > 1) r = convertComponents(file, text, ast, here.filter((c) => c.kind === 'component'), project, pipesOf)
      else if (here.some((c) => c.kind === 'component')) r = convertComponentFile(file, text, ast, project, pipesOf)
      else if (here.some((c) => c.kind === 'service')) r = convertServiceFile(file, text, ast, project)
      else if (here.some((c) => c.kind === 'pipe')) r = convertPipeFile(file, text, ast, project)
      else if (here.some((c) => c.kind === 'directive')) r = { out: file, code: text, constructs: here.map(() => ({ kind: 'directive (attribute or structural)', auto: false })), todos: ['an Angular directive: a Qat component, an action (`ref`) or an attribute binding does what it did'] }
      else if (project.routeFiles.includes(file)) r = convertRoutesFile(file, text, ast, project)
      else r = convertPlainFile(file, text, ast, project)
    } catch (e) {
      r = { out: file, code: text, constructs: [{ kind: 'file the converter could not read', auto: false }], todos: [String(/** @type {any} */ (e).message ?? e)], error: String(/** @type {any} */ (e).stack ?? e).split('\n').slice(0, 3).join(' ') }
    }
    results.push({ file, ...r })
    for (const e of /** @type {any} */ (r).extra ?? []) results.push(e)
  }
  // the helpers the converted code imports
  const helpers = join(root, 'qat-migrate')
  if (results.some((r) => /qat-migrate\/pipes\.js/.test(r.code ?? ''))) results.push({ file: join(helpers, 'pipes.js'), out: join(helpers, 'pipes.js'), code: PIPES_MODULE, constructs: [], todos: [], generated: true })
  if (results.some((r) => /qat-migrate\/outlet\.qx/.test(r.code ?? ''))) results.push({ file: join(helpers, 'outlet.qx'), out: join(helpers, 'outlet.qx'), code: `// Written by qatjs migrate: a route group without a component of its own (Angular's children\n// of a path with no component) renders its child here\nexport default function Outlet() {\n  return <qat-outlet />\n}\n`, constructs: [], todos: [], generated: true })
  if (results.some((r) => /qat-migrate\/snack-bar\.js/.test(r.code ?? ''))) results.push({ file: join(helpers, 'snack-bar.js'), out: join(helpers, 'snack-bar.js'), code: `// Written by qatjs migrate: MatSnackBar's open() on qat/ui's toast (\`qatjs add toast\`; put <Toaster /> once near the root)\nimport { toast } from '../ui/toast/toast.qx'\n\nexport const snackBar = {\n  open(message, action, config = {}) {\n    toast({ title: String(message), duration: config.duration, ...(action ? { action: { label: String(action), run: () => {} } } : {}) })\n  },\n}\n`, constructs: [], todos: [], generated: true })
  for (const pk of Object.values(PACKAGE_ELEMENTS)) if (results.some((r) => r.code?.includes(`qat-migrate/${pk.file}`))) results.push({ file: join(helpers, pk.file), out: join(helpers, pk.file), code: pk.code, constructs: [], todos: [], generated: true })
  if (results.some((r) => /qat-migrate\/lifecycle\.js/.test(r.code ?? ''))) results.push({ file: join(helpers, 'lifecycle.js'), out: join(helpers, 'lifecycle.js'), code: LIFECYCLE_MODULE, constructs: [], todos: [], generated: true })
  if (results.some((r) => /qat-migrate\/forms\.js/.test(r.code ?? ''))) results.push({ file: join(helpers, 'forms.js'), out: join(helpers, 'forms.js'), code: FORMS_MODULE, constructs: [], todos: [], generated: true })
  if (results.some((r) => /qat-migrate\/router\.js/.test(r.code ?? ''))) results.push({ file: join(helpers, 'router.js'), out: join(helpers, 'router.js'), code: ROUTER_MODULE, constructs: [], todos: [], generated: true })
  if (results.some((r) => /qat-migrate\/http\.js/.test(r.code ?? ''))) results.push({ file: join(helpers, 'http.js'), out: join(helpers, 'http.js'), code: HTTP_MODULE, constructs: [], todos: [], generated: true })
  // the converted components compile: an error counts against the coverage
  for (const r of results) {
    if (r.code != null && r.out && /\.(ts|js)$/.test(r.out)) {
      // a module the conversion wrote: it parses (an error counts against the coverage)
      const errs = parseSync(r.out, r.code, { sourceType: 'module', lang: r.out.endsWith('.ts') ? 'ts' : 'js' }).errors ?? []
      r.constructs.push(...errs.slice(0, 3).map(() => ({ kind: 'compile error (a module that does not parse)', auto: false })))
      r.errors = errs.slice(0, 3).map((/** @type {any} */ e) => `0:0 PARSE ${e.message}`)
      continue
    }
    if (!r.out?.endsWith('.qx')) continue
    /** @type {any[]} */ let ds = []
    for (let round = 0; round < 4; round++) {
      try {
        ds = compile(r.code, { filename: r.out, readFile: (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '') }).diagnostics.filter((d) => d.severity === 'error')
      } catch (e) {
        ds = [{ code: 'QX-CRASH', line: 0, col: 0, message: String(e) }]
      }
      // a name Qat reserves (`state`, `visible`, …) declared by the app: renamed, then compiled again
      const names = new Set(ds.filter((d) => d.code === 'QX-RESERVED').map((d) => /`([\w$]+)`/.exec(d.message)?.[1]).filter(Boolean))
      if (!names.size) break
      for (const n of names) {
        r.code = renameReserved(r.code, /** @type {string} */ (n))
        r.constructs.push({ kind: `component (a name Qat reserves, \`${n}\`, renamed \`${n}_\`)`, auto: true })
      }
    }
    r.constructs.push(...ds.map((d) => ({ kind: /^QX-A11Y/.test(d.code) ? `accessibility error in the source (${d.code}, Qat refuses it)` : `compile error ${d.code}`, auto: false, line: d.line })))
    r.errors = ds.map((d) => `${d.line}:${d.col} ${d.code} ${d.message}`)
  }
  // (what the output still uses of rxjs — an unconverted `new Subject()` — keeps its import: it
  // runs as it did until its TODO is done; dropped, the app stopped at start, 14 D ng-matero. And
  // Angular's `sig.asReadonly()` is a computed of it: on a Qat signal it was no function, 14 D jhipster)
  for (const r of results) {
    if (!r.code || !project.parsed.has(r.file)) continue
    if (/\.asReadonly\(\)/.test(r.code)) {
      r.code = r.code.replace(/((?:this\.)?[\w$]+)\.asReadonly\(\)/g, (/** @type {string} */ _, /** @type {string} */ x) => (r.constructs.push({ kind: 'signal asReadonly()', auto: true }), `computed(() => ${x}())`))
      if (!/import \{[^}]*\bcomputed\b[^}]*\} from '@qatjs\/core'/.test(r.code)) r.code = `import { computed } from '@qatjs/core'\n` + r.code
    }
    const body = r.code.split('\n').filter((/** @type {string} */ l) => !/^\s*import\b/.test(l)).join('\n')
    /** @type {Map<string, string[]>} */ const back = new Map()
    for (const st of /** @type {any} */ (project.parsed.get(r.file)).ast.body) {
      if (st.type !== 'ImportDeclaration' || !/^rxjs(\/|$)/.test(String(st.source.value)) || st.importKind === 'type') continue
      for (const sp of st.specifiers) {
        const n = sp.local.name
        if (sp.importKind === 'type' || !new RegExp(`(^|[^\\w$.])${n.replace(/\$/g, '\\$')}\\b`).test(body) || new RegExp(`\\b(const|let|var|function|class)\\s+${n.replace(/\$/g, '\\$')}\\b|import [^\\n]*\\b${n.replace(/\$/g, '\\$')}\\b`).test(r.code)) continue
        const src = String(st.source.value)
        back.set(src, [...(back.get(src) ?? []), sp.type === 'ImportSpecifier' && (sp.imported.name ?? sp.imported.value) !== n ? `${sp.imported.name ?? sp.imported.value} as ${n}` : n])
      }
    }
    if (back.size) r.code = [...back].map(([src, names]) => `import { ${names.join(', ')} } from ${JSON.stringify(src)}`).join('\n') + '\n' + r.code
  }
  // each unconverted construct's note, a `// TODO:qat` the agent (--ai) or a person resolves
  for (const r of results) {
    if (!r.code || !r.todos?.length) continue
    const notes = [...new Set(r.todos.map((/** @type {string} */ t) => `// TODO:qat ${t.replace(/\s+/g, ' ').trim()}`))]
    const lines = r.code.split('\n')
    let at = 0
    for (let i = 0; i < lines.length; i++) if (/^import\b.*from\s|^import\s+['"]/.test(lines[i])) at = i + 1
    lines.splice(at, 0, ...(at ? [''] : []), ...notes)
    r.code = lines.join('\n')
  }
  // index.html: Angular's (in the source root) → the app's root, its root element a #app, Qat's entry
  const ngIndex = join(root, 'index.html')
  if (existsSync(ngIndex) && project.mainFile) {
    const rootSel = project.bootstrap ? [...project.classes.values()].find((c) => c.kind === 'component' && project.bootstrap && c.file.startsWith(project.bootstrap))?.selector : null
    let html = readFileSync(ngIndex, 'utf8')
    html = rootSel ? html.replace(new RegExp(`<${rootSel}[^>]*>[\\s\\S]*?</${rootSel}>`), '<div id="app"></div>') : html.replace(/<body([^>]*)>/, '<body$1>\n    <div id="app"></div>')
    const styles = angularStyles(dir).map((f) => `    <link rel="stylesheet" href="/${f}" />`).join('\n')
    const entry = `/${posix(relative(dir, String(project.mainFile).replace(/\.ts$/, '.js')))}`
    html = html.replace(/<base href="[^"]*"\s*\/?>\s*/, '').replace('</head>', `${styles ? styles + '\n' : ''}  </head>`).replace('</body>', `    <script type="module" src="${entry}"></script>\n  </body>`)
    results.push({ file: ngIndex, out: join(dir, 'index.html'), code: html, constructs: [{ kind: 'index.html (the root element, Qat’s entry)', auto: true }], todos: [], moved: true })
  }
  // (the build's own esbuild plugins — jhipster's i18n merge, its defines — are code of the Angular
  // build: not converted; named, with what does it in Qat, 14 D jhipster)
  for (const plugin of angularBuildPlugins(dir)) results.push({ file: join(dir, plugin), out: null, code: null, constructs: [{ kind: 'angular.json build plugin (esbuild)', auto: false }], todos: [`${plugin}: an esbuild plugin of the Angular build — as a Rollup/Vite plugin in package.json#qat.plugins (resolveId/load for what it serves, a define for what it defines)`], generated: true })
  if (o.write) {
    for (const r of results) if (r.code != null && r.out) mkdirSync(dirname(r.out), { recursive: true }), writeFileSync(r.out, r.code)
    // the Angular files a converted file replaces (and a component's template file) go
    for (const r of results) {
      if (r.generated || r.bridged || !r.file || !existsSync(r.file)) continue
      if ((r.out && r.out !== r.file) || (r.out === null && r.code === null && !r.error)) rmSync(r.file)
      if (r.template && existsSync(r.template)) rmSync(r.template)
      for (const f of r.styles ?? []) if (existsSync(f)) rmSync(f)
    }
  }
  // (which components were not converted in full, and which of the app's components each one uses)
  const partial = results.filter((r) => r.out?.endsWith('.qx') && r.constructs.some((/** @type {any} */ c) => !c.auto && !/^accessibility/.test(c.kind))).flatMap((r) => [...project.classes.values()].filter((c) => c.file === r.file && c.kind === 'component').map((c) => c.name))
  /** @type {Map<string, string[]>} */ const uses = new Map()
  for (const c of project.classes.values()) if (c.kind === 'component') uses.set(c.name, (prop(c.meta, 'imports')?.elements ?? []).map((/** @type {any} */ e) => e.name).filter((/** @type {string} */ n) => project.classes.get(n)?.kind === 'component'))
  const bridged = results.filter((r) => r.bridged).flatMap((r) => r.bridged.map((/** @type {string} */ n) => ({ file: posix(relative(dir, r.file)), angular: n })))
  const all = results.flatMap((r) => r.constructs)
  /** @type {number} */ const bridgedConstructs = kept.size ? convertAllCount(dir, kept) : 0
  const auto = all.filter((c) => c.auto).length
  /** @type {Record<string, number>} */ const unresolved = {}
  for (const c of all) if (!c.auto) unresolved[c.kind] = (unresolved[c.kind] ?? 0) + 1
  /** @type {Record<string, { all: number, auto: number }>} */ const categories = {}
  for (const c of all) {
    const cat = categoryOf(c.kind)
    const e = (categories[cat] ??= { all: 0, auto: 0 })
    e.all++
    if (c.auto) e.auto++
  }
  return {
    to: 'qx',
    framework: 'angular',
    unresolved: Object.entries(unresolved).sort((a, b) => b[1] - a[1]),
    categories,
    files: results.map((r) => ({ file: posix(relative(dir, r.file)), components: [...project.classes.values()].filter((c) => c.file === r.file && c.kind === 'component').map((c) => c.name), out: r.out && posix(relative(dir, r.out)), constructs: r.constructs.length, auto: r.constructs.filter((/** @type {any} */ c) => c.auto).length, todos: r.todos, errors: r.errors ?? [], error: r.error, code: r.code })),
    constructs: all.length,
    auto,
    coverage: all.length ? auto / all.length : 1,
    bridged,
    bridgedConstructs,
    partial,
    uses,
  }
}

/** the constructs of the kept components, as the conversion counted them (what runs as Angular) */
/** @returns {number} */
function convertAllCount(/** @type {string} */ dir, /** @type {Set<string>} */ kept) {
  return convertAll(dir, { write: false }, new Set()).files.filter((/** @type {any} */ f) => f.components.some((/** @type {string} */ c) => kept.has(c))).reduce((/** @type {number} */ n, /** @type {any} */ f) => n + f.constructs, 0)
}

/**
 * A name Qat reserves, renamed `name_` where the app declares and reads it: not a property (`.state`),
 * not an object key (`{ state: … }`), not the macro's own call (`state(…)`).
 * @param {string} code @param {string} n
 */
export function renameReserved(code, n) {
  const N = n.replace(/\$/g, '\\$')
  return code.replace(new RegExp(`(^|[^\\w$.])${N}(?![\\w$])(?!\\s*\\()(?!\\s*:(?!:))`, 'g'), `$1${n}_`).replace(new RegExp(`([{,]\\s*)${N}_(\\s*:)`, 'g'), `$1${n}$2`)
}

/** a construct's category, for the per-category report */
function categoryOf(/** @type {string} */ kind) {
  if (/^pipe/.test(kind)) return 'pipes'
  if (/^(rxjs|observable|subscribe|BehaviorSubject|Subject|combineLatest|toSignal|async)/i.test(kind)) return 'RxJS'
  if (/^material (directive \[?)?mtx/i.test(kind) || /^element <[^>]+> \(a package/.test(kind) || /^package component/.test(kind)) return 'third-party components'
  if (/^(@if|@for|@switch|@defer|@let|\*ng|ng-template|ng-container|ng-content|interpolation|binding|event|two-way|ref|class binding|style binding|attribute binding|element|text)/.test(kind)) return 'templates'
  if (/^(input|output|model|signal|computed|effect|field|method|component|lifecycle|viewChild|host)/.test(kind)) return 'components'
  if (/^(service|inject|provider|HttpClient|interceptor|DI)/.test(kind)) return 'services and DI'
  if (/^(route|guard|router|resolver)/.test(kind)) return 'router'
  if (/^(form|validator)/.test(kind)) return 'forms'
  if (/^material (directive \[?)?mtx/i.test(kind) || /^element <[^>]+> \(a package/.test(kind)) return 'third-party components'
  if (/^(material|mat-)/.test(kind)) return 'Angular Material'
  if (/^(translate|i18n)/.test(kind)) return 'i18n'
  if (/^compile error/.test(kind)) return 'compile errors'
  if (/^accessibility/.test(kind)) return 'accessibility (the source’s)'
  return 'other'
}

// ---------------------------------------------------------------- the HTTP helper

/** HttpClient's calls, as promises (what the converted services return) */
const HTTP_MODULE = `// Written by qatjs migrate: HttpClient's calls as promises of the response's JSON — what the
// converted services return, and what \`load\` takes. Angular's interceptors run as they were
// written, with \`http.use(fn)\`: \`fn(req, next)\`, \`req.clone({ url, setHeaders, … })\`, and
// \`next(req)\` a promise of the response (the first used is the outermost, as in withInterceptors).
const request = (o) => ({
  ...o,
  clone(c = {}) {
    return request({
      ...this,
      ...('url' in c ? { url: c.url } : {}),
      ...('body' in c ? { body: c.body } : {}),
      ...('method' in c ? { method: c.method } : {}),
      headers: { ...this.headers, ...(c.headers ?? {}), ...(c.setHeaders ?? {}) },
      params: c.params instanceof HttpParams ? c.params : { ...this.params, ...(c.params ?? {}), ...(c.setParams ?? {}) },
    })
  },
})

/** Angular's HttpParams: immutable (set and append return a new one) */
export class HttpParams {
  constructor(o = {}) {
    this.map = new Map(Object.entries(o.fromObject ?? {}).map(([k, v]) => [k, [].concat(v).map(String)]))
  }
  with(k, vs) {
    const p = new HttpParams()
    p.map = new Map(this.map)
    vs === null ? p.map.delete(k) : p.map.set(k, vs)
    return p
  }
  set(k, v) {
    return this.with(k, [String(v)])
  }
  append(k, v) {
    return this.with(k, [...(this.map.get(k) ?? []), String(v)])
  }
  delete(k) {
    return this.with(k, null)
  }
  get(k) {
    return this.map.get(k)?.[0] ?? null
  }
  getAll(k) {
    return this.map.get(k) ?? null
  }
  has(k) {
    return this.map.has(k)
  }
  keys() {
    return [...this.map.keys()]
  }
  toString() {
    return new URLSearchParams([...this.map].flatMap(([k, vs]) => vs.map((v) => [k, v]))).toString()
  }
}

export const http = {
  base: '',
  /** @type {((req: any, next: (req: any) => Promise<any>) => any)[]} */
  interceptors: [],
  use(fn) {
    this.interceptors.push(fn)
  },
  async send(req) {
    const query = req.params instanceof HttpParams ? req.params.toString() : new URLSearchParams(Object.entries(req.params).filter(([, v]) => v != null).flatMap(([k, v]) => [].concat(v).map((x) => [k, String(x)]))).toString()
    const params = query ? '?' + query : ''
    const res = await fetch(this.base + req.url + params, {
      method: req.method,
      headers: { ...(req.body === undefined ? {} : { 'content-type': 'application/json' }), ...req.headers },
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
    })
    const text = await res.text()
    const data = text ? (/json/.test(res.headers.get('content-type') ?? '') ? JSON.parse(text) : text) : null
    if (!res.ok) throw Object.assign(new Error(res.statusText), { status: res.status, error: data, url: req.url })
    return req.observe === 'response' ? { body: data, headers: res.headers, status: res.status } : data
  },
  request(method, url, body, options = {}) {
    const run = (i, r) => (i < this.interceptors.length ? Promise.resolve(this.interceptors[i](r, (next) => run(i + 1, next))) : this.send(r))
    return run(0, request({ method, url, body, headers: options.headers ?? {}, params: options.params ?? {}, observe: options.observe }))
  },
  get(url, options) {
    return this.request('GET', url, undefined, options)
  },
  delete(url, options) {
    return this.request('DELETE', url, undefined, options)
  },
  post(url, body, options) {
    return this.request('POST', url, body, options)
  },
  put(url, body, options) {
    return this.request('PUT', url, body, options)
  },
  patch(url, body, options) {
    return this.request('PATCH', url, body, options)
  },
}
`

// ---------------------------------------------------------------- code rewriting

/**
 * A class body's member code, rewritten for a module or a component: `this.x` gone, signals read and
 * written as Qat state, outputs emitted, RxJS chains on HTTP as promises.
 * @param {string} code
 * @param {{ signals: Set<string>, states: Set<string>, outputs: Set<string>, services: Map<string, string>, methods: Set<string>, construct: (k: string, a: boolean) => void, todo: (t: string) => void, self?: string, forms?: Set<string>, angular?: Map<string, string>, setters?: Set<string> }} s
 */
export function rewriteThis(code, s) {
  let out = code
  // an accessor's write: this.x = v → set_x(v)
  if (s.setters?.size) out = out.replace(/\bthis\.([\w$]+)\s*=(?!=)\s*([^;\n]+)/g, (m, n, v) => (s.setters?.has(n) ? `set_${n}(${v.trim()})` : m))
  out = out.replace(/\bthis\.([\w$]+)\.set\(/g, (m, n) => (s.states.has(n) ? (s.construct('signal write', true), `__set(${n}, `) : m))
  out = out.replace(/\bthis\.([\w$]+)\.update\(/g, (m, n) => (s.states.has(n) ? (s.construct('signal update', true), `__update(${n}, `) : m))
  // an output: this.x.emit(v) → emit('x', v)
  out = out.replace(/\bthis\.([\w$]+)\.emit\(/g, (m, n) => (s.outputs.has(n) ? (s.construct('output emit', true), `emit('${n}', `) : m))
  // a signal read: this.x() → x
  out = out.replace(/\bthis\.([\w$]+)\(\s*\)/g, (m, n) => (s.signals.has(n) ? `${n}` : s.methods.has(n) ? `${n}()` : m))
  // a service or an Angular service: this.svc → its module singleton, this.http → http
  out = out.replace(/\bthis\.([\w$]+)\b/g, (m, n) => (s.services.has(n) ? /** @type {string} */ (s.services.get(n)) : s.angular?.has(n) ? /** @type {string} */ (s.angular.get(n)) : n))
  // (the set/update helpers, written as assignments: `x = v`, `x = (f)(x)`)
  out = unhelp(out)
  return out
}

/**
 * A local that has a member's name (`const params = this.params()`): renamed `params_`, so that once
 * `this.` is gone the member and the local are still two names.
 * @param {string} code @param {Set<string>} members
 */
export function unshadow(code, members) {
  const names = []
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\b|\(\s*([\w$]+)\s*(?::[^)=]*)?\)\s*=>|\b([\w$]+)\s*=>/g)) names.push(m[1] ?? m[2] ?? m[3])
  // (destructured: `([a, b]) =>`, `({ a, b }) =>`, `const [a, b] =`, `const { a, b } =`)
  for (const m of code.matchAll(/\(\s*[[{]([^\]}]*)[\]}]\s*(?::[^)=]*)?\)\s*=>|\b(?:const|let|var)\s+[[{]([^\]}]*)[\]}]\s*=/g)) for (const p of (m[1] ?? m[2]).split(',')) names.push(p.split(':').pop()?.split('=')[0].trim().replace(/^\.\.\./, '') ?? '')
  // (a function's own parameters: `function set_errors(errorList: Errors)`)
  for (const m of code.matchAll(/\bfunction\s*[\w$]*\s*\(([^)]*)\)/g)) for (const p of m[1].split(',')) names.push(p.split(/[:=]/)[0].trim().replace(/^\.\.\./, ''))
  for (const n of names) {
    if (!members.has(n) || !new RegExp(`\\bthis\\.${n.replace(/\$/g, '\\$')}\\b`).test(code)) continue
    code = code.replace(new RegExp(`(^|[^\\w$.])${n.replace(/\$/g, '\\$')}(?![\\w$])(?!\\s*:(?!:))`, 'g'), `$1${n}_`)
    // (in a parameter list a `:` is its type, not an object key)
    code = code.replace(new RegExp(`(\\(\\s*|,\\s*)${n.replace(/\$/g, '\\$')}(\\s*\\??:)`, 'g'), `$1${n}_$2`)
  }
  return code
}

/** `__set(x, v)` → `x = v`; `__update(x, f)` → `x = (f)(x)` (balanced) */
function unhelp(/** @type {string} */ s) {
  for (;;) {
    const m = /__(set|update)\(([\w$]+), /.exec(s)
    if (!m) return s
    const start = m.index
    let depth = 1
    let i = start + m[0].length
    let q = ''
    for (; i < s.length && depth; i++) {
      const c = s[i]
      if (q) {
        if (c === '\\') i++
        else if (c === q) q = ''
        continue
      }
      if (c === '"' || c === "'" || c === '`') q = c
      else if (c === '(') depth++
      else if (c === ')') depth--
    }
    const arg = s.slice(start + m[0].length, i - 1).replace(/,\s*$/, '')
    s = s.slice(0, start) + (m[1] === 'set' ? `(${m[2]} = ${arg})` : `(${m[2]} = (${arg})(${m[2]}))`) + s.slice(i)
  }
}

/** RxJS operators the converter turns into promise steps, and what each becomes */
const PROMISE_OPS = {
  map: (/** @type {string} */ a) => `.then(${a})`,
  tap: (/** @type {string} */ a) => `.then((v) => ((${a})(v), v))`,
  catchError: (/** @type {string} */ a) => `.catch(${a})`,
  switchMap: (/** @type {string} */ a) => `.then(${a})`,
  mergeMap: (/** @type {string} */ a) => `.then(${a})`,
  concatMap: (/** @type {string} */ a) => `.then(${a})`,
  exhaustMap: (/** @type {string} */ a) => `.then(${a})`,
  finalize: (/** @type {string} */ a) => `.finally(${a})`,
  take: () => '',
  first: () => '',
  takeUntil: () => '',
  takeUntilDestroyed: () => '',
  shareReplay: () => '',
  share: () => '',
  distinctUntilChanged: () => '',
}

/**
 * RxJS chains, by what their source is (streams.js): a request's `x.pipe(map(f), tap(g)).subscribe(h)`
 * → `x.then(f).then(…).then(h)`; a state's `subscribe` → an `effect` reading its value (`setup`
 * mode) or its current value (`handler` mode, or with `take(1)`); `combineLatest` of requests →
 * `Promise.all`; `subscribe({ next, error, complete })` → `.then(next, error).finally(complete)`.
 * A stream over time, or one it does not know, stays, counted unconverted with its name.
 * @param {string} code
 * @param {{ construct: (k: string, a: boolean) => void, todo: (t: string) => void, env?: import('./streams.js').Env, mode?: 'setup' | 'handler', used?: Set<string> }} s
 */
export function rewriteRx(code, s) {
  let out = code
  // (a statement list, an expression, or a class body)
  const direct = safeParse('x.ts', out)
  const asExpr = direct ? null : safeParse('x.ts', `(${out})`)
  const asClass = direct || asExpr ? null : safeParse('x.ts', `class X ${out}`)
  const ast = direct ?? asExpr ?? asClass
  const shift = direct ? 0 : asExpr ? -1 : -'class X '.length
  if (!ast) return simpleRx(out, s)
  /** @type {{ start: number, end: number, text: string }[]} */ const edits = []
  const src = (/** @type {any} */ n) => out.slice(n.start + shift, n.end + shift)
  /** a node's text, its own chains converted (an argument holding a chain) */
  const inner = (/** @type {any} */ n) => rewriteRx((n.type === 'FunctionExpression' && src(n).startsWith('(') ? 'function ' : '') + src(n), s)
  const isChain = (/** @type {any} */ n) => n?.type === 'CallExpression' && n.callee.type === 'MemberExpression' && (n.callee.property?.name === 'pipe' || n.callee.property?.name === 'subscribe')
  // (local variables holding a stream: `const observable = slug ? update(…) : create(…)`)
  if (s.env) {
    const locals = new Map(s.env.locals ?? [])
    walk(ast, (n) => {
      if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init) {
        const k = kindOf(n.init, /** @type {any} */ ({ ...s.env, locals }))
        if (k) locals.set(n.id.name, k)
      }
    })
    s = { ...s, env: { ...s.env, locals } }
  }
  /** @type {string[]} */ const kept = []
  walk(ast, (n) => {
    if (!isChain(n)) return
    const steps = []
    let cur = n
    while (isChain(cur)) {
      steps.unshift(cur)
      cur = cur.callee.object
    }
    const base = cur
    let ops = steps.filter((st) => st.callee.property.name === 'pipe').flatMap((st) => st.arguments)
    const sub = steps.find((st) => st.callee.property.name === 'subscribe')
    let kind = s.env ? kindOf(base, s.env) : 'request'
    // `router.events.pipe(filter((e) => e instanceof NavigationEnd), …)`: after each navigation
    const navEnd = base.type === 'MemberExpression' && base.property?.name === 'events' && /^(__router|router)$/.test(base.object.name ?? '') && opName(ops[0]) === 'filter' && /\bNavigationEnd\b/.test(src(ops[0]))
    if (navEnd) (ops = ops.slice(1)), (kind = 'state')
    const what = src(base).replace(/\s+/g, ' ').slice(0, 60)
    if (kind === null || kind === 'other') {
      const names = ops.map(opName).filter((o) => o && !REQUEST_OPS.has(o))
      s.construct(kind === null ? 'rxjs stream it does not know' : `rxjs stream over time${names.length ? ' (' + names.join(', ') + ')' : ''}`, false)
      edits.push({ start: n.start + shift, end: n.end + shift, text: `\u0001${kept.push(src(n)) - 1}\u0001` })
      s.todo(kind === null ? `\`${what}\`: a stream the converter does not know (not a request, not a BehaviorSubject) — a load, a signal or an effect` : `\`${what}\`${names.length ? ` with ${names.map((x) => '`' + x + '`').join(', ')}` : ''}: a stream over time — a signal, an effect, or a timer with its cleanup`)
      return false
    }
    // the promise the chain starts from
    let text
    let wrap = (/** @type {string} */ t) => t
    if (kind === 'request' && base.type === 'CallExpression' && /^(combineLatest|forkJoin)$/.test(base.callee.name ?? '')) {
      s.construct(`rxjs ${base.callee.name} of requests → Promise.all`, true)
      text = `Promise.all([${base.arguments[0].elements.map(inner).join(', ')}])`
    } else if (kind === 'request') text = inner(base)
    else if (kind === 'mixed') {
      const els = base.arguments[0].elements
      text = `Promise.all([${els.map((/** @type {any} */ e) => (kindOf(e, /** @type {any} */ (s.env)) === 'request' ? inner(e) : valueOf(e, /** @type {any} */ (s.env), inner))).join(', ')}])`
      s.construct('rxjs combineLatest of requests and state', false)
      s.todo(`\`${what}\`: requests with a state stream — the state is read once here; if it must re-run when the state changes, put it in an \`effect\``)
    } else {
      const value = navEnd ? '(routeChanged(), { url: location.pathname + location.search, urlAfterRedirects: location.pathname + location.search })' : valueOf(base, /** @type {any} */ (s.env), inner)
      if (value === null) return false
      if (navEnd) s.construct('router events (NavigationEnd) → effect on routeChanged()', true)
      const once = s.mode === 'handler' || ops.some((/** @type {any} */ o) => /^(take|first)$/.test(opName(o) ?? ''))
      if (!sub) {
        // a state chain as a value: a computed
        const v = valueOf(n, /** @type {any} */ (s.env), inner)
        if (v === null) return false
        if (s.mode === 'handler') {
          s.construct('rxjs state stream read once (a handler)', true)
          edits.push({ start: n.start + shift, end: n.end + shift, text: v })
        } else {
          s.construct('rxjs state stream → computed', true)
          s.used?.add('computed')
          edits.push({ start: n.start + shift, end: n.end + shift, text: `computed(() => ${v})` })
        }
        return false
      }
      s.construct(once ? 'rxjs state read once (a handler, or take(1))' : 'rxjs subscribe to state → effect', true)
      if (once) text = `Promise.resolve(${value})`
      else {
        text = 'Promise.resolve(v)'
        s.used?.add('untrack')
        wrap = (t) => `effect(() => {\n  const v = ${value}\n  untrack(() => ${t})\n})`
      }
    }
    for (const op of ops) {
      const o = opName(op)
      const fn = o ? /** @type {any} */ (PROMISE_OPS)[o] : null
      if (!fn) {
        s.construct(`rxjs operator ${o ?? '?'}`, false)
        s.todo(`the RxJS operator \`${o ?? src(op)}\`: it works on a stream over time; write it with signals, load, or a timer`)
        edits.push({ start: n.start + shift, end: n.end + shift, text: `\u0001${kept.push(src(n)) - 1}\u0001` })
        return false
      }
      s.construct(`rxjs operator ${o}`, true)
      const a0 = op.arguments[0]
      if (o === 'tap' && a0?.type === 'ObjectExpression') {
        const next = prop(a0, 'next')
        const error = prop(a0, 'error')
        text += `.then(${next ? `(v) => ((${inner(next)})(v), v)` : '(v) => v'}${error ? `, (e) => {\n  (${inner(error)})(e)\n  throw e\n}` : ''})`
      } else text += fn(op.arguments.map(inner).join(', '))
    }
    if (sub) {
      const a = sub.arguments
      if (a.length === 1 && a[0].type === 'ObjectExpression') {
        const next = prop(a[0], 'next')
        const error = prop(a[0], 'error')
        const complete = prop(a[0], 'complete')
        text += `${next || error ? `.then(${next ? inner(next) : '(v) => v'}${error ? ', ' + inner(error) : ''})` : ''}${complete ? `.finally(${inner(complete)})` : ''}`
      } else text += a.length ? `.then(${a.map(inner).join(', ')})` : ''
      s.construct('subscribe', true)
    }
    edits.push({ start: base.start + shift, end: n.end + shift, text: wrap(text) })
    return false
  })
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  // (the chains left as they were, back, untouched)
  return simpleRx(out, s).replace(/\u0001(\d+)\u0001/g, (m, k) => kept[+k])
}

/** `of(v)` → `Promise.resolve(v)`; `EMPTY` → a promise that never settles; `throwError(() => e)` → a rejection */
function simpleRx(/** @type {string} */ out, /** @type {{ construct: (k: string, a: boolean) => void }} */ s) {
  out = out.replace(/(^|[^\w$.])of\(/g, (m, pre) => (s.construct('rxjs of', true), pre + 'Promise.resolve('))
  out = out.replace(/\bSubscription\.EMPTY\b/g, 'null')
  out = out.replace(/(^|[^\w$.])EMPTY\b/g, (m, pre) => (s.construct('rxjs EMPTY', true), pre + 'new Promise(() => {})'))
  out = out.replace(/\bthrowError\(\s*\(\)\s*=>\s*(?!\{)/g, () => (s.construct('rxjs throwError', true), 'Promise.reject('))
  return out
}

// ---------------------------------------------------------------- services, pipes, plain files

/** imports: Angular's own removed (or replaced), the app's converted files' paths */
function rewriteImports(/** @type {string} */ text, /** @type {any} */ ast, /** @type {string} */ file, /** @type {any} */ project, /** @type {Set<string>} */ drop = new Set()) {
  /** @type {{ start: number, end: number, text: string }[]} */ const edits = []
  for (const st of ast.body) {
    // (a barrel's `export * from './x/x'`, `export { A } from './a'`: the converted file's name too, 14 D ng-matero)
    if ((st.type === 'ExportAllDeclaration' || st.type === 'ExportNamedDeclaration') && st.source && String(st.source.value).startsWith('.')) {
      const target = convertedPath(file, String(st.source.value), project)
      if (target !== st.source.value) edits.push({ start: st.source.start, end: st.source.end, text: JSON.stringify(target) })
      continue
    }
    if (st.type !== 'ImportDeclaration') continue
    const spec = String(st.source.value)
    if (/^@angular\/|^rxjs/.test(spec)) {
      edits.push({ start: st.start, end: st.end, text: '' })
      continue
    }
    if (spec.startsWith('.')) {
      const kept = st.specifiers.filter((/** @type {any} */ sp) => !drop.has(sp.local.name))
      if (!kept.length && st.specifiers.length) {
        edits.push({ start: st.start, end: st.end, text: '' })
        continue
      }
      const target = convertedPath(file, spec, project)
      // (a name the target declares only as a type: `import type`, which every build elides)
      const types = typesOf(file, spec, project)
      let typeLine = ''
      const typeOnly0 = st.importKind !== 'type' && kept.length > 0 && kept.every((/** @type {any} */ sp) => sp.type === 'ImportSpecifier' && types.has(sp.imported.name))
      if (!typeOnly0 && st.importKind !== 'type') {
        const tk = kept.filter((/** @type {any} */ sp) => sp.type === 'ImportSpecifier' && types.has(sp.imported.name))
        if (tk.length) {
          typeLine = `import type { ${tk.map((/** @type {any} */ sp) => (sp.imported.name === sp.local.name ? sp.local.name : `${sp.imported.name} as ${sp.local.name}`)).join(', ')} } from ${JSON.stringify(target)}\n`
          kept.splice(0, kept.length, ...kept.filter((/** @type {any} */ sp) => !tk.includes(sp)))
        }
      }
      const names = kept.map((/** @type {any} */ sp) => (sp.type === 'ImportDefaultSpecifier' ? sp.local.name : sp.type === 'ImportNamespaceSpecifier' ? `* as ${sp.local.name}` : sp.imported.name === sp.local.name ? sp.local.name : `${sp.imported.name} as ${sp.local.name}`))
      const def = kept.find((/** @type {any} */ sp) => sp.type === 'ImportDefaultSpecifier')
      const named = names.filter((/** @type {string} */ n) => !def || n !== def.local.name)
      const typeOnly = st.importKind === 'type' || typeOnly0
      edits.push({ start: st.start, end: st.end, text: typeLine + (kept.length ? `import ${typeOnly ? 'type ' : ''}${[def ? def.local.name : '', named.length ? `{ ${named.join(', ')} }` : ''].filter(Boolean).join(', ')} from ${JSON.stringify(target)}` : '') })
    }
  }
  let out = text
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out.replace(/\n{3,}/g, '\n\n')
}

/** the names a file declares as types only (interfaces, type aliases): what an import of them elides */
function typesOf(/** @type {string} */ file, /** @type {string} */ spec, /** @type {any} */ project) {
  const base = resolve(dirname(file), spec)
  const hit = [base, base + '.ts', join(base, 'index.ts')].find((p) => project.parsed.has(p))
  /** @type {Set<string>} */ const out = new Set()
  if (!hit) return out
  for (const st of project.parsed.get(hit).ast.body) {
    const d = st.type === 'ExportNamedDeclaration' ? st.declaration : st
    if (d?.type === 'TSInterfaceDeclaration' || d?.type === 'TSTypeAliasDeclaration') out.add(d.id.name)
  }
  return out
}

/** what an import of `spec` from `file` names after migration: a component's .qx, the rest with its extension */
/** an import of one binding, as the source wrote it: default, namespace, named or renamed (a
 * default written as `{ LabelResolve }` was undefined, 14 D jhipster) */
function importLineOf(/** @type {any} */ sp, /** @type {string} */ from) {
  if (!sp || sp.type === 'ImportSpecifier') {
    const imported = sp ? (sp.imported.name ?? sp.imported.value) : null
    return `import { ${imported && imported !== sp.local.name ? `${imported} as ${sp.local.name}` : sp ? sp.local.name : ''} } from ${JSON.stringify(from)}`
  }
  return `import ${sp.type === 'ImportNamespaceSpecifier' ? '* as ' : ''}${sp.local.name} from ${JSON.stringify(from)}`
}

function convertedPath(/** @type {string} */ file, /** @type {string} */ spec, /** @type {any} */ project) {
  const base = resolve(dirname(file), spec)
  const hit = [base, base + '.ts', join(base, 'index.ts')].find((p) => project.parsed.has(p))
  if (!hit) return spec
  const isComp = [...project.classes.values()].some((c) => c.file === hit && c.kind === 'component' && !project.kept.has(c.name))
  const out = isComp ? hit.replace(/(\.component)?\.ts$/, '.qx') : project.routeFiles.includes(hit) ? (/app\.routes\.ts$/.test(hit) ? join(dirname(hit), 'routes.js') : hit.replace(/\.ts$/, '.js')) : hit
  let rel = posix(relative(dirname(file), out))
  if (!rel.startsWith('.')) rel = './' + rel
  return rel
}

/** a root service: the class kept (its decorator and DI gone), its streams as what they are, and its singleton exported */
function convertServiceFile(/** @type {string} */ file, /** @type {string} */ text, /** @type {any} */ ast, /** @type {any} */ project) {
  /** @type {any[]} */ const constructs = []
  /** @type {string[]} */ const todos = []
  const construct = (/** @type {string} */ kind, /** @type {boolean} */ auto) => constructs.push({ kind, auto })
  const todo = (/** @type {string} */ t) => todos.push(t)
  /** @type {Set<string>} */ const used = new Set()
  /** @type {{ start: number, end: number, text: string }[]} */ const outer = []
  const singletons = []
  for (const st of ast.body) {
    const cls = st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration' ? st.declaration : st
    if (cls?.type !== 'ClassDeclaration' || !(decoratorOf(cls, 'Injectable') || decoratorOf(cls, 'Service'))) continue
    const info = project.classes.get(cls.id.name)
    const streams = project.streams.get(cls.id.name)
    construct(info.root ? 'service (providedIn root → a module singleton)' : 'service (provided by a component)', true)
    for (const d of cls.decorators) outer.push({ start: d.start, end: d.end, text: '' })
    /** @type {Map<string, string>} */ const services = new Map()
    /** @type {Map<string, string>} */ const angular = new Map()
    // edits inside the class body (offsets in the file)
    /** @type {{ start: number, end: number, text: string }[]} */ const inner = []
    const at = (/** @type {any} */ n) => text.slice(n.start, n.end)
    const env = { self: streams, services: project.streams, singletons: project.singletons }
    for (const m of cls.body.body) {
      // fields: inject(X) → the singleton or the Angular replacement
      if (m.type === 'PropertyDefinition' && m.value?.type === 'CallExpression' && m.value.callee.name === 'inject') {
        const t = m.value.arguments[0]?.name
        const r = injected(t, project, construct, todo)
        if (r) (r.service ? services : angular).set(m.key.name, r.as), inner.push({ start: m.start, end: m.end, text: '' })
        continue
      }
      if (m.type === 'PropertyDefinition' && m.value?.type === 'NewExpression' && /^(BehaviorSubject|ReplaySubject|Subject)$/.test(m.value.callee.name)) {
        const k = m.value.callee.name
        if (k === 'BehaviorSubject') {
          construct('BehaviorSubject → signal', true)
          const targs = m.value.typeArguments ?? m.value.typeParameters
          inner.push({ start: m.value.start, end: m.value.end, text: `signal${targs ? at(targs) : ''}(${m.value.arguments.map(at).join(', ')})` })
          used.add('signal')
        } else {
          construct(`${k} (a stream of events)`, false)
          todo(`a \`${k}\`: a stream of events; a signal (its latest value) or a callback list does what it did`)
        }
        continue
      }
      // a field derived from state: a computed
      if (m.type === 'PropertyDefinition' && m.value && streams.states.get(m.key.name) === 'derived') {
        const v = valueOf(m.value, env, at)
        if (v !== null) {
          construct('rxjs state stream → computed', true)
          inner.push({ start: m.value.start, end: m.value.end, text: `computed(() => ${v})` })
          used.add('computed')
        }
        continue
      }
      // constructor(private http: HttpClient, private x: X)
      if (m.type === 'MethodDefinition' && m.kind === 'constructor') {
        for (const p of m.value.params) {
          const param = p.type === 'TSParameterProperty' ? p.parameter : p
          const t = param.typeAnnotation?.typeAnnotation?.typeName?.name
          const name = param.name ?? param.left?.name
          const r = t ? injected(t, project, construct, todo) : null
          if (r && name) (r.service ? services : angular).set(name, r.as)
        }
        if (!m.value.body.body.length) inner.push({ start: m.start, end: m.end, text: '' })
        else construct('service constructor body (kept)', true)
      }
    }
    let body = text.slice(cls.body.start, cls.body.end)
    for (const e of inner.sort((x, y) => y.start - x.start)) body = body.slice(0, e.start - cls.body.start) + e.text + body.slice(e.end - cls.body.start)
    // the subjects' API on their signals: next → set, getValue → a read, asObservable → the signal
    const subjects = [...streams.states].filter(([, k]) => k === 'subject').map(([f]) => f)
    for (const f of subjects) {
      body = body
        .replace(new RegExp(`\\bthis\\.${f}\\.next\\(`, 'g'), () => (construct('BehaviorSubject next → set', true), `this.${f}.set(`))
        .replace(new RegExp(`\\bthis\\.${f}\\.(?:getValue\\(\\)|value\\b)`, 'g'), () => (construct('BehaviorSubject value → read', true), `this.${f}()`))
    }
    body = body.replace(/\bthis\.([\w$]+)\b/g, (m, n) => (services.has(n) ? /** @type {string} */ (services.get(n)) : angular.has(n) ? /** @type {string} */ (angular.get(n)) : m))
    body = rewriteRx(body, { construct, todo, env, mode: 'handler', used })
    body = angularApis(body, used, construct)
    for (const l of new Set([...body.matchAll(/\b__(router|route|fb|i18n|destroy|none)\b/g)].map((x) => x[1]))) construct(`Angular ${l} API`, false), todo(`an Angular ${l} call the converter does not know: its @qatjs/router or qat counterpart`)
    outer.push({ start: cls.body.start, end: cls.body.end, text: body })
    singletons.push(cls.id.name)
  }
  let code = text
  for (const e of outer.sort((x, y) => y.start - x.start)) code = code.slice(0, e.start) + e.text + code.slice(e.end)
  const reparsed = safeParse(file, code)
  code = reparsed ? rewriteImports(code, reparsed, file, project) : code
  const needs = (used.has('navigate') ? `import { navigate } from '@qatjs/router'\n` : '') + injectImports(code, file, project)
  code = tidy(needs + code) + singletons.filter((n) => !project.provided.has(n)).map((n) => `\n/** the app's one ${n} (providedIn: 'root') */\nexport const ${camel(n)} = new ${n}()\n`).join('')
  return { out: file, code, constructs, todos }
}

/**
 * Angular's router and lifecycle services, by what they became: `navigate([…])` → `navigate(path)`,
 * the snapshot's params → `params()`, its query → the URL's, `DestroyRef.onDestroy` → `unmount`.
 * @param {string} t @param {Set<string>} used @param {(k: string, a: boolean) => void} construct
 */
function angularApis(t, used, construct) {
  const hit = (/** @type {string} */ k, /** @type {string} */ r, /** @type {string | undefined} */ u = undefined) => (construct(k, true), u && used.add(u), r)
  return t
    .replace(/\b__router\.navigate\(\s*(\[[^\]]*\])\s*(?:,\s*\{[^}]*\})?\)/g, (m, a) => hit('router navigate', `navigate(${routerLink(a)})`, 'navigate'))
    .replace(/\b__router\.navigateByUrl\(/g, () => hit('router navigateByUrl', 'navigate(', 'navigate'))
    .replace(/\b__route(?:\.parent\??)?\.snapshot\.params(?:\[['"]([\w$]+)['"]\]|\.([\w$]+))/g, (m, a, b) => hit('route params', `params().${a ?? b}`, 'params'))
    .replace(/\b__route(?:\.parent\??)?\.snapshot\.paramMap\.get\(['"]([\w$]+)['"]\)/g, (m, a) => hit('route params', `params().${a}`, 'params'))
    .replace(/\b__route\.snapshot\.queryParams(?:\[['"]([\w$]+)['"]\]|\.([\w$]+))/g, (m, a, b) => hit('route query', `new URLSearchParams(location.search).get(${JSON.stringify(a ?? b)})`))
    .replace(/\b__route\.snapshot\.queryParamMap\.get\(['"]([\w$]+)['"]\)/g, (m, a) => hit('route query', `new URLSearchParams(location.search).get(${JSON.stringify(a)})`))
    .replace(/\b__route\.snapshot\.url\b/g, () => hit('route url', `location.pathname.split('/').filter(Boolean).map((path) => ({ path }))`))
    .replace(/\btakeUntilDestroyed\(__destroy\)/g, 'takeUntilDestroyed()')
    .replace(/\b__faLibrary\.add(?:Icons|IconPacks)\(/g, () => hit('FaIconLibrary addIcons → library.add', 'faLibrary.add('))
    .replace(/\b__destroy\.onDestroy\(/g, () => hit('DestroyRef onDestroy → unmount', 'unmount('))
}

/** a component's `providers: [...]`: the class names and `{ provide: X }` keys */
function providersList(/** @type {any} */ meta) {
  const list = prop(meta, 'providers')
  if (list?.type !== 'ArrayExpression') return []
  return list.elements.map((/** @type {any} */ e) => (e.type === 'Identifier' ? e.name : e.type === 'ObjectExpression' ? prop(e, 'provide')?.name : null)).filter(Boolean)
}

/** what `inject(X)` / a constructor parameter of type X becomes: the app's service singleton, or an Angular service's replacement */
function injected(/** @type {string} */ t, /** @type {any} */ project, /** @type {(k: string, a: boolean) => void} */ construct, /** @type {(t: string) => void} */ todo) {
  const info = project.classes.get(t)
  if (info?.kind === 'service' && project.provided.has(t)) return construct('inject (a service a component provides) → inject()', true), { service: false, as: `inject(${t})`, local: true }
  if (info?.kind === 'service') return construct('inject (the app’s service)', true), { service: true, as: camel(t) }
  if (project.tokens.has(t)) return project.tokens.get(t) ? (construct('inject (a token with a root factory) → its constant', true), { service: false, as: t }) : (construct('inject (a token) → inject()', true), { service: false, as: `inject(${t})`, local: true })
  if (t === 'HttpClient') return construct('HttpClient → the http helper', true), { service: false, as: 'http' }
  if (t === 'Router') return construct('inject Router → @qatjs/router', true), { service: false, as: '__router' }
  if (t === 'ActivatedRoute') return construct('inject ActivatedRoute → params()', true), { service: false, as: '__route' }
  if (t === 'DestroyRef') return construct('inject DestroyRef (cleanup is automatic)', true), { service: false, as: '__destroy' }
  if (t === 'FormBuilder' || t === 'NonNullableFormBuilder') return construct('inject FormBuilder → @qatjs/form', true), { service: false, as: '__fb' }
  if (t === 'TranslateService') return construct('inject TranslateService → @qatjs/core/i18n', true), { service: false, as: '__i18n' }
  if (t === 'FaIconLibrary') return construct('inject FaIconLibrary → svg-core library', true), { service: false, as: '__faLibrary' }
  if (t === 'MatSnackBar') return construct('inject MatSnackBar → qat/ui toast', true), { service: false, as: '__snackBar' }
  if (t === 'ChangeDetectorRef' || t === 'NgZone' || t === 'ElementRef' || t === 'Renderer2' || t === 'Injector') return construct(`inject ${t} (not needed: Qat updates the DOM itself)`, true), { service: false, as: '__none' }
  if (!t) return null
  construct(`inject ${t}`, false)
  todo(`\`inject(${t})\`: an Angular or package service — its Qat counterpart, or a module of your own`)
  return null
}

/** the imports a converted module needs: the services' singletons and the http helper it now names */
function injectImports(/** @type {string} */ code, /** @type {string} */ file, /** @type {any} */ project, component = false) {
  const lines = []
  for (const c of project.classes.values()) {
    if (c.kind !== 'service' || c.file === file) continue
    const name = camel(c.name)
    if (new RegExp(`(^|[^\\w$.])${name}\\b`).test(code) && !new RegExp(`import [^\\n]*\\b${name}\\b`).test(code)) {
      let rel = posix(relative(dirname(file), c.file))
      if (!rel.startsWith('.')) rel = './' + rel
      lines.push(`import { ${name} } from ${JSON.stringify(rel)}`)
    }
  }
  if (!component && /(^|[^\w$.])routeChanged\(\)/.test(code) && !/import \{[^}]*\brouteChanged\b/.test(code)) lines.push(`import { routeChanged } from ${JSON.stringify(helperPath(file, project, 'router.js'))}`)
  if (!component && /(^|[^\w$.])params\(\)/.test(code) && !/import \{[^}]*\bparams\b/.test(code)) lines.push(`import { params } from '@qatjs/router'`)
  if (/(^|[^\w$.])faLibrary\.add\(/.test(code)) lines.push(`import { library as faLibrary } from '@fortawesome/fontawesome-svg-core'`)
  if (/\b__snackBar\b/.test(code)) lines.push(`import { snackBar as __snackBar } from ${JSON.stringify(helperPath(file, project, 'snack-bar.js'))}`)
  const needsHttp = /(^|[^\w$.])http\s*\.\s*(get|post|put|delete|patch|request)\b/.test(code) && !/import \{ http \}/.test(code)
  const needsParams = /\bHttpParams\b/.test(code) && !/import \{[^}]*\bHttpParams\b/.test(code)
  if (needsHttp || needsParams) lines.push(`import { ${[needsHttp && 'http', needsParams && 'HttpParams'].filter(Boolean).join(', ')} } from ${JSON.stringify(helperPath(file, project, 'http.js'))}`)
  const qat = ['signal', 'computed', 'effect', 'untrack'].filter((n) => (n === 'signal' || !component) && new RegExp(`(^|[^\\w$.])${n}(<(?:[^<>]|<[^<>]*>)*>)?\\(`).test(code) && !new RegExp(`import \\{[^}]*\\b${n}\\b[^}]*\\} from '@qatjs/core'`).test(code))
  if (qat.length && !/\.qx$/.test(file)) lines.push(`import { ${qat.join(', ')} } from '@qatjs/core'`)
  else if (qat.includes('signal')) lines.push(`import { signal } from '@qatjs/core'`)
  return lines.length ? lines.join('\n') + '\n' : ''
}

const helperPath = (/** @type {string} */ file, /** @type {any} */ project, /** @type {string} */ name) => {
  let rel = posix(relative(dirname(file), join(project.root, 'qat-migrate', name)))
  if (!rel.startsWith('.')) rel = './' + rel
  return rel
}

/** a pipe: its class kept, its decorator gone, and its transform exported as a function */
function convertPipeFile(/** @type {string} */ file, /** @type {string} */ text, /** @type {any} */ ast, /** @type {any} */ project) {
  /** @type {any[]} */ const constructs = []
  let code = text
  const edits = []
  const fns = []
  for (const st of ast.body) {
    const cls = st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration' ? st.declaration : st
    if (cls?.type !== 'ClassDeclaration' || !decoratorOf(cls, 'Pipe')) continue
    for (const d of cls.decorators) edits.push({ start: d.start, end: d.end, text: '' })
    const info = project.classes.get(cls.id.name)
    constructs.push({ kind: 'pipe (the app’s) → a function', auto: true })
    fns.push(`\n/** the \`${info.pipeName}\` pipe, as a function */\nexport const ${camel(info.pipeName)}Pipe = (value, ...args) => the${cls.id.name}.transform(value, ...args)\nconst the${cls.id.name} = new ${cls.id.name}()\n`)
  }
  for (const e of edits.sort((a, b) => b.start - a.start)) code = code.slice(0, e.start) + e.text + code.slice(e.end)
  const re = safeParse(file, code)
  return { out: file, code: (re ? rewriteImports(code, re, file, project) : code) + fns.join(''), constructs, todos: [] }
}

/** a model, a utility, an interceptor, a guard: kept, with imports rewritten; Angular's APIs in it counted */
function convertPlainFile(/** @type {string} */ file, /** @type {string} */ text, /** @type {any} */ ast, /** @type {any} */ project) {
  text = String(text)
  /** @type {any[]} */ const constructs = []
  /** @type {string[]} */ const todos = []
  if (/implements HttpInterceptor\b/.test(text)) constructs.push({ kind: 'interceptor (a class)', auto: false }), todos.push('a class HTTP interceptor: its intercept(req, next) as a function, then `http.use(fn)` (qat-migrate/http.js)')
  if (/HttpInterceptorFn/.test(text)) {
    // a functional interceptor: the same function, `next(req)` a promise; app.config's withInterceptors uses it
    const c = (/** @type {string} */ k, /** @type {boolean} */ a) => constructs.push({ kind: k, auto: a })
    c('interceptor (functional) → http.use()', true)
    const used = new Set()
    let code = convertGuardCode(rewriteImports(text, ast, file, project), project, c, (t) => todos.push(t), used, new Set(['next']))
    code = [used.has('navigate') ? `import { navigate } from '@qatjs/router'` : '', injectImports(code, file, project).trim(), code].filter(Boolean).join('\n')
    return { out: file, code: tidy(code), constructs, todos }
  }
  if (/export const [\w$]+\s*:\s*(?:CanActivateFn|CanActivateChildFn|CanMatchFn|ResolveFn<[^=]*>)\s*=\s*\(|const [\w$]+\s*=\s*\([^)]*ActivatedRouteSnapshot/.test(text) || (/\binject\(\s*Router\s*\)/.test(text) && /export const [\w$]+\s*=\s*\(/.test(text) && !/CanDeactivateFn/.test(text))) {
    // a functional guard's file: its function, for ngGuard
    const used = new Set()
    const c = (/** @type {string} */ k, /** @type {boolean} */ a) => constructs.push({ kind: k, auto: a })
    let code = convertGuardCode(rewriteImports(text, ast, file, project), project, c, (t) => todos.push(t), used)
    code = [used.has('navigate') ? `import { navigate } from '@qatjs/router'` : '', used.has('urlTree') ? `import { urlTree } from ${JSON.stringify(helperPath(file, project, 'router.js'))}` : '', injectImports(code, file, project).trim(), code].filter(Boolean).join('\n')
    if (/\bstate\.url\b/.test(code)) c('guard reads the target URL (state.url: the current one in Qat)', false), todos.push('`state.url` in a guard: @qatjs/router runs the guard before the URL changes, so it is the current URL, not the target')
    c(/ResolveFn/.test(text) ? 'route resolver (functional)' : 'route guard (functional)', true)
    return { out: file, code: tidy(code), constructs, todos }
  }
  if (/CanActivateFn|CanMatchFn|CanDeactivateFn|ResolveFn/.test(text)) constructs.push({ kind: 'guard or resolver (functional)', auto: false }), todos.push('a route guard or resolver: a `guard(() => …)` or a route `load` in routes.js does what it did')
  if (/bootstrapApplication\(/.test(text)) {
    constructs.push({ kind: 'bootstrap', auto: true })
    const rootRoutes = project.routeFiles.find((/** @type {string} */ f) => /app\.routes\.ts$/.test(f))
    let routesSpec = rootRoutes ? posix(relative(dirname(file), join(dirname(rootRoutes), 'routes.js'))) : './routes.js'
    if (!routesSpec.startsWith('.')) routesSpec = './' + routesSpec
    const cfg = /bootstrapApplication\([^,]+,\s*([\w$]+)/.exec(text)?.[1]
    const cfgImport = cfg ? ast.body.find((/** @type {any} */ st) => st.type === 'ImportDeclaration' && st.specifiers.some((/** @type {any} */ sp) => sp.local.name === cfg)) : null
    const cfgFile = cfgImport ? [resolve(dirname(file), String(cfgImport.source.value)) + '.ts'].find((p) => project.parsed.has(p) && /withInterceptors|provideAppInitializer/.test(project.parsed.get(p).text)) : null
    let cfgSpec = cfgFile ? posix(relative(dirname(file), cfgFile)) : ''
    if (cfgSpec && !cfgSpec.startsWith('.')) cfgSpec = './' + cfgSpec
    const hasInit = !!cfgFile && /provideAppInitializer/.test(project.parsed.get(cfgFile).text)
    return { out: file.replace(/\.ts$/, '.js'), code: `// Written by qatjs migrate: the app starts here (bootstrapApplication → render)\nimport { render } from '@qatjs/core'\n${cfgSpec ? `import ${hasInit ? `{ initializers } from ` : ''}${JSON.stringify(cfgSpec)}\n` : ''}import routes from ${JSON.stringify(routesSpec)}\n${hasInit ? '\nfor (const init of initializers) init()\n' : ''}\nrender(routes, document.getElementById('app'))\n`, constructs, todos }
  }
  if (/ApplicationConfig/.test(text)) return convertAppConfig(file, text, ast, project)
  // an InjectionToken: a root factory's value, or a key for provide/inject
  text = text.replace(/new InjectionToken\s*(<(?:[^<>]|<[^<>]*>)*>)?\s*\(\s*(['"`][^'"`]*['"`])\s*(?:,\s*\{[^}]*?factory\s*:\s*([^}]+?)\s*,?\s*\})?\s*\)/g, (m, t, desc, factory) => (constructs.push({ kind: factory ? 'InjectionToken (a root factory) → its value' : 'InjectionToken → a provide key', auto: true }), factory ? `(${factory.trim()})()` : `Symbol(${desc})`))
  ast = safeParse(file, text) ?? ast
  const usesAngular = ast.body.some((/** @type {any} */ st) => st.type === 'ImportDeclaration' && /^@angular\/|^rxjs/.test(String(st.source.value)))
  if (!usesAngular) return { out: file, code: rewriteImports(text, ast, file, project), constructs, todos }
  const c = (/** @type {string} */ k, /** @type {boolean} */ a) => constructs.push({ kind: k, auto: a })
  let code = rewriteImports(text, ast, file, project).replace(/\binject\(\s*([\w$]+)\s*\)/g, (m, n) => (project.singletons.has(camel(n)) ? (c('inject (the app’s service)', true), camel(n)) : m))
  code = rewriteRx(code, { construct: c, todo: (t) => todos.push(t), env: { self: null, services: project.streams, singletons: project.singletons }, mode: 'handler' })
  return { out: file, code: tidy(injectImports(code, file, project) + code), constructs, todos }
}

/**
 * app.config.ts, converted in place and imported by main.js before it renders: the HTTP interceptors
 * (`withInterceptors([...])` → `http.use`, in order), the app initializers (`provideAppInitializer`
 * → `initializers`, run before render), and the file's own functions they call, converted.
 * The other providers are migrate's elsewhere (provideRouter → routes.js) or not needed.
 */
function convertAppConfig(/** @type {string} */ file, /** @type {string} */ text, /** @type {any} */ ast, /** @type {any} */ project) {
  /** @type {any[]} */ const constructs = [{ kind: 'app config (providers)', auto: true }]
  /** @type {string[]} */ const todos = []
  const c = (/** @type {string} */ k, /** @type {boolean} */ a) => constructs.push({ kind: k, auto: a })
  const importOf = new Map(ast.body.filter((/** @type {any} */ st) => st.type === 'ImportDeclaration').flatMap((/** @type {any} */ st) => st.specifiers.map((/** @type {any} */ sp) => [sp.local.name, String(st.source.value)])))
  const specOf = new Map(ast.body.filter((/** @type {any} */ st) => st.type === 'ImportDeclaration').flatMap((/** @type {any} */ st) => st.specifiers.map((/** @type {any} */ sp) => [sp.local.name, sp])))
  const list = /withInterceptors\(\s*\[([^\]]*)\]/.exec(text)?.[1].split(',').map((x) => x.trim()).filter(Boolean) ?? []
  for (const n of list) c('interceptor registration → http.use()', importOf.has(n))
  // the initializers: provideAppInitializer(fn), { provide: APP_INITIALIZER, useFactory }
  /** @type {string[]} */ const inits = []
  /** @type {any} */ let configStmt = null
  walk(ast, (n) => {
    if (n.type === 'CallExpression' && n.callee.name === 'provideAppInitializer' && n.arguments[0]) inits.push(text.slice(n.arguments[0].start, n.arguments[0].end))
    if (n.type === 'ObjectExpression' && prop(n, 'provide')?.name === 'APP_INITIALIZER') c('app initializer (APP_INITIALIZER, a factory with deps)', false), todos.push('an APP_INITIALIZER provider: its factory in `initializers`')
  })
  for (const st of ast.body) if (/ApplicationConfig/.test(text.slice(st.start, st.end)) && st.type !== 'ImportDeclaration') configStmt = st
  const used = new Set()
  const conv = (/** @type {string} */ t) => convertGuardCode(t.replace(/(^|[^\w$.])EMPTY\b/g, '$1undefined'), project, c, (x) => todos.push(x), used, undefined, 'setup')
  // the file's own code (its helpers), without the config object
  const own = ast.body.filter((/** @type {any} */ st) => st.type !== 'ImportDeclaration' && st !== configStmt && !/^TS(Interface|TypeAlias|ModuleDeclaration)|^TSModule/.test(st.type) && !/declare global/.test(text.slice(st.start, st.end))).map((/** @type {any} */ st) => text.slice(st.start, st.end))
  const helpers = own.length ? convertSetup(conv(own.join('\n\n')), project, c, used) : ''
  for (let i = 0; i < inits.length; i++) c('app initializer → run before render', true)
  const initCode = inits.map((t) => convertSetup(conv(t), project, c, used))
  const lines = [
    `// Written by qatjs migrate from ${basename(file)}: the app's HTTP interceptors (in their order) and its initializers`,
    `import { http } from ${JSON.stringify(helperPath(file, project, 'http.js'))}`,
    ...list.filter((n) => importOf.has(n)).map((n) => importLineOf(specOf.get(n), convertedPath(file, importOf.get(n), project))),
    ...[...importOf].filter(([n, sp]) => sp.startsWith('.') && !list.includes(n) && new RegExp(`\\b${n}\\b`).test(helpers + initCode.join(''))).map(([n, sp]) => importLineOf(specOf.get(n), convertedPath(file, sp, project))),
  ]
  const body = [...list.filter((n) => importOf.has(n)).map((n) => `http.use(${n})`), helpers, inits.length ? `\n/** run by main.js before it renders (not awaited: an EMPTY in a chain never settles) */\nexport const initializers = [\n${initCode.map((t) => '  ' + t).join(',\n')},\n]` : ''].filter(Boolean)
  const code = lines.join('\n') + '\n' + injectImports(body.join('\n'), file, project) + '\n' + body.join('\n') + '\n'
  return { out: file, code: tidy(code), constructs, todos }
}

/** module-level code with `subscribe` to state as effects (the app's lifetime): their imports from qat */
function convertSetup(/** @type {string} */ code, /** @type {any} */ project, /** @type {(k: string, a: boolean) => void} */ c, /** @type {Set<string>} */ used) {
  void project, c
  return code.replace(/\beffect\(\(\) => \{/g, (m) => (used.add('effect'), m))
}

const safeParse = (/** @type {string} */ file, /** @type {string} */ code) => {
  try {
    const r = parseSync(file, code, { sourceType: 'module', lang: 'ts', preserveParens: false })
    return r.errors?.length ? null : r.program
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- routes

/** an Angular `Routes` array → @qatjs/router's table (routes.js beside it; app.routes.ts is the root one) */
function convertRoutesFile(/** @type {string} */ file, /** @type {string} */ text, /** @type {any} */ ast, /** @type {any} */ project) {
  /** @type {any[]} */ const constructs = []
  /** @type {string[]} */ const todos = []
  /** @type {any} */ let arr = null
  let tableName = ''
  walk(ast, (n) => {
    if (arr) return false
    if (n.type === 'VariableDeclarator' && n.init?.type === 'ArrayExpression') (arr = n.init), (tableName = n.id.name)
    if (n.type === 'ExportDefaultDeclaration' && n.declaration?.type === 'ArrayExpression') arr = n.declaration
  })
  if (!arr) return { out: file, code: text, constructs: [{ kind: 'route table (not an array literal)', auto: false }], todos: ['a route table the converter could not read'] }
  const src = (/** @type {any} */ n) => text.slice(n.start, n.end)
  const importOf = new Map()
  const specOf = new Map()
  for (const st of ast.body) if (st.type === 'ImportDeclaration') for (const sp of st.specifiers) importOf.set(sp.local.name, String(st.source.value)), specOf.set(sp.local.name, sp)
  /** @type {Set<string>} */ const used = new Set()
  /** @type {Set<string>} */ const needed = new Set()
  /** @type {Set<string>} */ const helpers = new Set()
  const routesOut = /app\.routes\.ts$/.test(file) ? join(dirname(file), 'routes.js') : file.replace(/\.ts$/, '.js')
  const outletPath = JSON.stringify(posix(relative(dirname(routesOut), join(project.root, 'qat-migrate', 'outlet.qx'))).replace(/^(?!\.)/, './'))
  const entry = (/** @type {any} */ r, /** @type {string} */ indent) => {
    const path = prop(r, 'path')?.value ?? ''
    const key = path === '**' ? '*' : '/' + String(path).replace(/^\//, '')
    const redirect = prop(r, 'redirectTo')
    const comp = prop(r, 'component')
    const lazy = prop(r, 'loadComponent')
    const children = prop(r, 'children')
    const lazyChildren = prop(r, 'loadChildren')
    const guards = prop(r, 'canActivate')
    const resolve_ = prop(r, 'resolve')
    let def
    if (redirect) {
      used.add('redirect').add('page')
      constructs.push({ kind: 'route redirect', auto: true })
      def = `page(${outletPath}, { load: () => { throw redirect(${JSON.stringify('/' + String(redirect.value ?? '').replace(/^\//, ''))}) } })`
    } else if (comp || lazy) {
      used.add('page')
      constructs.push({ kind: lazy ? 'route loadComponent' : 'route component', auto: true })
      let spec
      if (lazy) {
        const m = /import\(\s*['"]([^'"]+)['"]\s*\)/.exec(src(lazy))
        spec = m ? convertedPath(file, m[1], project) : null
      } else spec = importOf.has(comp.name) ? convertedPath(file, importOf.get(comp.name), project) : null
      const named = lazy ? /\.then\(\s*\(?\s*\w+\s*\)?\s*=>\s*\w+\.(\w+)\s*\)/.exec(src(lazy))?.[1] : comp?.name
      def = spec ? (named && named !== 'default' && !/export default/.test(readTarget(file, spec, project)) ? `page(() => import(${JSON.stringify(spec)}).then((m) => m.${named}))` : `page(${JSON.stringify(spec)})`) : `page(() => () => null) /* TODO:qat the component of this route */`
      if (!spec) constructs.push({ kind: 'route component (not found)', auto: false }), todos.push(`the component of the route '${path}'`)
    } else if (lazyChildren) {
      const m = /import\(\s*['"]([^'"]+)['"]\s*\)/.exec(src(lazyChildren))
      used.add('layout')
      constructs.push({ kind: 'route loadChildren', auto: !!m })
      def = m ? `layout(${outletPath}, () => import(${JSON.stringify(convertedPath(file, m[1], project).replace(/\.ts$/, '.js'))}))` : `/* TODO:qat loadChildren */ null`
    } else if (children) {
      used.add('layout')
      constructs.push({ kind: 'route children', auto: true })
      def = children.type === 'Identifier' ? (needed.add(children.name), `layout(${outletPath}, ${children.name})`) : `layout(${outletPath}, {\n${children.elements.map((/** @type {any} */ c) => entry(c, indent + '  ')).join('')}${indent}})`
    } else {
      constructs.push({ kind: 'route (other)', auto: false })
      todos.push(`the route '${path}'`)
      def = 'null'
    }
    if (children && (comp || lazy)) {
      used.add('layout')
      def = def.replace(/^page\(/, 'layout(').replace(/\)$/, children.type === 'Identifier' ? (needed.add(children.name), `, ${children.name})`) : `, {\n${children.elements.map((/** @type {any} */ c) => entry(c, indent + '  ')).join('')}${indent}})`)
    }
    const allGuards = [guards, prop(r, 'canActivateChild'), prop(r, 'canMatch')].filter(Boolean).flatMap((g) => (g.type === 'ArrayExpression' ? g.elements : [g]))
    if (allGuards.length) {
      const before = constructs.filter((c) => !c.auto).length
      const checks = allGuards.map((/** @type {any} */ g) => {
        if (g.type === 'Identifier') return (needed.add(g.name), g.name)
        if (/Function|Arrow/.test(g.type)) return convertGuardCode(src(g), project, (k, a) => constructs.push({ kind: k, auto: a }), (t) => todos.push(t), used)
        constructs.push({ kind: 'route guard (a class)', auto: false })
        todos.push(`the guard \`${src(g)}\`: a class guard — its canActivate as a function`)
        return `() => true /* TODO:qat ${src(g)} */`
      })
      const data = prop(r, 'data')
      used.add('guard')
      helpers.add('ngGuard')
      def = `guard(ngGuard([${checks.join(', ')}]${data ? ', ' + src(data) : ''}), ${def})`
      constructs.push({ kind: 'route guard', auto: constructs.filter((c) => !c.auto).length === before })
    }
    if (resolve_) {
      const ok = resolve_.type === 'ObjectExpression' && resolve_.properties.every((/** @type {any} */ p) => p.type === 'Property' && (p.value.type === 'Identifier' || /Function|Arrow/.test(p.value.type)))
      if (ok && /^(page|layout)\(/.test(def.replace(/^guard\(ngGuard\(.*?\), /, ''))) {
        const entries = resolve_.properties.map((/** @type {any} */ p) => `${p.key.name ?? JSON.stringify(p.key.value)}: ${p.value.type === 'Identifier' ? (needed.add(p.value.name), p.value.name) : convertGuardCode(src(p.value), project, (k, a) => constructs.push({ kind: k, auto: a }), (t) => todos.push(t), used)}`)
        const data = prop(r, 'data')
        helpers.add('ngResolve')
        // page(x) → page(x, { load }); inside a guard(…) too
        def = def.replace(/(page|layout)\(("[^"]*"|\(\) => import\([^)]*\)(?:\.then\(\(m\) => m\.[\w$]+\))?)\)/, (m, k, a) => `${k}(${a}, { load: ngResolve({ ${entries.join(', ')} }${data ? ', ' + src(data) : ''}) })`)
        constructs.push({ kind: 'route resolver → load', auto: true })
      } else constructs.push({ kind: 'route resolver', auto: false }), todos.push(`the resolver of '${path}': the route's \`load\``)
    }
    return `${indent}${JSON.stringify(key)}: ${def},\n`
  }
  const body = arr.elements.map((/** @type {any} */ r) => entry(r, '  ')).join('')
  const isRoot = /app\.routes\.ts$/.test(file)
  const out = isRoot ? join(dirname(file), 'routes.js') : file.replace(/\.ts$/, '.js')
  // the guards it names: imported from their files, or declared here (moved to a .guards.ts beside it)
  const local = ast.body.filter((/** @type {any} */ st) => st.type !== 'ImportDeclaration' && !(st.start <= arr.start && arr.end <= st.end))
  const localNames = new Set(local.flatMap((/** @type {any} */ st) => { const d = st.declaration ?? st; return d.declarations?.map((/** @type {any} */ x) => x.id.name) ?? (d.id ? [d.id.name] : []) }))
  /** @type {string[]} */ const imports = []
  const guardsFile = out.replace(/\.js$/, '.guards.ts')
  const rel = (/** @type {string} */ to) => { let r = posix(relative(dirname(out), to)); return r.startsWith('.') ? r : './' + r }
  const fromHere = [...needed].filter((n) => localNames.has(n))
  if (fromHere.length) imports.push(`import { ${fromHere.join(', ')} } from ${JSON.stringify(rel(guardsFile))}`)
  for (const n of needed) if (!localNames.has(n) && importOf.has(n)) imports.push(importLineOf(specOf.get(n), convertedPath(file, importOf.get(n), project)))
  if (helpers.size) imports.push(`import { ${[...helpers].join(', ')} } from ${JSON.stringify(rel(join(project.root, 'qat-migrate', 'router.js')))}`)
  /** @type {any[]} */ const extra = []
  if (fromHere.length) {
    const gUsed = new Set()
    const gText = local.map((/** @type {any} */ st) => text.slice(st.start, st.end)).join('\n\n')
    const converted = convertGuardCode(gText, project, (k, a) => constructs.push({ kind: k, auto: a }), (t) => todos.push(t), gUsed)
    const head = [
      gUsed.has('navigate') ? `import { navigate } from '@qatjs/router'` : '',
      gUsed.has('urlTree') ? `import { urlTree } from ${JSON.stringify(rel(join(project.root, 'qat-migrate', 'router.js')))}` : '',
      ...ast.body.filter((/** @type {any} */ st) => st.type === 'ImportDeclaration' && String(st.source.value).startsWith('.')).map((/** @type {any} */ st) => text.slice(st.start, st.end)),
    ].filter(Boolean)
    const exported = converted.replace(/^(const|function|let) /gm, 'export $1 ')
    const g = injectImports(exported, guardsFile, project)
    extra.push({ file: guardsFile, out: guardsFile, code: tidy(`// Written by qatjs migrate: the guards of ${basename(file)}\n${head.join('\n')}\n${g}\n${exported}\n`), constructs: [], todos: [] })
  }
  const routeImports = [...used].filter((u) => /^(page|layout|guard|redirect)$/.test(u))
  if (used.has('navigate') || used.has('urlTree')) imports.push(...[used.has('navigate') ? `import { navigate } from '@qatjs/router'` : '', used.has('urlTree') ? `import { urlTree } from ${JSON.stringify(rel(join(project.root, 'qat-migrate', 'router.js')))}` : ''].filter(Boolean))
  imports.push(injectImports(body, out, project).trim())
  // (the bootstrapped component renders every route in its <router-outlet>: the root layout)
  const shell = isRoot && project.bootstrap ? [project.bootstrap + '.ts', project.bootstrap, join(project.bootstrap, 'index.ts')].find((p) => project.parsed.has(p)) : null
  if (shell) {
    routeImports.includes('layout') || routeImports.push('layout')
    constructs.push({ kind: 'route root (the bootstrapped component as the root layout)', auto: true })
  }
  // (a named export: loaded by its name, as the router takes a module's default)
  const shellSpec = shell ? convertedPath(out, './' + posix(relative(dirname(out), shell)), project) : ''
  const shellClass = shell ? [...project.classes.values()].find((c) => c.file === shell && c.kind === 'component') : null
  const shellLoad = shell && shellClass && !/export default/.test(project.parsed.get(shell).text) ? `() => import(${JSON.stringify(shellSpec)}).then((m) => m.${shellClass.name})` : JSON.stringify(shellSpec)
  const table = shell ? `{\n  "/": layout(${shellLoad}, {\n${body.replace(/^/gm, '  ').trimEnd()}\n  }),\n}` : `{\n${body}}`
  const code = `// Written by qatjs migrate from ${basename(file)}\nimport { ${routeImports.sort().join(', ') || 'page'}${isRoot ? ', router' : ''} } from '@qatjs/router'\n${imports.join('\n')}\n\n${isRoot || !tableName ? `export default ${isRoot ? 'router(' : ''}${table}${isRoot ? ')' : ''}` : `export const ${tableName} = {\n${body}}\nexport default ${tableName}`}\n`
  return { out, code, constructs, todos, extra }
}

/**
 * An Angular functional guard's code as a check for `ngGuard` (qat-migrate/router.js): its
 * `inject(Service)` the singleton, `inject(Router)`'s `navigate` @qatjs/router's and its
 * `createUrlTree`/`parseUrl` a `urlTree` (a redirect), its RxJS as promises or values.
 * @param {string} code @param {any} project @param {(k: string, a: boolean) => void} construct @param {(t: string) => void} todo @param {Set<string>} used
 */
export function convertGuardCode(code, project, construct, todo, used, /** @type {Set<string> | undefined} */ requestCalls = undefined, /** @type {'setup' | 'handler'} */ mode = 'handler') {
  const routers = new Set(['__router'])
  code = code.replace(/(?:const|let)\s+([\w$]+)\s*=\s*inject\(\s*Router\s*\)(?=\s*(?:;|\n))\s*;?[ \t]*\n?/g, (m, n) => (routers.add(n), ''))
  code = code.replace(/\binject\(\s*Router\s*\)/g, '__router')
  // other injections: the app's services by their singletons; a local alias of one, its singleton
  code = code.replace(/(?:const|let)\s+([\w$]+)\s*=\s*inject\(\s*([\w$]+)\s*\)(?=\s*(?:;|\n))\s*;?[ \t]*\n?/g, (m, n, c) => (project.singletons.has(camel(c)) ? ((code = code), aliases.push([n, camel(c)]), '') : m))
  // (not in an import's path: `const service = inject(LabelService)` made '../service/label.service'
  // '../labelService/label.service', and the import read as the singleton's, 14 D jhipster)
  for (const [n, c] of aliases.splice(0)) {
    const re = new RegExp(`(^|[^\\w$./'"\`-])${n.replace(/\$/g, '\\$')}\\b(?![/'"\`-])`, 'g')
    code = code.split('\n').map((l) => (/^\s*(import|export)\b[^\n]*\bfrom\s*['"]/.test(l) ? l : l.replace(re, `$1${c}`))).join('\n')
  }
  code = code.replace(/\binject\(\s*([\w$]+)\s*\)/g, (m, c) => (project.singletons.has(camel(c)) ? camel(c) : (construct(`inject ${c} (in a guard)`, false), todo(`\`inject(${c})\` in a guard`), m)))
  for (const r of routers) {
    const R = r.replace(/\$/g, '\\$')
    code = code
      .replace(new RegExp(`\\b${R}\\.navigate\\(\\s*(\\[[^\\]]*\\])\\s*(?:,\\s*\\{[^}]*\\})?\\)`, 'g'), (m, a) => (used.add('navigate'), `navigate(${routerLink(a.replace(/^\[\s*(['"])(?!\/)/, '[$1/'))})`))
      .replace(new RegExp(`\\b${R}\\.createUrlTree\\(\\s*(\\[[^\\]]*\\])\\s*(?:,\\s*\\{[^}]*\\})?\\)`, 'g'), (m, a) => (used.add('urlTree'), `urlTree(${routerLink(a)})`))
      .replace(new RegExp(`\\b${R}\\.parseUrl\\(`, 'g'), () => (used.add('urlTree'), 'urlTree('))
    if (new RegExp(`\\b${R}\\b`).test(code)) construct('Router API in a guard', false), todo('a Router call in a guard: @qatjs/router has `navigate` and redirects')
  }
  code = code.replace(/\bisDevMode\(\)/g, '!!import.meta.env?.DEV')
  code = rewriteRx(code, { construct, todo, env: { self: null, services: project.streams, singletons: project.singletons, requestCalls }, mode, used })
  return code.replace(/:\s*(?:CanActivateFn|CanActivateChildFn|CanMatchFn|HttpInterceptorFn|ResolveFn<[^>]*>)\b/g, '').replace(/\b(?:ActivatedRouteSnapshot|RouterStateSnapshot)\b/g, 'any')
}
/** @type {[string, string][]} */ const aliases = []

/** qat-migrate/lifecycle.js: Angular's ngOnChanges on a watch of the props */
const LIFECYCLE_MODULE = `// Written by qatjs migrate: Angular's ngOnChanges. \`read\` returns the props; \`fn\` gets Angular's
// SimpleChanges: once at setup (every prop, firstChange), then for each change of a prop.
import { watch } from '@qatjs/core'

const change = (currentValue, previousValue, firstChange) => ({ currentValue, previousValue, firstChange, isFirstChange: () => firstChange })

export function onChanges(read, fn) {
  let before = read()
  fn(Object.fromEntries(Object.entries(before).map(([k, v]) => [k, change(v, undefined, true)])))
  watch(read, (now) => {
    const changes = {}
    for (const k in now) if (!Object.is(now[k], before[k])) changes[k] = change(now[k], before[k], false)
    before = now
    if (Object.keys(changes).length) fn(changes)
  })
}

/** an input with a setter: the setter at setup, then on each change of the prop */
export function onInput(read, set) {
  set(read())
  watch(read, (now) => set(now))
}
`

/** qat-migrate/forms.js: an Angular control's error by validator, on @qatjs/form and the browser's validity */
const FORMS_MODULE = `// Written by qatjs migrate: Angular's \`control.errors?.required\` (an error by validator). @qatjs/form
// keeps one message per field, from the browser's own validation; which validator failed is the
// field element's ValidityState. A validator of the app's own: true while the field has an error.
const FLAGS = { required: 'valueMissing', minlength: 'tooShort', maxlength: 'tooLong', pattern: 'patternMismatch', email: 'typeMismatch', min: 'rangeUnderflow', max: 'rangeOverflow' }

export function invalidBy(form, name, kind) {
  if (!form.errors[name]) return false
  const el = document.querySelector(\`[name="\${CSS.escape(name)}"]\`)
  return FLAGS[kind] && el?.validity ? el.validity[FLAGS[kind]] : true
}
`

/** qat-migrate/router.js: Angular's guards on @qatjs/router's guard() */
const ROUTER_MODULE = `// Written by qatjs migrate: Angular's functional guards on @qatjs/router's \`guard()\`. A check gets
// the route (its \`data\`) and the state (its \`url\`, the current one: @qatjs/router runs the check
// before the URL changes); \`false\` sends to the guard's redirect, \`urlTree(path)\` to path.
import { query, redirect } from '@qatjs/router'

const TREE = Symbol('urlTree')

/** Angular's \`router.createUrlTree([...])\` / \`parseUrl(path)\`: where a guard sends instead */
export const urlTree = (path) => ({ [TREE]: path.startsWith('/') ? path : '/' + path })

let any

/** read in an effect: it runs again on every navigation (Angular's route streams, re-emitting) */
export const routeChanged = () => ((any ??= query('\\u0000', ''))(), true)

/** a route's resolvers, as its \`load\`: the page gets their values as \`data\` */
export const ngResolve = (resolvers, data = {}) => async ({ params: p }) => {
  const route = { params: p, paramMap: { get: (k) => p[k] ?? null }, data, queryParams: Object.fromEntries(new URLSearchParams(location.search)) }
  const out = { ...data }
  for (const [k, fn] of Object.entries(resolvers)) out[k] = await fn(route, { url: location.pathname + location.search })
  return out
}

/** the guards of a route, run in order, as one check */
export const ngGuard = (checks, data = {}) => async () => {
  const route = { data, queryParams: Object.fromEntries(new URLSearchParams(location.search)) }
  const state = { url: location.pathname + location.search }
  for (const check of checks) {
    const r = await check(route, state)
    if (r && typeof r === 'object' && TREE in r) throw redirect(r[TREE])
    if (!r) return false
  }
  return true
}
`

const readTarget = (/** @type {string} */ from, /** @type {string} */ spec, /** @type {any} */ project) => {
  const base = resolve(dirname(from), spec)
  for (const c of [base.replace(/\.qx$/, '.component.ts'), base.replace(/\.qx$/, '.ts'), base]) if (project.parsed.has(c)) return project.parsed.get(c).text
  return ''
}

// ---------------------------------------------------------------- components

/**
 * A file of several components (ng-matero's formly-wrappers.ts): each converted alone, the others'
 * classes blanked out; the first stays in the file, each other in a file of its own beside it, which
 * the first re-exports — its importers keep their path. (One was kept, the last: the rest were
 * gone, 14 D ng-matero)
 * @param {string} file @param {string} text @param {any} ast @param {any[]} comps @param {any} project @param {Map<string, string>} pipesOf
 */
function convertComponents(file, text, ast, comps, project, pipesOf) {
  const stmtOf = (/** @type {any} */ c) => ast.body.find((/** @type {any} */ st) => st === c.node || st.declaration === c.node)
  const without = (/** @type {any} */ keep) => {
    let t = text
    for (const c of comps) {
      if (c === keep) continue
      const st = stmtOf(c)
      if (!st) continue
      const a = Math.min(st.start, ...(c.node.decorators ?? []).map((/** @type {any} */ d) => d.start))
      t = t.slice(0, a) + t.slice(a, st.end).replace(/[^\n]/g, ' ') + t.slice(st.end)
    }
    return t
  }
  const one = (/** @type {any} */ c) => {
    const t = without(c)
    return convertComponentFile(file, t, parseSync(file, t, { sourceType: 'module', lang: 'ts' }).program, project, pipesOf)
  }
  const [first, ...rest] = comps
  const main = one(first)
  const base = basename(file).replace(/(\.component)?\.ts$/, '')
  const kebab = (/** @type {string} */ n) => n.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
  const extra = rest.map((c) => {
    const r = one(c)
    const out = join(dirname(file), `${base}.${kebab(c.name)}.qx`)
    return { file: out, out, code: r.code, constructs: r.constructs, todos: r.todos, generated: true }
  })
  const reexports = rest.map((c) => `export { ${c.name} } from ${JSON.stringify(`./${base}.${kebab(c.name)}.qx`)}`).join('\n')
  const lines = String(main.code).split('\n')
  let at = 0
  for (let i = 0; i < lines.length; i++) if (/^import\b/.test(lines[i])) at = i + 1
  lines.splice(at, 0, reexports)
  return { ...main, code: lines.join('\n'), extra: [...(/** @type {any} */ (main).extra ?? []), ...extra] }
}

/**
 * A component file: the class and its template → a `.qx` component.
 * @param {string} file @param {string} text @param {any} ast @param {any} project @param {Map<string, string>} pipesOf
 */
function convertComponentFile(file, text, ast, project, pipesOf) {
  /** @type {any[]} */ const constructs = []
  /** @type {string[]} */ const todos = []
  const construct = (/** @type {string} */ kind, /** @type {boolean} */ auto) => constructs.push({ kind, auto })
  const todo = (/** @type {string} */ t) => todos.push(t)
  /** @type {Set<string>} */ const used = new Set()
  let cls = null
  let exported = 'named'
  for (const st of ast.body) {
    const c = st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration' ? st.declaration : st
    if (c?.type === 'ClassDeclaration' && decoratorOf(c, 'Component')) (cls = c), (exported = st.type === 'ExportDefaultDeclaration' ? 'default' : st.type === 'ExportNamedDeclaration' ? 'named' : 'none')
  }
  if (!cls) return { out: file, code: text, constructs, todos }
  const meta = decoratorOf(cls, 'Component')
  construct('component', true)
  const src = (/** @type {any} */ n) => text.slice(n.start, n.end)
  // ---- the class's members
  /** @type {{ name: string, def: string | null, required: boolean }[]} */ const props = []
  /** @type {Set<string>} */ const outputs = new Set()
  /** @type {Set<string>} */ const signals = new Set()
  /** @type {Set<string>} */ const states = new Set()
  /** @type {Map<string, string>} */ const services = new Map()
  /** @type {Map<string, string>} */ const angular = new Map()
  /** @type {Set<string>} */ const methods = new Set()
  /** @type {Set<string>} */ const asyncs = new Set()
  /** @type {Set<string>} */ const forms = new Set()
  /** @type {Set<string>} */ const refs = new Set()
  /** @type {Set<string>} */ const setters = new Set()
  /** @type {Map<string, string>} */ const controls = new Map()
  /** @type {Set<string>} */ const refetched = new Set()
  /** @type {string[]} */ const decls = []
  /** @type {string[]} */ const body = []
  const members = cls.body.body
  // fields assigned outside their declaration (this.x = …): state
  const assigned = new Set([...src(cls.body).matchAll(/\bthis\.([\w$]+)\s*(?:=(?!=)|\+=|-=|\+\+|--)/g)].map((m) => m[1]))
  // (a field a template writes: a two-way binding's target, or an assignment in an event handler)
  const tplEarly = templateOf(meta, file)
  for (const m of tplEarly.matchAll(/(?:\[\(\s*[\w.-]+\s*\)\]|bindon-[\w-]+)\s*=\s*"\s*([\w$]+)\s*"/g)) assigned.add(m[1])
  for (const m of tplEarly.matchAll(/\([\w.:-]+\)\s*=\s*"([^"]*)"/g)) for (const a of m[1].matchAll(/(?:^|[;\s(])([\w$]+)\s*(?:=(?!=)|\+=|-=|\+\+|--)/g)) assigned.add(a[1])
  for (const m of members) if (m.type === 'MethodDefinition' && m.kind === 'method') methods.add(m.key.name)
  for (const m of src(cls.body).matchAll(/\bthis\.([\w$]+)\s*=\s*(?:new\s+FormGroup\b|this\.(?:fb|formBuilder)\.group\()/g)) forms.add(m[1]), used.add('form')
  /** @type {Map<string, string>} */ const injectedProps = new Map()
  for (const m of members) {
    if (m.type === 'PropertyDefinition' && m.value?.type === 'CallExpression' && m.value.callee.name === 'inject' && m.value.arguments[0]?.name) injectedProps.set(m.key.name, m.value.arguments[0].name)
    if (m.type === 'MethodDefinition' && m.kind === 'constructor')
      for (const p of m.value.params) {
        const param = p.type === 'TSParameterProperty' ? p.parameter : p
        const t = param.typeAnnotation?.typeAnnotation?.typeName?.name
        if (t && param.name) injectedProps.set(param.name, t)
      }
  }
  /** @type {import('./streams.js').Env} */ const streamEnv = { self: null, services: project.streams, singletons: project.singletons, props: injectedProps }
  const hasDecorator = (/** @type {any} */ m, /** @type {string} */ name) => (m.decorators ?? []).some((/** @type {any} */ d) => (d.expression.callee?.name ?? d.expression.name) === name)
  for (const m of members) {
    if (m.type !== 'PropertyDefinition' && m.type !== 'TSAbstractPropertyDefinition') continue
    const name = m.key.name ?? m.key.value
    const v = m.value
    const call = v?.type === 'CallExpression' ? (v.callee.type === 'MemberExpression' ? `${v.callee.object.name}.${v.callee.property.name}` : v.callee.name) : null
    const arg0 = v?.arguments?.[0] ? src(v.arguments[0]) : null
    if (call === 'input' || call === 'input.required' || hasDecorator(m, 'Input')) {
      construct('input → prop', true)
      props.push({ name, def: call === 'input' ? arg0 : !call && v ? src(v) : null, required: call === 'input.required' })
      if (call) signals.add(name)
    } else if (call === 'output' || hasDecorator(m, 'Output')) {
      construct('output → emit', true)
      outputs.add(name)
    } else if (call === 'model') {
      construct('model → prop + update event', true)
      props.push({ name, def: arg0, required: false })
      outputs.add(name)
      signals.add(name)
    } else if (call === 'signal') {
      construct('signal → state', true)
      signals.add(name)
      states.add(name)
      decls.push(`let ${name} = state(${arg0 ?? 'undefined'})`)
    } else if (call === 'computed') {
      construct('computed → derived', true)
      signals.add(name)
      const fn = v.arguments[0]
      const expr = fn?.body?.type === 'BlockStatement' ? `(() => ${src(fn.body)})()` : fn ? src(fn.body) : 'undefined'
      decls.push(`let ${name} = derived(${expr})`)
    } else if (call === 'inject') {
      const t = v.arguments[0]?.name
      const r = injected(t, project, construct, todo)
      if (r?.local) decls.push(`const ${name} = ${r.as}`)
      else if (r) (r.service ? services : angular).set(name, r.as)
      else decls.push(`const ${name} = undefined // TODO:qat inject(${t})`)
    } else if (call === 'viewChild' || call === 'viewChild.required' || hasDecorator(m, 'ViewChild')) {
      construct('viewChild → ref', true)
      const r = v?.arguments?.[0]?.value ?? m.decorators?.[0]?.expression.arguments?.[0]?.value
      if (r) refs.add(r)
      decls.push(`let ${name}`)
    } else if (call === 'toSignal') {
      construct('toSignal → load', true)
      signals.add(name)
      asyncs.add(name)
      decls.push(`let ${name} = load(() => ${arg0 ?? 'Promise.resolve()'})`)
    } else if (v?.type === 'NewExpression' && v.callee.name === 'FormControl') {
      decls.push(`let ${name} = ${formOf(v, src, construct, todo)}`)
      controls.set(name, v.arguments[0] ? src(v.arguments[0]) : "''")
      states.add(name)
      signals.add(name)
    } else if (v?.type === 'NewExpression' && /^Form(Group|Control|Array)$/.test(v.callee.name)) {
      const f = formOf(v, src, construct, todo)
      forms.add(name)
      decls.push(`let ${name} = ${f}`)
      used.add('form')
    } else if (call === '__fb.group' || /this\.(fb|formBuilder)\.group\(/.test(v ? src(v) : '')) {
      forms.add(name)
      decls.push(`let ${name} = ${formOfBuilder(v, src, construct, todo)}`)
      used.add('form')
    } else if (v && /^(new )?(Behavior)?Subject/.test(src(v))) {
      construct('Subject in a component (a stream of events)', false)
      todo(`the Subject \`${name}\`: a signal (its latest value) or a callback does what it did`)
      decls.push(`const ${name} = ${src(v)} // TODO:qat a Subject`)
    } else if (v && kindOf(v, streamEnv)) {
      // an Observable field: a request → a load; state → derived; a stream over time → named
      const k = kindOf(v, streamEnv)
      const val = k === 'state' || k === 'route' ? valueOf(v, streamEnv, src) : null
      if (k === 'request' && assigned.has(name)) {
        // a request a method replaces (a refetch): the load reads the current one from a state
        construct('observable field (a request, replaced) → load of a state', true)
        asyncs.add(name)
        refetched.add(name)
        decls.push(`let ${name}Request = state(() => ${src(v)})`, `let ${name} = load(() => ${name}Request())`)
      } else if (k === 'request') {
        construct('observable field (a request) → load', true)
        asyncs.add(name)
        decls.push(`let ${name} = load(() => ${src(v)})`)
      } else if (val !== null) {
        construct('observable field (state) → derived', true)
        signals.add(name)
        decls.push(`let ${name} = derived(${val})`)
      } else {
        construct(`observable field (${k === 'mixed' ? 'requests with state' : 'a stream over time'})`, false)
        todo(`the field \`${name}\`: a stream over time — a signal, a load or an effect`)
        decls.push(`const ${name} = ${src(v)} // TODO:qat a stream`)
      }
    } else if (assigned.has(name)) {
      construct('field (written) → state', true)
      states.add(name)
      decls.push(`let ${name} = state(${v ? src(v) : 'undefined'})`)
    } else if (v?.type === 'Identifier' && v.name === name) {
      construct('field exposing an import to the template → the import', true)
    } else {
      construct('field (read only) → const', true)
      decls.push(v ? `const ${name} = ${src(v)}` : `let ${name}`)
    }
  }
  // constructor(private svc: Svc, …): services; its body runs at setup
  for (const m of members) {
    if (m.type !== 'MethodDefinition' || m.kind !== 'constructor') continue
    for (const p of m.value.params) {
      const param = p.type === 'TSParameterProperty' ? p.parameter : p
      const t = param.typeAnnotation?.typeAnnotation?.typeName?.name
      const name = param.name ?? param.left?.name
      const r = t ? injected(t, project, construct, todo) : null
      if (r?.local && name) decls.push(`const ${name} = ${r.as}`)
      else if (r && name) (r.service ? services : angular).set(name, r.as)
    }
    const b = src(m.value.body).slice(1, -1).trim()
    if (b) body.push(b)
  }
  const ctx = { signals, states, outputs, services, methods, construct, todo, forms, angular, setters }
  const memberNames = new Set(members.map((/** @type {any} */ m) => m.key?.name).filter(Boolean))
  // methods and lifecycle hooks
  const hooks = { ngOnInit: 'mount', ngAfterViewInit: 'mount', ngAfterContentInit: 'mount', ngOnDestroy: 'unmount' }
  for (const m of members) {
    // accessors: a getter is derived; a setter a function a two-way binding calls
    if (m.type === 'MethodDefinition' && m.kind === 'get') {
      construct('getter → derived', true)
      signals.add(m.key.name)
      decls.push(`let ${m.key.name} = derived((() => ${src(m.value.body)})())`)
      continue
    }
    if (m.type === 'MethodDefinition' && m.kind === 'set' && hasDecorator(m, 'Input')) {
      // an input with a setter: a prop, its setter run with it at setup and on each change
      construct('input (a setter) → prop + onInput', true)
      props.push({ name: m.key.name, def: null, required: false })
      body.push(`function set_${m.key.name}(${m.value.params.map(src).join(', ')}) ${src(m.value.body)}`)
      body.unshift(`onInput(() => ${m.key.name}, set_${m.key.name})`)
      used.add('onInput')
      continue
    }
    if (m.type === 'MethodDefinition' && m.kind === 'set') {
      construct('setter → function', true)
      setters.add(m.key.name)
      body.push(`function set_${m.key.name}(${m.value.params.map(src).join(', ')}) ${src(m.value.body)}`)
      continue
    }
    if (m.type !== 'MethodDefinition' || m.kind !== 'method') continue
    const name = m.key.name
    const fnBody = src(m.value.body)
    if (name === 'ngOnInit' && !returnsAtTop(m.value.body)) {
      // (setup runs once, its props set: ngOnInit's moment; a block, so its locals stay its own)
      construct('lifecycle ngOnInit → setup', true)
      body.push(fnBody)
    } else if (name in hooks) {
      construct(`lifecycle ${name} → ${/** @type {any} */ (hooks)[name]}`, true)
      body.push(`${/** @type {any} */ (hooks)[name]}(() => ${fnBody})`)
    } else if (name === 'ngOnChanges' && props.length) {
      // its first call at setup (before ngOnInit's block, as Angular orders them), then on each change of a prop
      construct('lifecycle ngOnChanges → onChanges (a watch on the props)', true)
      body.unshift(`onChanges(() => ({ ${props.map((p) => p.name).join(', ')} }), ngOnChanges)`)
      body.push(`function ngOnChanges(${m.value.params.map(src).join(', ')}) ${fnBody}`)
      used.add('onChanges')
    } else if (name === 'ngOnChanges' || name === 'ngDoCheck' || name === 'ngAfterViewChecked' || name === 'ngAfterContentChecked') {
      construct(`lifecycle ${name}`, false)
      todo(`\`${name}\`: an \`effect\` or a \`watch\` on the props it reads does what it did`)
      body.push(`// TODO:qat ${name}\nconst ${name} = (${m.value.params.map(src).join(', ')}) => ${fnBody}`)
    } else {
      construct('method → function', true)
      body.push(`${m.value.async ? 'async ' : ''}function ${KEYWORDS.has(name) ? name + '_' : name}(${m.value.params.map(src).join(', ')}) ${fnBody}`)
    }
  }
  for (const m of members) if (m.type === 'StaticBlock' || (m.type === 'MethodDefinition' && m.static) || (m.type === 'PropertyDefinition' && m.static)) construct('static member', false), todo(`a static member (${m.key?.name ?? 'a static block'}): a module-level const or function beside the component`)
  for (const m of members) if ((m.decorators ?? []).some((/** @type {any} */ d) => /HostListener|HostBinding/.test(src(d)))) construct('host listener/binding', false), todo('a @HostListener/@HostBinding: an `on:` on the root element, or a window listener in `mount`')
  if (prop(meta, 'host')) construct('host bindings (metadata)', false), todo('`host` in @Component: attributes and `on:` on the root element')
  /** @type {string[]} */ const provides = []
  const plist = prop(meta, 'providers')
  for (const e of plist?.type === 'ArrayExpression' ? plist.elements : plist ? [plist] : []) {
    const key = e.type === 'Identifier' ? e.name : e.type === 'ObjectExpression' ? prop(e, 'provide')?.name : null
    const value = e.type === 'Identifier' ? `new ${e.name}()` : e.type === 'ObjectExpression' ? (prop(e, 'useValue') ? src(prop(e, 'useValue')) : prop(e, 'useClass') ? `new ${src(prop(e, 'useClass'))}()` : prop(e, 'useFactory') && !prop(e, 'deps') ? `(${src(prop(e, 'useFactory'))})()` : null) : null
    if (key && value) construct('providers (a component provides) → provide()', true), provides.push(`provide(${key}, ${value})`)
    else construct('providers (component-scoped, a shape it does not know)', false), todo(`the provider \`${src(e)}\`: \`provide(Token, value)\` here, \`inject(Token)\` below`)
  }
  // (a replaced request: the method sets the state the load reads)
  for (let i = 0; i < body.length; i++) for (const n of refetched) body[i] = body[i].replace(new RegExp(`\\bthis\\.${n.replace(/\$/g, '\\$')}\\s*=(?!=)\\s*`, 'g'), `this.${n}Request = () => `)
  // (a lone control's API: .value a read, setValue/patchValue a write, reset its initial value)
  for (let i = 0; i < body.length; i++)
    for (const [n, init] of controls)
      body[i] = body[i]
        .replace(new RegExp(`\\bthis\\.${n}\\.(?:value|getRawValue\\(\\))(?![\\w$])`, 'g'), () => (construct('form control value → read', true), `this.${n}()`))
        .replace(new RegExp(`\\bthis\\.${n}\\.(?:setValue|patchValue)\\(`, 'g'), () => (construct('form control setValue → write', true), `this.${n}.set(`))
        .replace(new RegExp(`\\bthis\\.${n}\\.reset\\(\\s*\\)`, 'g'), () => (construct('form control reset → write', true), `this.${n}.set(${init})`))
  // (a form built in a method: its FormGroup → form(), where it is)
  for (let i = 0; i < body.length; i++) body[i] = formsIn(body[i], construct, todo)
  // ---- the template
  const template = tplEarly
  const parsedTpl = parseTemplate(template)
  for (const e of parsedTpl.errors) construct('template error', false), todo(e)
  const exprCtx = { pipes: pipesOf, used, todo, construct, asyncs, signals, outputs, setters, controls }
  // (a service's state field, read in the template: its value)
  /** @type {[string, string][]} */ const stateReads = []
  for (const [p, as] of services) for (const f of /** @type {Map<string, string>} */ (project.streams.get(project.singletons.get(as) ?? '')?.states ?? new Map()).keys()) stateReads.push([p, f])
  Object.assign(exprCtx, { stateReads })
  const jsx = kwMethodsFix(emitNodes(parsedTpl.nodes, { ...exprCtx, project, file, refs, forms: [...forms], used, localsStack: [], menus: menusOf(parsedTpl.nodes), root: true }, '      '), [...methods].filter((m) => KEYWORDS.has(m)))
  // ---- styles
  // (the component's stylesheets, inline: a .qx file's one <style>, scoped to the component)
  /** @type {string[]} */ const styleImports = []
  /** @type {string[]} */ const styleFiles = []
  const styleUrls = [prop(meta, 'styleUrl'), ...(prop(meta, 'styleUrls')?.elements ?? [])].filter(Boolean)
  /** @type {string[]} */ const css = []
  for (const s of styleUrls) {
    const f = resolve(dirname(file), String(s.value))
    if (!existsSync(f)) continue
    construct('styles (component-scoped) → <style>', true)
    styleFiles.push(f)
    css.push(readFileSync(f, 'utf8'))
  }
  const inline = prop(meta, 'styles')
  if (inline) construct('styles (inline) → <style>', true)
  if (inline) css.push((inline.type === 'ArrayExpression' ? inline.elements : [inline]).map((/** @type {any} */ e) => (e.type === 'TemplateLiteral' ? e.quasis.map((/** @type {any} */ q) => q.value.cooked).join('') : String(e.value ?? ''))).join('\n'))
  const scss = styleFiles.some((f) => /\.s[ac]ss$/.test(f))
  // Angular's own selectors: :host is the component's root (Qat's @scope root), ::ng-deep reaches past it
  const inlineCSS = css.join('\n').trim().replace(/:host\(([^)]*)\)/g, ':scope$1').replace(/:host\b/g, ':scope').replace(/::ng-deep\s+([^{,]+?)(\s*[{,])/g, ':global($1)$2')
  // ---- the component
  const short = cls.id.name.replace(/Component$/, '') || cls.id.name
  const taken = new Set(ast.body.filter((/** @type {any} */ st) => st.type === 'ImportDeclaration').flatMap((/** @type {any} */ st) => st.specifiers.map((/** @type {any} */ sp) => sp.local.name)))
  const name = taken.has(short) ? cls.id.name : short
  if (outputs.size) used.add('emits')
  const setup = [
    outputs.size ? `let emit = emits<{ ${[...outputs].map((o) => `${JSON.stringify(o)}: any`).join('; ')} }>()` : '',
    ...provides,
    ...decls,
    ...[...refs].filter((r) => !decls.some((d) => d === `let ${r}`)).map((r) => `let ${r}`),
    ...body,
  ]
    .filter(Boolean)
    .map((l) => rewriteForms(rewriteRx(rewriteThis(unshadow(l, memberNames), ctx), { construct, todo, env: streamEnv, mode: /^(async )?function /.test(l) ? 'handler' : 'setup', used }), forms, construct, todo, used))
  // (Angular's own services, by what they became)
  const kwMethods = [...methods].filter((m) => KEYWORDS.has(m))
  const setupText0 = angularApis(setup.join('\n'), used, construct).replace(/\binject\(([\w$]+)\)/g, (m, c) => (project.singletons.has(camel(c)) ? camel(c) : m))
  const setupText = kwMethodsFix(forms.has('form') ? setupText0.replace(/(^|[^\w$.])form\(\{/g, '$1createForm({') : setupText0, kwMethods).replace(new RegExp(`\\bfunction (${kwMethods.join('|') || '(?!)'})_?\\(`, 'g'), 'function $1_(').replace(/\b__routeData\b/g, (m) => (setupText0.includes(m) ? 'data' : m))
  if (/\b__routeData\b/.test(setupText) && !props.some((p) => p.name === 'data')) props.push({ name: 'data', def: null, required: false })
  if (/\{children\}/.test(jsx) && !props.some((p) => p.name === 'children')) props.push({ name: 'children', def: null, required: false })
  const injectedDecls = [...services, ...angular].filter(([p, as]) => !as.startsWith('__') && p !== as && new RegExp(`(^|[^\\w$.])${p.replace(/\$/g, '\\$')}\\b`).test(jsx)).map(([p, as]) => `const ${p} = ${as}`)
  if (/\bparams\(\)/.test(setupText)) used.add('params')
  const leftover = [...setupText.matchAll(/\b__(router|route|fb|i18n|destroy|none)\b/g)]
  for (const l of new Set(leftover.map((x) => x[1]))) construct(`Angular ${l === 'route' ? 'ActivatedRoute' : l === 'router' ? 'Router' : l} API`, false), todo(`an Angular ${l} call the converter does not know: its @qatjs/router or qat counterpart`)
  const propList = props.map((p) => (p.def ? `${p.name} = ${p.def}` : p.name))
  const importsText = rewriteImports(text.slice(0, cls.start).replace(/^@Component\([\s\S]*$/m, ''), safeParse(file, text.slice(0, firstNonImport(ast))) ?? { body: [] }, file, project, new Set())
  const head = [
    importsText.replace(/^export\s*$/gm, '').trim(),
    used.has('navigate') || used.has('params') ? `import { ${[used.has('navigate') && 'navigate', used.has('params') && 'params'].filter(Boolean).join(', ')} } from '@qatjs/router'` : '',
    /\brouteChanged\(\)/.test(setupText) ? `import { routeChanged } from ${JSON.stringify(helperPath(file, project, 'router.js'))}` : '',
    used.has('form') ? `import { form${forms.has('form') ? ' as createForm' : ''} } from '@qatjs/form'` : '',
    used.has('invalidBy') ? `import { invalidBy } from ${JSON.stringify(helperPath(file, project, 'forms.js'))}` : '',
    used.has('onChanges') || used.has('onInput') ? `import { ${['onChanges', 'onInput'].filter((u) => used.has(u)).join(', ')} } from ${JSON.stringify(helperPath(file, project, 'lifecycle.js'))}` : '',
    ['computed', 'untrack'].some((u) => used.has(u)) ? `import { ${['computed', 'untrack'].filter((u) => used.has(u)).join(', ')} } from '@qatjs/core'` : '',
    used.has('t') ? `import { t } from '@qatjs/core/i18n'` : '',
    [...used].some((u) => /^format/.test(u)) ? `import { ${[...used].filter((u) => /^format/.test(u)).join(', ')} } from ${JSON.stringify(helperPath(file, project, 'pipes.js'))}` : '',
    ...[...used].filter((u) => u.startsWith('pipe:')).map((u) => pipeImport(u.slice(5), file, project)),
    ...[...used].filter((u) => u.startsWith('ui:')).map((u) => uiImport(u.slice(3), file, project)),
    ...[...used].filter((u) => u.startsWith('pkg:')).map((u) => `import ${/** @type {any} */ (PACKAGE_ELEMENTS)[u.slice(4)].tag} from ${JSON.stringify(helperPath(file, project, /** @type {any} */ (PACKAGE_ELEMENTS)[u.slice(4)].file))}`),
    ...styleImports,
  ].filter(Boolean)
  const injectLines = injectImports(injectedDecls.join('\n') + '\n' + setupText + jsx, file, project, true).trim()
  const qx = `${[...head, injectLines].filter(Boolean).join('\n')}\n\n${exported === 'default' ? 'export default ' : exported === 'named' ? 'export ' : ''}function ${name}(${props.length ? `{ ${propList.join(', ')} }` : ''}) {\n${[...injectedDecls, setupText].join('\n').split('\n').map((l) => '  ' + l).join('\n')}\n  return ${jsx ? `(\n${jsx}\n  )` : 'null'}\n}\n${inlineCSS ? `\n<style${scss ? ' lang="scss"' : ''}>\n${inlineCSS}\n</style>\n` : ''}`
  // (the name other files import: the class's, kept as an alias)
  const alias = exported === 'named' && name !== cls.id.name ? `export { ${name} as ${cls.id.name} }\n` : ''
  const templateFile = prop(meta, 'templateUrl')?.value ? resolve(dirname(file), prop(meta, 'templateUrl').value) : null
  return { out: file.replace(/(\.component)?\.ts$/, '.qx'), code: tidy(qx + alias), constructs, todos, template: templateFile, styles: styleFiles }
}

/**
 * The converted code's imports, those it no longer names dropped (a service's class once its
 * singleton is used, a component's class name the template does not use); Angular's types in
 * annotations as what they became (`Observable<T>` a promise, `FormControl<T>` its value).
 * @param {string} code
 */
export function tidy(code) {
  const { imports, rest } = /** @type {any} */ (pruned(code))
  return [...imports, ...(rest[0]?.trim() ? [''] : []), ...rest].join('\n').replace(/\n{3,}/g, '\n\n')
}

function pruned(/** @type {string} */ code) {
  code = code
    .replace(/\bObservable<((?:[^<>]|<[^<>]*>)*)>/g, 'Promise<$1>')
    .replace(/\b(?:FormControl|AbstractControl)<((?:[^<>]|<[^<>]*>)*)>/g, '$1')
    .replace(/\bSignal<((?:[^<>]|<[^<>]*>)*)>/g, '$1')
    .replace(/(:\s*)(?:HttpResponse<(?:[^<>]|<[^<>]*>)*>|HttpErrorResponse\b|HttpResponse\b)/g, '$1any')
  const lines = code.split('\n')
  const rest = (/** @type {number} */ i) => lines.filter((_, k) => k !== i).join('\n')
  return lines
    .map((l, i) => {
      const m = /^import (type )?(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})? from (["'][^"']+["'])$/.exec(l)
      if (!m || (!m[2] && m[3] === undefined)) return l
      const other = rest(i)
      const used = (/** @type {string} */ n) => new RegExp(`(^|[^\\w$])${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(other)
      const def = m[2] && used(m[2]) ? m[2] : ''
      const named = (m[3] ?? '').split(',').map((x) => x.trim()).filter(Boolean).filter((x) => used(x.split(/\s+as\s+/).pop() ?? x))
      if (!def && !named.length) return null
      return `import ${m[1] ?? ''}${[def, named.length ? `{ ${named.join(', ')} }` : ''].filter(Boolean).join(', ')} from ${m[4]}`
    })
    .filter((l) => l !== null)
    .reduce((/** @type {{ imports: string[], rest: string[] }} */ acc, l) => ((/^import [^\n]* from ["'][^"']+["']$/.test(/** @type {string} */ (l)) ? acc.imports : acc.rest).push(/** @type {string} */ (l)), acc), { imports: [], rest: [] })
    .valueOf()
}

/** angular.json's build plugins (`@angular-builders/custom-esbuild`'s `plugins`), relative to the app */
function angularBuildPlugins(/** @type {string} */ dir) {
  try {
    const a = JSON.parse(readFileSync(join(dir, 'angular.json'), 'utf8'))
    for (const p of Object.values(/** @type {any} */ (a.projects ?? {}))) {
      const plugins = p.architect?.build?.options?.plugins
      if (p.projectType === 'application' && Array.isArray(plugins)) return plugins.filter((x) => typeof x === 'string')
    }
  } catch {}
  return []
}

/** angular.json's global stylesheets (the build's `styles`), relative to the app */
function angularStyles(/** @type {string} */ dir) {
  try {
    const a = JSON.parse(readFileSync(join(dir, 'angular.json'), 'utf8'))
    for (const p of Object.values(/** @type {any} */ (a.projects ?? {}))) {
      const styles = p.architect?.build?.options?.styles
      if (p.projectType === 'application' && Array.isArray(styles)) return styles.map((s) => (typeof s === 'string' ? s : s.input)).filter((s) => s && !s.startsWith('node_modules') && existsSync(join(dir, s)) && /\.css$/.test(s))
    }
  } catch {}
  return []
}

/** a component's template: inline, or its templateUrl's file */
function templateOf(/** @type {any} */ meta, /** @type {string} */ file) {
  const tplNode = prop(meta, 'template')
  const tplUrl = prop(meta, 'templateUrl')?.value
  if (tplNode) return tplNode.type === 'TemplateLiteral' ? tplNode.quasis.map((/** @type {any} */ q) => q.value.cooked).join('') : String(tplNode.value ?? '')
  if (tplUrl && existsSync(resolve(dirname(file), tplUrl))) return readFileSync(resolve(dirname(file), tplUrl), 'utf8')
  return ''
}

const kwMethodsFix = (/** @type {string} */ t, /** @type {string[]} */ ms) => ms.reduce((t, m) => t.replace(new RegExp(`(^|[^\\w$.])${m}\\((?!\\s*(?:async\\s*)?(?:\\([^()]*\\)|[\\w$]+)\\s*=>)`, 'g'), `$1${m}_(`), t)

/** words a method may be named in a class and a function may not */
const KEYWORDS = new Set([
  // (Qat's macros: a method of that name would be read as the macro)
  'state', 'derived', 'load', 'effect', 'watch', 'mount', 'unmount', 'idle', 'visible', 'resize', 'lazy', 'emits', 'emit', 'expose', 'provide', 'inject', 'raw', 'shallow', 'ref', 'untrack', 'batch', 'defer', 'transition', 'invariant',
  'delete', 'new', 'function', 'class', 'return', 'typeof', 'void', 'in', 'instanceof', 'switch', 'case', 'default', 'if', 'else', 'for', 'while', 'do', 'break', 'continue', 'var', 'let', 'const', 'try', 'catch', 'finally', 'throw', 'import', 'export', 'extends', 'super', 'this', 'with', 'yield', 'enum', 'await', 'debugger'])

/** a function body with a `return` of its own (not one in a nested function) */
function returnsAtTop(/** @type {any} */ body) {
  let found = false
  walk(body, (n) => {
    if (found || (/Function/.test(n.type) && n !== body)) return false
    if (n.type === 'ReturnStatement') found = true
  })
  return found
}

const firstNonImport = (/** @type {any} */ ast) => {
  let end = 0
  for (const st of ast.body) if (st.type === 'ImportDeclaration') end = st.end
  return end || 0
}

function pipeImport(/** @type {string} */ name, /** @type {string} */ file, /** @type {any} */ project) {
  const info = [...project.classes.values()].find((c) => c.kind === 'pipe' && c.pipeName === name)
  if (!info) return ''
  let rel = posix(relative(dirname(file), info.file))
  if (!rel.startsWith('.')) rel = './' + rel
  return `import { ${camel(name)}Pipe } from ${JSON.stringify(rel)}`
}

function uiImport(/** @type {string} */ name, /** @type {string} */ file, /** @type {any} */ project) {
  const spec = /** @type {any} */ (MATERIAL)[name]?.ui
  if (!spec) return ''
  let rel = posix(relative(dirname(file), join(project.root, 'ui', spec.file)))
  if (!rel.startsWith('.')) rel = './' + rel
  return `import ${spec.default ? spec.name : `{ ${spec.name} }`} from ${JSON.stringify(rel)}`
}

/**
 * Reactive forms' API on a converted form: values, validity, reset, patching, a control's value and
 * errors. Anything else on a form (a control object, `valueChanges`, `disable`) is named unconverted.
 * @param {string} code @param {Iterable<string>} forms @param {(k: string, a: boolean) => void} construct @param {(t: string) => void} todo
 */
export function rewriteForms(code, forms, construct, todo, /** @type {Set<string> | undefined} */ used = undefined) {
  for (const f of forms) {
    const F = f.replace(/\$/g, '\\$')
    const ctl = `(?:\\.get\\(\\s*['"]([\\w$]+)['"]\\s*\\)\\??|\\.controls\\??\\.([\\w$]+)|\\.controls\\[['"]([\\w$]+)['"]\\]\\??)`
    const re = (/** @type {string} */ r) => new RegExp(`(^|[^\\w$.]|\\.\\.\\.)${F}${r}`, 'g')
    const name = (/** @type {string[]} */ m) => m[2] ?? m[3] ?? m[4]
    code = code
      .replace(re(`${ctl}\\??\\.errors\\??\\.([\\w$]+)`), (...m) => (construct('form control error by validator', true), used?.add('invalidBy'), `${m[1]}invalidBy(${f}, '${name(m)}', '${m[5]}')`))
      .replace(re(`${ctl}\\??\\.errors\\??\\[['"]([\\w$]+)['"]\\]`), (...m) => (construct('form control error by validator', true), used?.add('invalidBy'), `${m[1]}invalidBy(${f}, '${name(m)}', '${m[5]}')`))
      .replace(re(`${ctl}\\.value\\b`), (...m) => (construct('form control value', true), `${m[1]}${f}.values.${name(m)}`))
      .replace(re(`${ctl}\\.(?:errors|invalid)\\b`), (...m) => (construct('form control errors', true), `${m[1]}${f}.errors.${name(m)}`))
      .replace(re(`${ctl}\\.hasError\\(\\s*['"][\\w$]+['"]\\s*\\)`), (...m) => (construct('form control hasError', true), `${m[1]}!!${f}.errors.${name(m)}`))
      .replace(re(`${ctl}\\.(?:touched|dirty)\\b`), (...m) => (construct('form control touched', true), `${m[1]}${f}.touched.${name(m)}`))
      .replace(re(`${ctl}\\.setValue\\(`), (...m) => (construct('form control setValue', true), `${m[1]}__assign(${f}.values.${name(m)}, `))
      .replace(re(`\\.(?:value|getRawValue\\(\\))(?![\\w$])`), (m, pre) => (construct('form value', true), `${pre}${f}.values`))
      .replace(re(`\\.invalid\\b`), (m, pre) => (construct('form valid', true), `${pre}!${f}.\u0000valid`))
      .replace(re(`\\.valid\\b`), (m, pre) => (construct('form valid', true), `${pre}${f}.valid`))
      .replace(re(`\\.(?:reset|resetForm)\\(\\s*\\)`), (m, pre) => (construct('form reset', true), `${pre}${f}.reset()`))
      .replace(re(`\\.(?:patchValue|setValue)\\(`), (m, pre) => (construct('form patchValue', true), `${pre}Object.assign(${f}.values, `))
      .replace(re(`\\.markAllAsTouched\\(\\s*\\)`), (m, pre) => (construct('form markAllAsTouched', true), `${pre}void 0 /* (a submit shows every error) */`))
    for (const m of code.matchAll(re(`(${ctl}|\\.(valueChanges|statusChanges|disable|enable|addControl|removeControl|setErrors|updateValueAndValidity|pending))`))) {
      construct(`form API ${m[3] || m[4] || m[5] ? 'control object' : m[6]}`, false)
      todo(`\`${m[0].trim()}\`: a reactive-forms API with no @qatjs/form counterpart here — \`values\`, \`errors\`, \`touched\` or a \`watch\` on \`${f}.values\``)
    }
  }
  return code.replace(/\u0000valid/g, 'valid').replace(/__assign\(([^,]+), /g, '($1 = ').replace(/\(([\w$.]+) = ([^()]*)\)/g, '($1 = $2)')
}

/** the FormGroups a piece of code builds (`this.f = new FormGroup({…})`, `this.fb.group({…})`), as form() */
function formsIn(/** @type {string} */ code, /** @type {(k: string, a: boolean) => void} */ construct, /** @type {(t: string) => void} */ todo) {
  if (!/new\s+FormGroup\b|\.(?:fb|formBuilder)\.group\(/.test(code)) return code
  const direct = safeParse('x.ts', code)
  const ast = direct ?? safeParse('x.ts', `(${code})`) ?? safeParse('x.ts', `function x() ${code}`)
  if (!ast) return code
  const shift = direct ? 0 : safeParse('x.ts', `(${code})`) ? -1 : -'function x() '.length
  const at = (/** @type {any} */ n) => code.slice(n.start + shift, n.end + shift)
  /** @type {{ start: number, end: number, text: string }[]} */ const edits = []
  walk(ast, (n) => {
    if (n.type === 'NewExpression' && n.callee.name === 'FormGroup') return edits.push({ start: n.start + shift, end: n.end + shift, text: formOf(n, at, construct, todo) }), false
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.property.name === 'group' && /^(fb|formBuilder)$/.test(n.callee.object.property?.name ?? '')) return edits.push({ start: n.start + shift, end: n.end + shift, text: formOfBuilder(n, at, construct, todo) }), false
  })
  for (const e of edits.sort((a, b) => b.start - a.start)) code = code.slice(0, e.start) + e.text + code.slice(e.end)
  return code
}

/** `new FormGroup({ a: new FormControl('', [Validators.required]) })` → `form({ a: { required: true } })` */
function formOf(/** @type {any} */ v, /** @type {(n: any) => string} */ src, /** @type {(k: string, a: boolean) => void} */ construct, /** @type {(t: string) => void} */ todo) {
  if (v.callee.name === 'FormControl') {
    // a lone control: its value as state (`[formControl]` binds it; `.value` reads it)
    construct('form FormControl (alone) → state', true)
    return `state(${v.arguments[0] ? src(v.arguments[0]) : "''"})`
  }
  if (v.callee.name !== 'FormGroup') {
    construct(`form ${v.callee.name} (alone)`, false)
    todo(`a lone ${v.callee.name}: a \`state\` bound to its input, or a field of a form()`)
    return `${src(v)} // TODO:qat ${v.callee.name}`
  }
  construct('form FormGroup → form()', true)
  const fields = v.arguments[0]?.properties ?? []
  return `form({ ${fields.map((/** @type {any} */ p) => `${p.key.name ?? p.key.value}: ${fieldOf(p.value, src, construct, todo)}`).join(', ')} })`
}
/** `this.fb.group({ a: ['', [Validators.required]] })` → `form({ a: { required: true } })` */
function formOfBuilder(/** @type {any} */ v, /** @type {(n: any) => string} */ src, /** @type {(k: string, a: boolean) => void} */ construct, /** @type {(t: string) => void} */ todo) {
  construct('form FormBuilder.group → form()', true)
  const fields = v.arguments[0]?.properties ?? []
  return `form({ ${fields.map((/** @type {any} */ p) => `${p.key.name ?? p.key.value}: ${fieldOf(p.value, src, construct, todo)}`).join(', ')} })`
}
/** a control's initial value and validators → a field's schema */
function fieldOf(/** @type {any} */ n, /** @type {(n: any) => string} */ src, /** @type {(k: string, a: boolean) => void} */ construct, /** @type {(t: string) => void} */ todo) {
  let init = null
  /** @type {any[]} */ let validators = []
  if (n?.type === 'ArrayExpression') {
    init = n.elements[0]
    const v = n.elements[1]
    validators = v?.type === 'ArrayExpression' ? v.elements : v ? [v] : []
  } else if (n?.type === 'NewExpression' && n.callee.name === 'FormControl') {
    init = n.arguments[0]
    const o = n.arguments[1]
    const v = o?.type === 'ObjectExpression' ? prop(o, 'validators') : o
    validators = v?.type === 'ArrayExpression' ? v.elements : v ? [v] : []
  } else if (n?.type === 'NewExpression' && n.callee.name === 'FormGroup') {
    construct('form nested FormGroup', false)
    todo('a nested FormGroup: its fields in the same form(), named `group.field`')
    return '{}'
  } else init = n
  /** @type {string[]} */ const rules = []
  if (init && init.type !== 'NullLiteral' && !(init.type === 'Literal' && (init.value === '' || init.value === null))) rules.push(`value: ${src(init)}`)
  for (const v of validators) {
    const t = src(v)
    const m = /^Validators\.(\w+)(?:\(([^)]*)\))?$/.exec(t)
    const map = { required: 'required: true', email: "type: 'email'", requiredTrue: 'required: true' }
    if (m && m[1] in map) rules.push(/** @type {any} */ (map)[m[1]]), construct(`validator ${m[1]}`, true)
    else if (m && /^(minLength|maxLength|min|max|pattern)$/.test(m[1])) rules.push(`${m[1]}: ${m[2]}`), construct(`validator ${m[1]}`, true)
    else construct('validator (custom)', false), todo(`the validator \`${t}\`: a field's \`validate(value, values)\``)
  }
  return `{ ${rules.join(', ')} }`
}

// ---------------------------------------------------------------- the template as JSX

/** HTML text in JSX: braces and angle brackets escaped */
const jsxText = (/** @type {string} */ s) => s.replace(/[{}<>]/g, (c) => `{${JSON.stringify(c)}}`)

/**
 * @param {import('./template.js').TNode[]} nodes
 * @param {any} c the context: the expression context, the project, the form names, the @for locals
 * @param {string} indent
 * @returns {string}
 */
function emitNodes(nodes, c, indent) {
  /** @type {string[]} */ const out = []
  for (let k = 0; k < nodes.length; k++) {
    const n = nodes[k]
    const x = (/** @type {string} */ e) => rewriteForms(emitsOf(convertExpr(e, { ...c, locals: Object.assign({}, ...c.localsStack) }), c), c.forms, c.construct, c.todo, c.used)
    if (n.type === 'comment') continue
    if (n.type === 'text') {
      const t = n.parts.map((p) => (typeof p === 'string' ? jsxText(p.replace(/\s+/g, ' ')) : (c.construct('interpolation', true), `{${/^\s*\{/.test(x(p.expr)) ? `(${x(p.expr)})` : x(p.expr)}}`))).join('')
      if (t.trim()) out.push(indent + (c.root ? `<span>${t.trim()}</span>` : t.trim()))
      continue
    }
    if (n.type === 'if') {
      c.construct('@if', true)
      n.branches.forEach((b, i) => {
        const cond = b.cond === null ? null : x(b.cond)
        // (`as alias`: the condition's value, read where the alias is)
        if (b.alias) c.construct('@if as (an alias)', true)
        out.push(indent + (i === 0 ? `{if (${cond})}` : cond === null ? '{else}' : `{else if (${cond})}`))
        out.push(emitNodes(b.children, b.alias ? { ...c, localsStack: [...c.localsStack, { [b.alias]: `(${cond})` }] } : c, indent + '  '))
      })
      out.push(indent + '{/if}')
      continue
    }
    if (n.type === 'for') {
      c.construct('@for', true)
      const locals = forLocals(n.locals, x(n.of), n.item)
      const idx = Object.keys(locals).length || /\$index\b/.test(n.track ?? '')
      const head = idx ? `{for (const [$i, ${n.item}] of entries(${x(n.of)}))}` : `{for (const ${n.item} of ${x(n.of)})}`
      if (n.empty) out.push(indent + `{if ((${x(n.of)})?.length)}`)
      out.push(indent + head)
      const inner = emitNodes(n.children, { ...c, localsStack: [...c.localsStack, locals], forKey: n.track ? x(n.track.replace(/\$index/g, '$i')) : null }, indent + '  ')
      out.push(inner)
      out.push(indent + '{/for}')
      if (n.empty) out.push(indent + '{else}', emitNodes(n.empty, c, indent + '  '), indent + '{/if}')
      continue
    }
    if (n.type === 'switch') {
      c.construct('@switch', true)
      out.push(indent + `{switch (${x(n.expr)})}`)
      for (const cs of n.cases) out.push(indent + (cs.value === null ? '{default}' : `{case ${x(cs.value)}}`), emitNodes(cs.children, c, indent + '  '))
      out.push(indent + '{/switch}')
      continue
    }
    if (n.type === 'defer') {
      c.construct('@defer (rendered at once)', true)
      out.push(emitNodes(n.children, c, indent))
      continue
    }
    if (n.type === 'let') {
      // the name, from here to the end of its block, reads the expression (live, as @let's value is)
      c.construct('@let', true)
      const v = x(n.expr)
      c = { ...c, localsStack: [...c.localsStack, { [n.name]: /^[\w$]+(?:\.[\w$]+|\(\s*(['"])[^'"]*\1\s*\)|\?\.[\w$]+)*$/.test(v.trim()) ? v.trim() : `(${v})` }] }
      continue
    }
    if (n.type === 'el') out.push(emitElement(n, nodes, c, indent))
  }
  return out.filter((s) => s.trim()).join('\n')
}

/** an output emitted in the template: `saved.emit(v)` → `emit('saved', v)` */
const emitsOf = (/** @type {string} */ e, /** @type {any} */ c) => stateReadsOf(e, c).replace(/(^|[^\w$.])([\w$]+)\.emit\(\s*/g, (/** @type {string} */ m, /** @type {string} */ pre, /** @type {string} */ n) => (c.outputs?.has(n) ? `${pre}emit(${JSON.stringify(n)}, ` : m)).replace(/emit\(("[^"]+"), \)/g, 'emit($1)')

/** `session.signedIn` (a service's state field) → `session.signedIn()` */
const stateReadsOf = (/** @type {string} */ e, /** @type {any} */ c) => (c.stateReads ?? []).reduce((/** @type {string} */ t, /** @type {[string, string]} */ [p, f]) => t.replace(new RegExp(`(^|[^\\w$.])(${p.replace(/\$/g, '\\$')}\\.${f.replace(/\$/g, '\\$')})(?![\\w$]|\\s*\\()`, 'g'), '$1$2()'), e)

/** @for's locals as Qat expressions over the loop's index `$i` */
function forLocals(/** @type {Record<string, string>} */ locals, /** @type {string} */ of, /** @type {string} */ item) {
  /** @type {Record<string, string>} */ const out = {}
  const map = { $index: '$i', $first: '$i === 0', $last: `$i === (${of}).length - 1`, $even: '$i % 2 === 0', $odd: '$i % 2 === 1', $count: `(${of}).length` }
  for (const [k, v] of Object.entries(locals)) out[k] = /** @type {any} */ (map)[v] ?? v
  for (const [k, v] of Object.entries(map)) out[k] = v
  void item
  return out
}

/**
 * One element: its tag (an HTML element, a component of the app by its selector, a Material
 * component by the table), its attributes, its structural directive, its children.
 */
/** @returns {string} */
function emitElement(/** @type {any} */ n, /** @type {any[]} */ siblings, /** @type {any} */ c, /** @type {string} */ indent) {
  const x = (/** @type {string} */ e) => rewriteForms(emitsOf(convertExpr(e, { ...c, locals: Object.assign({}, ...c.localsStack) }), c), c.forms, c.construct, c.todo, c.used)
  // a structural directive wraps the element in a block
  const st = n.attrs.find((/** @type {any} */ a) => a.kind === 'structural')
  if (st) {
    const rest = { ...n, attrs: n.attrs.filter((/** @type {any} */ a) => a !== st) }
    if (st.key === 'ngIf') {
      c.construct('*ngIf', true)
      const [cond, ...more] = String(st.value).split(';').map((s) => s.trim())
      const elseRef = more.map((m) => /^else\s+([\w$]+)/.exec(m)?.[1]).find(Boolean)
      const elseTpl = elseRef ? siblings.find((s) => s.type === 'el' && s.name === 'ng-template' && s.attrs.some((/** @type {any} */ a) => a.kind === 'ref' && a.key === elseRef)) : null
      return [indent + `{if (${x(cond)})}`, emitElement(rest, siblings, c, indent + '  '), ...(elseTpl ? [indent + '{else}', emitNodes(elseTpl.children, c, indent + '  ')] : []), indent + '{/if}'].join('\n')
    }
    if (st.key === 'ngFor') {
      c.construct('*ngFor', true)
      const p = ngForParams(String(st.value))
      return emitNodes([{ type: 'for', ...p, children: [rest], empty: null, line: n.line }], c, indent)
    }
    if (st.key === 'rxLet' || st.key === 'ngrxLet') {
      // `*rxLet="obs$; let v"` (@rx-angular, @ngrx/component): the value once there is one, named v
      const [obs, ...more] = String(st.value).split(';').map((x) => x.trim())
      const name = more.map((m) => /^let\s+([\w$]+)/.exec(m)?.[1]).find(Boolean)
      c.construct(`*${st.key} → {if} with its value`, true)
      const v = x(`${obs} | async`)
      return [indent + `{if ((${v}) != null)}`, emitElement(rest, siblings, name ? { ...c, localsStack: [...c.localsStack, { [name]: `(${v})` }] } : c, indent + '  '), indent + '{/if}'].join('\n')
    }
    if (st.key === 'ngSwitchCase' || st.key === 'ngSwitchDefault') {
      c.construct('*ngSwitchCase', false)
      c.todo('*ngSwitchCase: a {switch} block (write the cases around the elements)')
    } else {
      c.construct(`structural directive *${st.key}`, false)
      c.todo(`the structural directive \`*${st.key}\`: a block or a component does what it did`)
    }
    return emitElement(rest, siblings, c, indent)
  }
  // ng-container: its children; ng-template: only as an else (above); ng-content: the children
  if (n.name === 'ng-container') {
    c.construct('ng-container', true)
    return emitNodes(n.children, c, indent)
  }
  if (n.name === 'ng-template') {
    const usedAsElse = siblings.some((s) => s.type === 'el' && s.attrs.some((/** @type {any} */ a) => a.kind === 'structural' && /else\s+/.test(String(a.value)) && n.attrs.some((/** @type {any} */ r) => r.kind === 'ref' && String(a.value).includes(r.key))))
    if (usedAsElse) return ''
    c.construct('ng-template (a template passed around)', false)
    c.todo('an <ng-template> rendered elsewhere: a function returning JSX, passed as a prop')
    return ''
  }
  if (n.name === 'ng-content') {
    c.construct('ng-content → children', true)
    return indent + '{children}'
  }
  if (n.name === 'router-outlet') {
    c.construct('router-outlet → qat-outlet', true)
    return indent + '<qat-outlet />'
  }
  // the tag
  let tag = n.name
  /** @type {string[]} */ const attrs = []
  /** @type {string[]} */ const kids = []
  const comp = c.project.selectors.get(n.name)
  const mat = materialElement(n, c)
  /** @type {Set<string>} */ const unconvertedAttrs = new Set()
  let skipChildren = false
  if (comp) {
    tag = comp.name
    c.construct('element (a component of the app)', true)
  } else if (mat) {
    const xl = (/** @type {string} */ e, /** @type {any} */ locals) => rewriteForms(emitsOf(convertExpr(e, { ...c, locals: Object.assign({}, ...c.localsStack, locals ?? {}) }), c), c.forms, c.construct, c.todo, c.used)
    const r = mat.convert(n, { ...c, emitElement, emitNodes }, x, xl, indent)
    if (r?.lines) {
      c.construct(`material ${mat.key}`, true)
      return r.lines
    }
    if (r?.jsx !== undefined) {
      c.construct(`material ${mat.key}`, true)
      if (r.ui) c.used.add('ui:' + r.ui)
      return r.jsx ? indent + r.jsx : ''
    }
    if (r?.replace) {
      c.construct(`material ${mat.key}`, true)
      return emitElement(r.replace, siblings, c, indent)
    }
    if (r?.tabs) {
      c.construct(`material ${mat.key}`, true)
      c.used.add('ui:' + r.ui)
      const label = n.attrs.find((/** @type {any} */ a) => a.key === 'aria-label')?.value ?? ''
      return [`${indent}<Tabs label=${JSON.stringify(label)} items={${r.tabs.items}}>`, `${indent}  {(id) => (`, `${indent}    <div class="mat-tab-body">`, `${indent}      {switch (id)}`, ...r.tabs.bodies.flatMap((/** @type {any} */ [id, kids]) => [`${indent}        {case ${JSON.stringify(id)}}`, emitNodes(kids, c, indent + '          ')]), `${indent}      {/switch}`, `${indent}    </div>`, `${indent}  )}`, `${indent}</Tabs>`].filter((l) => l.trim()).join('\n')
    }
    if (r?.consumed) for (const k of r.consumed) for (const a of n.attrs) if (a.key === k) mat.consumed.add(a.name)
    if (!r) {
      for (const a of n.attrs) if (/^(mat|mtx|cdk)[A-Z-]/.test(a.key)) mat.consumed.add(a.name)
      c.construct(`material ${mat.key}`, false)
      c.todo(`Angular Material's \`${mat.key}\`: a qat/ui component (\`qatjs add\`), or keep it with @qatjs/bridge-angular`)
    } else {
      c.construct(`material ${mat.key}`, true)
      tag = r.tag
      attrs.push(...(r.attrs ?? []))
      if (r.ui) c.used.add('ui:' + r.ui)
      if (r.children === false) (skipChildren = true), n.attrs.forEach((/** @type {any} */ a) => mat.consumed.add(a.name))
    }
  } else if (n.name in PACKAGE_ELEMENTS) {
    const pk = /** @type {any} */ (PACKAGE_ELEMENTS)[n.name]
    tag = pk.tag
    c.construct(`package component <${n.name}> → ${pk.what}`, true)
    c.used.add('pkg:' + n.name)
  } else if (/-/.test(n.name)) {
    for (const a of n.attrs) if (/^(mat|mtx|cdk)[A-Z-]/.test(a.key)) unconvertedAttrs.add(a.name)
    c.construct(`element <${n.name}> (a package's component)`, false)
    c.todo(`<${n.name}>: a component from a package — a Qat component, or keep it with @qatjs/bridge-angular`)
  }
  const isComp = !!comp || (tag !== n.name && /^[A-Z]/.test(tag))
  const formName = n.attrs.find((/** @type {any} */ a) => a.kind === 'prop' && a.key === 'formGroup')?.value
  for (const a of n.attrs) {
    if (mat?.consumed?.has(a.name) || unconvertedAttrs.has(a.name)) continue
    const v = a.value ?? ''
    if (a.kind === 'static') {
      if (a.key === 'jhiTranslate' || a.key === 'translate') {
        c.construct('translate (attribute)', true)
        c.used.add('t')
        const values = n.attrs.find((/** @type {any} */ t) => t.kind === 'prop' && t.key === 'translateValues')
        kids.push(`{t(${JSON.stringify(v)}${values ? ', ' + x(values.value) : ''})}`)
      } else if (a.key === 'formControlName') {
        c.construct('form formControlName → field()', true)
        attrs.push(`ref={${c.formName ?? c.forms[0] ?? 'form'}.field(${JSON.stringify(v)})}`)
      } else if (a.key === 'routerLink') {
        c.construct('routerLink', true)
        attrs.push(`href=${JSON.stringify('/' + v.replace(/^\//, ''))}`)
      } else if (a.key === 'routerLinkActive' || a.key === 'matTooltip') {
        c.construct(a.key === 'matTooltip' ? 'material matTooltip → title' : 'routerLinkActive', true)
        if (a.key === 'matTooltip') attrs.push(`title=${JSON.stringify(v)}`)
      } else if (/^(mat|mtx|cdk)[A-Z-]/.test(a.key)) {
        c.construct(`material directive ${a.key}`, false)
        c.todo(`the directive \`${a.key}\``)
      } else if (a.key === 'ngModel' || a.key === 'ngNoForm' || a.key === 'novalidate') {
        if (a.key === 'novalidate') attrs.push('novalidate')
      } else if (/^[a-z][\w-]*$/i.test(a.key)) attrs.push(v === '' && a.value === null ? a.key : `${a.key === 'className' ? 'class' : a.key}=${JSON.stringify(v)}`)
      continue
    }
    if (a.kind === 'ref') {
      if (a.value) {
        c.construct(`ref #${a.key}="${a.value}" (a directive's API)`, false)
        c.todo(`#${a.key}="${a.value}": the directive's API (a form's state is @qatjs/form's)`)
      } else {
        c.construct('ref', true)
        c.refs.add(a.key)
        attrs.push(`ref={${a.key}}`)
      }
      continue
    }
    if (a.kind === 'prop') {
      const k = a.key
      if (k === 'formGroup') {
        c.construct('form [formGroup]', true)
        continue
      }
      if (k === 'translateValues' && n.attrs.some((/** @type {any} */ t) => t.key === 'jhiTranslate' || t.key === 'translate')) continue
      if (k === 'jhiTranslate' || k === 'translate') {
        c.construct('translate (attribute, bound)', true)
        c.used.add('t')
        const values = n.attrs.find((/** @type {any} */ t) => t.kind === 'prop' && t.key === 'translateValues')
        kids.push(`{t(${x(v)}${values ? ', ' + x(values.value) : ''})}`)
        continue
      }
      if (k.startsWith('class.')) {
        c.construct('class binding', true)
        attrs.push(`class:${k.slice(6)}={${x(v)}}`)
      } else if (k.startsWith('style.')) {
        c.construct('style binding', true)
        const [, p, unit] = /^style\.([\w-]+)(?:\.(\w+))?$/.exec(k) ?? []
        attrs.push(`style:${p}={${unit ? `(${x(v)}) + '${unit}'` : x(v)}}`)
      } else if (k.startsWith('attr.')) {
        c.construct('attribute binding', true)
        attrs.push(`${k.slice(5)}={${x(v)}}`)
      } else if (k === 'ngClass') {
        c.construct('binding [ngClass]', true)
        attrs.push(...ngClass(v, x))
      } else if (k === 'ngStyle') {
        c.construct('binding [ngStyle]', true)
        attrs.push(`style={${x(v)}}`)
      } else if (k === 'routerLink') {
        c.construct('routerLink', true)
        attrs.push(`href={${routerLink(x(v))}}`)
      } else if (k === 'innerHTML') {
        c.construct('binding [innerHTML]', false)
        c.todo('[innerHTML]: set it in `mount` on a `ref` (and sanitize it: Angular did)')
      } else if (k === 'ngModel') {
        c.construct('binding [ngModel]', true)
        attrs.push(`value={${x(v)}}`)
      } else if (k === 'formControl' && c.controls?.has(v.trim())) {
        c.construct('form [formControl] → bind:value', true)
        attrs.push(`bind:${n.attrs.some((/** @type {any} */ t) => t.key === 'type' && t.value === 'checkbox') ? 'checked' : 'value'}={${v.trim()}}`)
      } else if (k === 'formControl') {
        c.construct('form [formControl]', false)
        c.todo('[formControl]: a field of a form() (`ref={f.field(name)}`), or a state with bind:value')
      } else if (/^(mat|mtx|cdk)[A-Z]/.test(k)) {
        c.construct(`material directive [${k}]`, false)
        c.todo(`the directive \`[${k}]\``)
      } else {
        c.construct('binding', true)
        attrs.push(`${k === 'className' ? 'class' : k}={${x(v)}}`)
      }
      continue
    }
    if (a.kind === 'event') {
      c.construct('event', true)
      const [ev, ...mods] = a.key.split('.')
      const stmt = x(v.trim().replace(/;\s*$/, ''))
      const multi = /;/.test(stmt)
      const handlerBody = multi ? `{ ${stmt} }` : stmt
      if (ev === 'ngSubmit') {
        attrs.push(`on:submit={($event) => { $event.preventDefault(); ${stmt} }}`)
      } else if (ev === 'ngModelChange') {
        attrs.push(`on:input={($event) => ${handlerBody.replace(/\$event/g, '$event.currentTarget.value')}}`)
      } else if (mods.length && /^(keyup|keydown)$/.test(ev)) {
        const key = mods[0] === 'enter' ? 'Enter' : mods[0] === 'escape' || mods[0] === 'esc' ? 'Escape' : mods[0]
        attrs.push(`on:${ev}={($event) => $event.key === ${JSON.stringify(key)} && (${multi ? `(() => ${handlerBody})()` : handlerBody})}`)
      } else if (/:/.test(ev)) {
        c.construct(`event on ${ev} (window or document)`, false)
        c.todo(`(${a.key}): a window/document listener added in \`mount\` (returned cleanup)`)
      } else attrs.push(`on:${ev}={${/\$event/.test(stmt) ? `($event) => ${handlerBody}` : `() => ${handlerBody}`}}`)
      continue
    }
    if (a.kind === 'two-way') {
      const box = n.attrs.some((/** @type {any} */ t) => t.key === 'type' && t.value === 'checkbox')
      const target = a.key === 'ngModel' ? (box ? 'checked' : 'value') : a.key
      if (!isComp && !/^(value|checked|group|files|open|ngModel)$/.test(a.key)) {
        c.construct(`two-way to a directive [(${a.key})]`, false)
        c.todo(`[(${a.key})] on <${n.name}>: a directive's two-way input — the directive as a component, or its state here`)
        continue
      }
      c.construct('two-way', true)
      if (c.setters?.has(v.trim())) attrs.push(`${target}={${v.trim()}} on:input={($event) => set_${v.trim()}($event.currentTarget.${target})}`)
      else attrs.push(`bind:${target}={${x(v)}}`)
      continue
    }
  }
  if (c.forKey && !attrs.some((a) => a.startsWith('key='))) attrs.unshift(`key={${c.forKey}}`), (c = { ...c, forKey: null })
  const inner = skipChildren ? '' : emitNodes(n.children, { ...c, formName: formName ?? c.formName, root: false }, indent + '  ')
  // (a computed class with a static one: one expression)
  const computed = attrs.find((a) => a.startsWith('class={__classes('))
  if (computed) {
    const fixed = attrs.filter((a) => /^class="/.test(a)).map((a) => JSON.parse(a.slice(6)))
    const expr = computed.slice(7, -1).replace(/^__classes\(/, '').replace(/\)$/, '')
    const list = `[${fixed.map((f) => JSON.stringify(f)).join(', ')}${fixed.length ? ', ' : ''}...[(${expr})].flat().flatMap((v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).filter((k) => v[k]) : [v]))].filter(Boolean).join(' ')`
    attrs.splice(0, attrs.length, ...attrs.filter((a) => a !== computed && !/^class="/.test(a)), `class={${list}}`)
  }
  // (two static classes, the element's and Material's look: one)
  const statics = attrs.filter((a) => /^class="/.test(a))
  if (statics.length > 1) attrs.splice(0, attrs.length, ...attrs.filter((a) => !statics.includes(a)), `class=${JSON.stringify(statics.map((a) => JSON.parse(a.slice(6))).join(' '))}`)
  const open = `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}`
  const body = [...kids.map((k) => indent + '  ' + k), inner].filter((s) => s.trim()).join('\n')
  const VOIDS = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/
  if (!body && (VOIDS.test(tag) || isComp)) return `${indent}${open} />`
  if (!body) return `${indent}${open}></${tag}>`
  return `${indent}${open}>\n${body}\n${indent}</${tag}>`
}

/** `[ngClass]`: an object literal → one `class:name` each; anything else → the class string, computed */
function ngClass(/** @type {string} */ v, /** @type {(e: string) => string} */ x) {
  let obj = /** @type {any} */ (safeParse('x.ts', `(${v})`)?.body[0])?.expression
  while (obj?.type === 'ParenthesizedExpression') obj = obj.expression
  if (obj?.type === 'ObjectExpression' && obj.properties.every((/** @type {any} */ p) => p.type === 'Property' && !p.computed)) {
    const text = `(${v})`
    return obj.properties.flatMap((/** @type {any} */ p) => String(p.key.name ?? p.key.value).split(/\s+/).filter(Boolean).map((name) => `class:${name}={${x(text.slice(p.value.start, p.value.end))}}`))
  }
  return [`class={__classes(${x(v)})}`]
}

/** package components with a counterpart on the package's own framework-free core */
const PACKAGE_ELEMENTS = {
  'fa-icon': { tag: 'FaIcon', file: 'fa-icon.qx', what: 'FontAwesome svg-core', code: `// Written by qatjs migrate: angular-fontawesome's <fa-icon> on FontAwesome's own svg-core. The icons
// the app added with FaIconLibrary.addIcons are added to svg-core's \`library\` (the same call, migrated).
import { icon as faIcon } from '@fortawesome/fontawesome-svg-core'

export default function FaIcon(props) {
  let el
  effect(() => {
    const i = props.icon
    const def = typeof i === 'string' ? { prefix: 'fas', iconName: i } : Array.isArray(i) ? { prefix: i[0], iconName: i[1] } : i
    const r = def && faIcon(def, { classes: [props.fixedWidth && 'fa-fw', props.animation && \`fa-\${props.animation}\`].filter(Boolean), title: props.title || undefined })
    el.innerHTML = r ? r.html.join('') : ''
  })
  return <span ref={el} class={['fa-icon', props.class].filter(Boolean).join(' ')} aria-hidden={props.title ? undefined : 'true'}></span>
}
` },
}

/** `['/article', slug]` → `'/article/' + slug`; a string as it is */
function routerLink(/** @type {string} */ v) {
  const m = /^\[([\s\S]*)\]$/.exec(v.trim())
  if (!m) return v
  const segs = splitTop(m[1], ',').map((s) => s.trim()).filter(Boolean)
  const lit = (/** @type {string} */ s) => /^(['"])[^'"`$\\]*\1$/.test(s)
  const parts = segs.map((s) => (lit(s) ? s.slice(1, -1).replace(/^\/+|\/+$/g, '') : `\${${s}}`)).filter((p) => p !== '')
  const abs = !segs.length || (lit(segs[0]) && segs[0].slice(1).startsWith('/'))
  const path = (abs ? '/' : '') + parts.join('/')
  return parts.some((p) => p.startsWith('${')) ? '`' + path + '`' : JSON.stringify(path || '/')
}

export { extname, pascal }
